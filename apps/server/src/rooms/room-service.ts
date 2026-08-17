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
import type { AuthenticatedSession, StoredRoom } from "./types.js";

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
      createdAt: now,
      updatedAt: now,
    };
    await this.repository.save(room);
    return { code, token, state: publicState(room.state) };
  }

  async joinRoom(codeInput: string, name: string) {
    const room = await this.requireRoom(codeInput);
    const captainId = randomUUID();
    const token = randomUUID();
    room.state = addCaptain(room.state, { id: captainId, name });
    room.captainTokenHashes[captainId] = hashToken(token);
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
      room.state = setCaptainConnected(room.state, session.captainId, true);
      await this.save(room);
    }
    return { session, state: publicState(room.state) };
  }

  async disconnectSession(code: string, token: string): Promise<GameState> {
    const room = await this.requireRoom(code);
    const session = await this.authenticate(code, token);
    if (session.captainId) {
      room.state = setCaptainConnected(room.state, session.captainId, false);
    }
    if (!["LOBBY", "PLAYER_IMPORT", "FINISHED", "PAUSED"].includes(room.state.phase)) {
      room.state = pauseGame(room.state);
    }
    await this.save(room);
    return publicState(room.state);
  }

  async getPublicState(codeInput: string): Promise<GameState> {
    return publicState((await this.requireRoom(codeInput)).state);
  }

  async importPlayerDrafts(code: string, token: string, drafts: readonly PlayerDraft[]) {
    const room = await this.requireAdmin(code, token);
    const validation = validatePlayerDrafts(drafts, room.state.captainIds.length);
    if (validation.canStart) {
      room.state = replacePlayers(room.state, validation.players);
      await this.save(room);
    }
    return { validation, state: publicState(room.state) };
  }

  async start(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = startGame(room.state, secureRandomIndex);
    await this.save(room);
    return publicState(room.state);
  }

  async submitAuction(code: string, token: string, action: AuctionAction): Promise<GameState> {
    const { room, captainId } = await this.requireCaptain(code, token);
    const result = submitAuctionAction(room.state, captainId, action);
    room.state = result.result ? advanceGame(result.state, secureRandomIndex) : result.state;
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
    await this.save(room);
    return publicState(room.state);
  }

  async pause(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = pauseGame(room.state);
    await this.save(room);
    return publicState(room.state);
  }

  async resume(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = resumeGame(room.state);
    await this.save(room);
    return publicState(room.state);
  }

  async undo(code: string, token: string): Promise<GameState> {
    const room = await this.requireAdmin(code, token);
    room.state = undoLastSale(room.state);
    await this.save(room);
    return publicState(room.state);
  }

  private async requireRoom(codeInput: string): Promise<StoredRoom> {
    const code = codeInput.trim().toUpperCase();
    const room = await this.repository.loadByCode(code);
    if (!room) throw new RuleError("ROOM_NOT_FOUND", "房间不存在");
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
