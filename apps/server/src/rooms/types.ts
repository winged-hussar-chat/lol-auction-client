import type { GameState } from "@lol-auction/game-core";

export type SessionRole = "ADMIN" | "CAPTAIN";

export type AuditEventType =
  | "ROOM_CREATED"
  | "CAPTAIN_JOINED"
  | "PLAYERS_IMPORTED"
  | "GAME_STARTED"
  | "AUCTION_ACTION"
  | "FREE_PICK"
  | "GAME_PAUSED"
  | "GAME_RESUMED"
  | "SALE_UNDONE"
  | "CAPTAIN_DISCONNECTED"
  | "CAPTAIN_RECONNECTED";

export interface AuditEvent {
  id: string;
  occurredAt: string;
  type: AuditEventType;
  actorRole: SessionRole | "SYSTEM";
  actorId?: string | undefined;
  stateVersion: number;
  details: Record<string, string | number | boolean | null>;
}

export interface StoredRoom {
  id: string;
  code: string;
  adminTokenHash: string;
  captainTokenHashes: Record<string, string>;
  state: GameState;
  auditLog: AuditEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedSession {
  role: SessionRole;
  captainId?: string;
}
