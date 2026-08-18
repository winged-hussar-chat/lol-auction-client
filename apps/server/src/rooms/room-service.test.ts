import { describe, expect, it } from "vitest";
import { POSITIONS, type GameState } from "@lol-auction/game-core";
import { InMemoryRoomRepository } from "./repository.js";
import { RoomService } from "./room-service.js";

function validDrafts() {
  const positions = ["MID", "JUG", "ADC", "SUP"] as const;
  return positions.flatMap((position, positionIndex) =>
    Array.from({ length: 6 }, (_, playerIndex) => ({
      sourceRow: positionIndex * 6 + playerIndex + 2,
      id: `${position}-${playerIndex + 1}`,
      primaryPosition: position,
      secondaryPositions: [positions[(positionIndex + 1) % positions.length]!],
    })),
  );
}

describe("RoomService", () => {
  it("creates a room, joins six captains, imports players and starts", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const admin = await service.createRoom();
    for (let index = 1; index <= 6; index += 1) {
      await service.joinRoom(admin.code, `队长${index}`);
    }

    const imported = await service.importPlayerDrafts(admin.code, admin.token, validDrafts());
    expect(imported.validation.canStart).toBe(true);
    expect(Object.keys(imported.state.players)).toHaveLength(24);

    const started = await service.start(admin.code, admin.token);
    expect(started.phase).toBe("MAIN_MID");
    expect(started.auction?.round?.captainOrder).toHaveLength(6);
    expect(started.undoSnapshot).toBeUndefined();
  });

  it("rejects an invalid administrator token", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const admin = await service.createRoom();
    await expect(service.start(admin.code, crypto.randomUUID())).rejects.toMatchObject({
      code: "ADMIN_REQUIRED",
    });
  });

  it("pauses an active draft when a captain disconnects and preserves progress on reconnect", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const admin = await service.createRoom();
    const captains = [];
    for (let index = 1; index <= 6; index += 1) {
      captains.push(await service.joinRoom(admin.code, `队长${index}`));
    }
    await service.importPlayerDrafts(admin.code, admin.token, validDrafts());
    const started = await service.start(admin.code, admin.token);
    const disconnectedCaptain = captains[0]!;
    const roundBeforeDisconnect = started.auction?.round;

    const paused = await service.disconnectSession(admin.code, disconnectedCaptain.token);

    expect(paused.phase).toBe("PAUSED");
    expect(paused.captains[disconnectedCaptain.captainId]?.connected).toBe(false);
    expect(paused.auction?.round).toEqual(roundBeforeDisconnect);

    const reconnected = await service.resumeSession(admin.code, disconnectedCaptain.token);
    expect(reconnected.state.phase).toBe("PAUSED");
    expect(reconnected.state.captains[disconnectedCaptain.captainId]?.connected).toBe(true);
    expect(reconnected.state.auction?.round).toEqual(roundBeforeDisconnect);

    const audit = await service.getAuditLog(admin.code, admin.token);
    expect(audit.slice(0, 2).map(({ type }) => type)).toEqual([
      "CAPTAIN_RECONNECTED",
      "CAPTAIN_DISCONNECTED",
    ]);
    await expect(service.getAuditLog(admin.code, disconnectedCaptain.token)).rejects.toMatchObject({
      code: "ADMIN_REQUIRED",
    });
  });

  it("finishes a complete match and restores it through a new service instance", async () => {
    const repository = new InMemoryRoomRepository();
    const service = new RoomService(repository);
    const admin = await service.createRoom();
    const tokenByCaptainId = new Map<string, string>();
    for (let index = 1; index <= 6; index += 1) {
      const captain = await service.joinRoom(admin.code, `队长${index}`);
      tokenByCaptainId.set(captain.captainId, captain.token);
    }
    await service.importPlayerDrafts(admin.code, admin.token, validDrafts());
    let state: GameState = await service.start(admin.code, admin.token);

    let actionCount = 0;
    while (state.phase !== "FREE_PICK" && state.phase !== "FINISHED") {
      const round = state.auction?.round;
      expect(round).toBeDefined();
      const captainId = round!.captainOrder[round!.nextCaptainIndex]!;
      state = await service.submitAuction(
        admin.code,
        tokenByCaptainId.get(captainId)!,
        { type: "PASS" },
      );
      actionCount += 1;
      expect(actionCount).toBeLessThan(500);
    }

    let pickCount = 0;
    while (state.phase === "FREE_PICK") {
      const captainId = state.freePick!.captainOrder[state.freePick!.captainIndex]!;
      const captain = state.captains[captainId]!;
      const position = POSITIONS.find((candidate) => !captain.roster[candidate])!;
      const playerId = Object.values(state.players).find(({ status }) => status === "AVAILABLE")!.id;
      state = await service.freePick(
        admin.code,
        tokenByCaptainId.get(captainId)!,
        playerId,
        position,
      );
      pickCount += 1;
      expect(pickCount).toBeLessThanOrEqual(24);
    }

    expect(state.phase).toBe("FINISHED");
    expect(actionCount).toBeGreaterThan(0);
    expect(pickCount).toBe(24);
    expect(state.captainIds.every((id) => Object.keys(state.captains[id]!.roster).length === 4)).toBe(true);

    const restartedService = new RoomService(repository);
    const restored = await restartedService.resumeSession(admin.code, admin.token);
    expect(restored.session.role).toBe("ADMIN");
    expect(restored.state).toEqual(state);

    const audit = await restartedService.getAuditLog(admin.code, admin.token, 500);
    expect(audit[0]?.type).toBe("FREE_PICK");
    expect(audit.some(({ type }) => type === "GAME_STARTED")).toBe(true);
    expect(audit.filter(({ type }) => type === "AUCTION_ACTION")).toHaveLength(actionCount);
    expect(audit.filter(({ type }) => type === "FREE_PICK")).toHaveLength(pickCount);
  });
});
