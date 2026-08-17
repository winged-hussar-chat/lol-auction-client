import { describe, expect, it } from "vitest";
import {
  advanceGame,
  createInitialState,
  submitFreePick,
  validatePlayerDrafts,
  type GameState,
  type Player,
} from "./index.js";

const firstIndex = () => 0;

function freePickReadyState(): GameState {
  const players: Player[] = ["p1", "p2", "p3"].map((id, index) => ({
    id,
    primaryPosition: "MID",
    secondaryPositions: ["JUG"],
    status: "AVAILABLE",
  }));
  const state = createInitialState({
    roomId: "free-pick-room",
    players,
    captains: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
  });
  state.captains.b!.roster.MID = "sold-before";
  state.phase = "SECONDARY_SUP";
  state.auction = {
    phase: "SECONDARY_SUP",
    position: "SUP",
    candidateIds: [],
    cursor: 0,
  };
  return state;
}

describe("game lifecycle", () => {
  it("enters free pick with smaller teams first", () => {
    const state = advanceGame(freePickReadyState(), firstIndex);
    expect(state.phase).toBe("FREE_PICK");
    expect(state.freePick!.captainOrder[0]).toBe("a");
  });

  it("lets one captain pick continuously until the roster is full", () => {
    let state = advanceGame(freePickReadyState(), firstIndex);
    state = submitFreePick({ state, captainId: "a", playerId: "p1", position: "MID" });
    expect(state.freePick!.captainOrder[state.freePick!.captainIndex]).toBe("a");
    state = submitFreePick({ state, captainId: "a", playerId: "p2", position: "JUG" });
    expect(state.captains.a!.budgets.MID_JUG_POOL).toBe(10);
  });
});

describe("player import validation", () => {
  it("reports duplicate ids, invalid positions and insufficient supply", () => {
    const result = validatePlayerDrafts(
      [
        {
          sourceRow: 2,
          id: "1",
          primaryPosition: "MID",
          secondaryPositions: ["SUP"],
        },
        {
          sourceRow: 3,
          id: "1",
          primaryPosition: "TOP",
          secondaryPositions: ["TOP"],
        },
      ],
      6,
    );
    expect(result.canStart).toBe(false);
    expect(result.issues.map(({ code }) => code)).toEqual(
      expect.arrayContaining(["DUPLICATE_ID", "INVALID_PRIMARY_POSITION", "INSUFFICIENT_PLAYERS"]),
    );
  });
});
