import type { AuctionState, Player } from "@lol-auction/game-core";
import { describe, expect, it } from "vitest";
import { buildCandidateList } from "./auction-view";

function player(id: string, status: Player["status"] = "AVAILABLE"): Player {
  return {
    id,
    primaryPosition: "MID",
    secondaryPositions: ["JUG"],
    status,
  };
}

function auction(cursor: number): AuctionState {
  return {
    phase: "MAIN_MID",
    position: "MID",
    candidateIds: ["P01", "P02", "P03", "P04"],
    cursor,
  };
}

describe("auction candidate list", () => {
  it("publishes the complete fixed order with current and upcoming players", () => {
    const players = Object.fromEntries(["P01", "P02", "P03", "P04"].map((id) => [id, player(id)]));
    expect(buildCandidateList(auction(0), players)).toEqual([
      { playerId: "P01", order: 1, progress: "CURRENT" },
      { playerId: "P02", order: 2, progress: "UPCOMING" },
      { playerId: "P03", order: 3, progress: "UPCOMING" },
      { playerId: "P04", order: 4, progress: "UPCOMING" },
    ]);
  });

  it("distinguishes completed sales from players passed by everyone", () => {
    const players = {
      P01: player("P01", "SOLD"),
      P02: player("P02"),
      P03: player("P03"),
      P04: player("P04"),
    };
    expect(buildCandidateList(auction(2), players).map(({ progress }) => progress)).toEqual([
      "SOLD",
      "PASSED",
      "CURRENT",
      "UPCOMING",
    ]);
  });
});
