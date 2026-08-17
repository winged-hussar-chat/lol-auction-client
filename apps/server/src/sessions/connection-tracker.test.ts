import { describe, expect, it } from "vitest";
import { SessionConnectionTracker } from "./connection-tracker.js";

describe("SessionConnectionTracker", () => {
  it("counts the same socket only once", () => {
    const tracker = new SessionConnectionTracker();
    expect(tracker.bind("room:token", "socket-1")).toBe(1);
    expect(tracker.bind("room:token", "socket-1")).toBe(1);
    expect(tracker.release("room:token", "socket-1")).toBe(0);
  });

  it("keeps the session online while another socket remains", () => {
    const tracker = new SessionConnectionTracker();
    tracker.bind("room:token", "socket-1");
    tracker.bind("room:token", "socket-2");
    expect(tracker.release("room:token", "socket-1")).toBe(1);
    expect(tracker.release("room:token", "socket-2")).toBe(0);
  });
});
