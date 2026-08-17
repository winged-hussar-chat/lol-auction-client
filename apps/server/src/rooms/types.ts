import type { GameState } from "@lol-auction/game-core";

export type SessionRole = "ADMIN" | "CAPTAIN";

export interface StoredRoom {
  id: string;
  code: string;
  adminTokenHash: string;
  captainTokenHashes: Record<string, string>;
  state: GameState;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedSession {
  role: SessionRole;
  captainId?: string;
}
