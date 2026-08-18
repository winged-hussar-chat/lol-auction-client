import type { AuctionState, Player } from "@lol-auction/game-core";

export type CandidateProgress = "CURRENT" | "UPCOMING" | "SOLD" | "PASSED";

export interface CandidateListItem {
  playerId: string;
  order: number;
  progress: CandidateProgress;
}

export function buildCandidateList(
  auction: AuctionState,
  players: Record<string, Player>,
): CandidateListItem[] {
  return auction.candidateIds.map((playerId, index) => {
    let progress: CandidateProgress;
    if (index === auction.cursor) {
      progress = "CURRENT";
    } else if (index > auction.cursor) {
      progress = "UPCOMING";
    } else {
      progress = players[playerId]?.status === "SOLD" ? "SOLD" : "PASSED";
    }
    return { playerId, order: index + 1, progress };
  });
}
