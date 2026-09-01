export const POSITIONS = ["MID", "JUG", "ADC", "SUP"] as const;
export type Position = (typeof POSITIONS)[number];

export const AUCTION_PHASES = [
  "MAIN_MID",
  "MAIN_JUG",
  "MAIN_ADC",
  "MAIN_SUP",
  "SECONDARY_MID",
  "SECONDARY_JUG",
  "SECONDARY_ADC",
  "SECONDARY_SUP",
] as const;
export type AuctionPhase = (typeof AUCTION_PHASES)[number];

export type GamePhase =
  | "LOBBY"
  | "PLAYER_IMPORT"
  | AuctionPhase
  | "FREE_PICK"
  | "FINISHED"
  | "PAUSED";

export type PlayerStatus = "AVAILABLE" | "SOLD" | "SUBSTITUTE";
export type BudgetPool = "MID_JUG_POOL" | "ADC_SUP_POOL";

export interface Player {
  id: string;
  primaryPosition: Position;
  secondaryPositions: readonly Position[];
  rank?: string | undefined;
  declaration?: string | undefined;
  biography?: string | undefined;
  status: PlayerStatus;
  soldToCaptainId?: string | undefined;
  soldPosition?: Position | undefined;
}

export interface Captain {
  id: string;
  name: string;
  roster: Partial<Record<Position, string>>;
  budgets: Record<BudgetPool, number>;
  connected: boolean;
}

export type AuctionAction =
  | { type: "PASS" }
  | { type: "BID"; amount: number };

export interface HighestBid {
  captainId: string;
  amount: number;
}

export interface AuctionRound {
  playerId: string;
  captainOrder: string[];
  nextCaptainIndex: number;
  actions: Record<string, AuctionAction>;
  highestBid?: HighestBid | undefined;
}

export interface AuctionState {
  phase: AuctionPhase;
  position: Position;
  candidateIds: string[];
  cursor: number;
  round?: AuctionRound | undefined;
}

export interface FreePickState {
  captainOrder: string[];
  captainIndex: number;
}

export interface GameState {
  roomId: string;
  version: number;
  phase: GamePhase;
  pausedFrom?: Exclude<GamePhase, "PAUSED"> | undefined;
  players: Record<string, Player>;
  captains: Record<string, Captain>;
  captainIds: string[];
  auction?: AuctionState | undefined;
  freePick?: FreePickState | undefined;
  roundStartSnapshot?: string | undefined;
  undoSnapshot?: string | undefined;
  canUndo?: boolean | undefined;
}

export type RandomIndex = (upperExclusive: number) => number;

export interface SaleResult {
  kind: "SALE";
  playerId: string;
  captainId: string;
  position: Position;
  amount: number;
}

export interface NoSaleResult {
  kind: "NO_SALE";
  playerId: string;
}

export type RoundResult = SaleResult | NoSaleResult;

export interface PlayerDraft {
  sourceRow: number;
  id: string;
  primaryPosition: string;
  secondaryPositions: readonly string[];
  rank?: string | undefined;
  declaration?: string | undefined;
  biography?: string | undefined;
}

export interface ImportIssue {
  severity: "ERROR" | "WARNING";
  code: string;
  message: string;
  sourceRow?: number;
}

export interface PlayerValidationResult {
  players: Player[];
  issues: ImportIssue[];
  canStart: boolean;
  supplyByPosition: Record<Position, number>;
}
