import { createInitialState, startGame, type AuctionState, type GameState, type Player } from "@lol-auction/game-core";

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

export function createPreviewState(state: GameState): GameState {
  const captains = Array.from({ length: 6 }, (_, index) => ({
    id: `preview-${index + 1}`,
    name: `预览队长${index + 1}`,
  }));
  const previewBase = createInitialState({
    roomId: `${state.roomId}-preview`,
    players: Object.values(state.players),
    captains,
  });
  return startGame(previewBase, () => 0, { allowInsufficientPlayers: true });
}
