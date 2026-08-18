import { describe, expect, it } from "vitest";
import { RoomCommandQueue } from "./room-command-queue.js";

describe("RoomCommandQueue", () => {
  it("runs commands for the same room in arrival order", async () => {
    const queue = new RoomCommandQueue();
    const order: string[] = [];
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve;
    });

    const first = queue.run("abc123", async () => {
      order.push("first:start");
      markFirstStarted();
      await firstGate;
      order.push("first:end");
    });
    const second = queue.run("ABC123", async () => {
      order.push("second");
    });

    await firstStarted;
    expect(order).toEqual(["first:start"]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first:start", "first:end", "second"]);
  });

  it("continues after a failed command", async () => {
    const queue = new RoomCommandQueue();
    await expect(queue.run("ABC123", async () => Promise.reject(new Error("failed")))).rejects.toThrow("failed");
    await expect(queue.run("ABC123", async () => "ok")).resolves.toBe("ok");
  });
});
