import { describe, expect, it } from "vitest";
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
  });
});
