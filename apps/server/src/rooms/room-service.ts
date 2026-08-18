import {
  RuleError,
  addCaptain,
  advanceGame,
  createInitialState,
  pauseGame,
  replacePlayers,
  resumeGame,
  setCaptainConnected,
  startGame,
  submitAuctionAction,
  submitFreePick,
  undoLastSale,
  validatePlayerDrafts,
  type AuctionAction,
  type GameState,
  type PlayerDraft,
  type Position,
} from "@lol-auction/game-core";
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { RoomRepository } from "./repository.js";
import type {
  AuditEvent,
  AuditEventType,
  AuthenticatedSession,
  SessionRole,
  StoredRoom,
} from "./types.js";

const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class RoomService {
  constructor(private readonly repository: RoomRepository) {}

  async createRoom(): Promise<{ code: string; token: string; state: GameState }> {
    let code: string;
    do code = createRoomCode();
    while (await this.repository.loadByCode(code));

    const id = randomUUID();
    const token = randomUUID();
    const now = new Date().toISOString();
    const room: StoredRoom = {
      id,
      code,
      adminTokenHash: hashToken(token),
      captainTokenHashes: {},
      state: createInitialState({ roomId: id, players: [], captains: [] }),
      auditLog: [],
      createdAt: now,
      updatedAt: now,
    };
    appendAudit(room, "ROOM_CREATED", "ADMIN");
    await this.repository.save(room);
    return { code, token, state: publicState(room.state) };
  }

  async joinRoom(codeInput: string, name: string) {
    const room = await this.requireRoom(codeInput);
    const captainId = randomUUID();
    const token = randomUUID();
    room.state = addCaptain(room.state, { id: captainId, name });
    room.captainTokenHashes[captainId] = hashToken(token);
    appendAudit(room, "CAPTAIN_JOINED", "CAPTAIN", captainId, { name: name.trim() });
    await this.save(room);
    return { code: room.code, token, captainId, state: publicState(room.state) };
  }

  async authenticate(codeInput: string, token: string): Promise<AuthenticatedSession> {
    const room = await this.requireRoom(codeInput);
    const tokenHash = hashToken(token);
    if (safeEqual(room.adminTokenHash, tokenHash)) return { role: "ADMIN" };
    for (const [captainId, captainHash] of Object.entries(room.captainTokenHashes)) {
      if (safeEqual(captainHash, tokenHash)) return { role: "CAPTAIN", captainId };
    }
    throw new RuleError("UNAUTHORIZED", "房间令牌无效");
  }

  async resumeSession(code: string, token: string): Promise<{
    session: AuthenticatedSession;
    state: GameState;
  }> {
    const room = await this.requireRoom(code);
    const session = await this.authenticate(code, token);
    if (session.captainId) {
      const wasConnected = room.state.captains[session.captainId]?.connected ?? false;
      room.state = setCaptainConnected(room.state, session.captainId, true);
      if (!wasConnected) {
        appendAudit(room, "CAPTAIN_RECONNECTED", "CAPTAIN", session.captainId);
        await this.save(room);
      }
    }
    return { session, state: publicState(room.state) };
  }

  async disconnectSession(code: string, token: string): Promise<GameState> {
    const room = await this.requireRoom(code);
    const session = await this.authenticate(code, token);
    let disconnected = false;
    if (session.captainId) {
      disconnected = room.state.captains[session.captainId]?.connected ?? false;
      room.state = setCaptainConnected(room.state, session.captainId, false);
    }
    let automaticPause = false;
    if (!["LOBBY", "PLAYER_IMPORT", "FINISHED", "PAUSED"].includes(room.state.phase)) {
      room.state = pauseGame(room.state);
      automaticPause = true;
    }
    if (session.captainId && disconnected) {
      appendAudit(room, "CAPTAIN_DISCONNECTED", "CAPTAIN", session.captainId, {
        automaticPause,
      });
    }
    await this.save(room);
    return publicState(room.state);
  }

  async getPublicState(codeInput: string): Promise<GameState> {
    return publicState((await this.requireRoom(codeInput)).state);
  }

  async getAuditLog(code: string, token: string, limit = 200): Promise<AuditEvent[]> {
    const room = await this.requireAdmin(code, token);
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
    return structuredClone(room.auditLog.slice(-safeLimit).reverse());
  }

  async importPlayerDrafts(code: string, token: string, drafts: readonly PlayerDraft[]) {
    const room = await this.requireAdmin(code, token);
    const validation = validatePlayerDrafts(drafts, room.state.captainIds.length);
    if (validation.canStart) {
      room.state = replacePlayers(room.state, validation.players);
      appendAudit(room, "PLAYERS_IMPORTED", "ADMIN", undefined, {
        playerCount: validation.players.length,
        warningCount: validation.issues.filter(({ severity }) => severity === "WARNING").length,
      });
      await this.save(room);
    }
    return { validation, state: publicState(room.state) };
  }

  async start(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = startGame(room.state, secureRandomIndex);
    appendAudit(room, "GAME_STARTED", "ADMIN", undefined, {
      captainCount: room.state.captainIds.length,
      playerCount: Object.keys(room.state.players).length,
    });
    await this.save(room);
    return publicState(room.state);
  }

  async submitAuction(code: string, token: string, action: AuctionAction): Promise<GameState> {
    const { room, captainId } = await this.requireCaptain(code, token);
    const phase = room.state.phase;
    const playerId = room.state.auction?.round?.playerId ?? null;
    const result = submitAuctionAction(room.state, captainId, action);
    room.state = result.result ? advanceGame(result.state, secureRandomIndex) : result.state;
    appendAudit(room, "AUCTION_ACTION", "CAPTAIN", captainId, {
      phase,
      playerId,
      action: action.type,
      amount: action.type === "BID" ? action.amount : null,
      roundResult: result.result?.kind ?? null,
      soldToCaptainId: result.result?.kind === "SALE" ? result.result.captainId : null,
      saleAmount: result.result?.kind === "SALE" ? result.result.amount : null,
    });
    await this.save(room);
    return publicState(room.state);
  }

  async freePick(
    code: string,
    token: string,
    playerId: string,
    position: Position,
  ): Promise<GameState> {
    const { room, captainId } = await this.requireCaptain(code, token);
    room.state = submitFreePick({ state: room.state, captainId, playerId, position });
    appendAudit(room, "FREE_PICK", "CAPTAIN", captainId, { playerId, position });
    await this.save(room);
    return publicState(room.state);
  }

  async pause(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = pauseGame(room.state);
    appendAudit(room, "GAME_PAUSED", "ADMIN", undefined, {
      pausedFrom: room.state.pausedFrom ?? null,
    });
    await this.save(room);
    return publicState(room.state);
  }

  async resume(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    const resumedPhase = room.state.pausedFrom ?? null;
    room.state = resumeGame(room.state);
    appendAudit(room, "GAME_RESUMED", "ADMIN", undefined, { resumedPhase });
    await this.save(room);
    return publicState(room.state);
  }

  async undo(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = undoLastSale(room.state);
    appendAudit(room, "SALE_UNDONE", "ADMIN");
    await this.save(room);
    return publicState(room.state);
  }

  private async requireRoom(codeInput: string): Promise<StoredRoom> {
    const code = codeInput.trim().toUpperCase();
    const room = await this.repository.loadByCode(code);
    if (!room) throw new RuleError("ROOM_NOT_FOUND", "房间不存在");
    room.auditLog ??= [];
    return room;
  }

  private async requireAdmin(code: string, token: string): Promise<StoredRoom> {
    const room = await this.requireRoom(code);
    if (!safeEqual(room.adminTokenHash, hashToken(token))) {
      throw new RuleError("ADMIN_REQUIRED", "需要管理员权限");
    }
    return room;
  }

  private async requireCaptain(code: string, token: string) {
    const room = await this.requireRoom(code);
    const tokenHash = hashToken(token);
    const captainId = Object.entries(room.captainTokenHashes).find(([, hash]) =>
      safeEqual(hash, tokenHash),
    )?.[0];
    if (!captainId) throw new RuleError("CAPTAIN_REQUIRED", "需要队长权限");
    return { room, captainId };
  }

  private async save(room: StoredRoom): Promise<void> {
    room.updatedAt = new Date().toISOString();
    await this.repository.save(room);
  }
}

function appendAudit(
  room: StoredRoom,
  type: AuditEventType,
  actorRole: SessionRole | "SYSTEM",
  actorId?: string,
  details: AuditEvent["details"] = {},
): void {
  room.auditLog.push({
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    type,
    actorRole,
    actorId,
    stateVersion: room.state.version,
    details,
  });
}

function createRoomCode(): string {
  return Array.from({ length: 6 }, () => roomAlphabet[randomInt(roomAlphabet.length)]).join("");
}

function secureRandomIndex(upperExclusive: number): number {
  return randomInt(upperExclusive);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function publicState(state: GameState): GameState {
  const result = structuredClone(state);
  result.canUndo = Boolean(result.undoSnapshot);
  result.roundStartSnapshot = undefined;
  result.undoSnapshot = undefined;
  return result;
}
