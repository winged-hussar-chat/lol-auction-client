import {
  AUCTION_PHASES,
  POSITIONS,
  type AuctionAction,
  type AuctionPhase,
  type BudgetPool,
  type Captain,
  type GameState,
  type Player,
  type Position,
  type RandomIndex,
  type RoundResult,
} from "./types.js";

const auctionPhaseSet = new Set<string>(AUCTION_PHASES);
const positionSet = new Set<string>(POSITIONS);

export class RuleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RuleError";
  }
}

export function createInitialState(input: {
  roomId: string;
  players: readonly Player[];
  captains: readonly Pick<Captain, "id" | "name">[];
}): GameState {
  const players = Object.fromEntries(
    input.players.map((player) => [player.id, structuredClone(player)]),
  );
  const captains = Object.fromEntries(
    input.captains.map((captain) => [
      captain.id,
      {
        ...captain,
        roster: {},
        budgets: { MID_JUG_POOL: 10, ADC_SUP_POOL: 10 },
        connected: true,
      } satisfies Captain,
    ]),
  );

  return {
    roomId: input.roomId,
    version: 0,
    phase: "LOBBY",
    players,
    captains,
    captainIds: input.captains.map(({ id }) => id),
  };
}

export function teamSize(captain: Captain): number {
  return 1 + Object.keys(captain.roster).length;
}

export function positionForPhase(phase: AuctionPhase): Position {
  const position = phase.split("_").at(-1);
  if (!position || !positionSet.has(position)) {
    throw new RuleError("INVALID_PHASE", `阶段 ${phase} 没有合法位置`);
  }
  return position as Position;
}

export function budgetPoolForPosition(position: Position): BudgetPool {
  return position === "MID" || position === "JUG"
    ? "MID_JUG_POOL"
    : "ADC_SUP_POOL";
}

export function eligiblePlayerIds(
  state: GameState,
  phase: AuctionPhase,
): string[] {
  const position = positionForPhase(phase);
  const isMain = phase.startsWith("MAIN_");
  return Object.values(state.players)
    .filter((player) => {
      if (player.status !== "AVAILABLE") return false;
      return isMain
        ? player.primaryPosition === position
        : player.secondaryPositions.includes(position);
    })
    .map(({ id }) => id);
}

export function shuffle<T>(values: readonly T[], randomIndex: RandomIndex): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapWith = randomIndex(index + 1);
    if (!Number.isInteger(swapWith) || swapWith < 0 || swapWith > index) {
      throw new RuleError("INVALID_RANDOM_INDEX", "随机数生成器返回了非法下标");
    }
    const current = result[index];
    const target = result[swapWith];
    if (current === undefined || target === undefined) continue;
    result[index] = target;
    result[swapWith] = current;
  }
  return result;
}

export function orderEligibleCaptains(
  state: GameState,
  position: Position,
  randomIndex: RandomIndex,
): string[] {
  const groups = new Map<number, string[]>();
  for (const captainId of state.captainIds) {
    const captain = state.captains[captainId];
    if (!captain || captain.roster[position]) continue;
    const size = teamSize(captain);
    groups.set(size, [...(groups.get(size) ?? []), captainId]);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .flatMap(([, captainIds]) => shuffle(captainIds, randomIndex));
}

export function startAuctionPhase(
  state: GameState,
  phase: AuctionPhase,
  randomIndex: RandomIndex,
): GameState {
  if (!auctionPhaseSet.has(phase)) {
    throw new RuleError("INVALID_PHASE", `不能启动拍卖阶段 ${phase}`);
  }
  const next = cloneForMutation(state);
  next.phase = phase;
  next.pausedFrom = undefined;
  next.auction = {
    phase,
    position: positionForPhase(phase),
    candidateIds: shuffle(eligiblePlayerIds(next, phase), randomIndex),
    cursor: 0,
  };
  next.roundStartSnapshot = undefined;
  bumpVersion(next);
  return next;
}

export function beginNextRound(
  state: GameState,
  randomIndex: RandomIndex,
): GameState {
  assertActiveAuction(state);
  if (requireAuction(state).round) {
    throw new RuleError("ROUND_ACTIVE", "当前候选选手竞拍尚未完成");
  }

  const next = cloneForMutation(state);
  const auction = requireAuction(next);
  while (auction.cursor < auction.candidateIds.length) {
    const playerId = auction.candidateIds[auction.cursor];
    const player = playerId ? next.players[playerId] : undefined;
    if (player?.status === "AVAILABLE") break;
    auction.cursor += 1;
  }

  const playerId = auction.candidateIds[auction.cursor];
  if (!playerId) {
    throw new RuleError("PHASE_COMPLETE", "当前位置候选选手已全部处理");
  }
  const captainOrder = orderEligibleCaptains(next, auction.position, randomIndex);
  if (captainOrder.length === 0) {
    throw new RuleError("NO_ELIGIBLE_CAPTAINS", "没有队长缺少当前拍卖位置");
  }

  auction.round = {
    playerId,
    captainOrder,
    nextCaptainIndex: 0,
    actions: {},
  };
  next.roundStartSnapshot = serializeSnapshot(next);
  bumpVersion(next);
  return next;
}

export function submitAuctionAction(
  state: GameState,
  captainId: string,
  action: AuctionAction,
): { state: GameState; result?: RoundResult } {
  assertActiveAuction(state);
  const next = cloneForMutation(state);
  const auction = requireAuction(next);
  const round = auction.round;
  if (!round) throw new RuleError("NO_ACTIVE_ROUND", "当前没有正在竞拍的选手");

  const expectedCaptainId = round.captainOrder[round.nextCaptainIndex];
  if (captainId !== expectedCaptainId) {
    throw new RuleError("NOT_YOUR_TURN", "当前不是该队长的操作顺位");
  }
  const captain = next.captains[captainId];
  if (!captain) throw new RuleError("CAPTAIN_NOT_FOUND", "队长不存在");

  validateAction(captain, auction.position, round.highestBid?.amount, action);
  round.actions[captainId] = action;
  if (action.type === "BID") {
    round.highestBid = { captainId, amount: action.amount };
  }
  round.nextCaptainIndex += 1;

  if (round.nextCaptainIndex < round.captainOrder.length) {
    bumpVersion(next);
    return { state: next };
  }

  const result = settleRound(next);
  bumpVersion(next);
  return { state: next, result };
}

export function pauseGame(state: GameState): GameState {
  if (state.phase === "PAUSED") {
    throw new RuleError("ALREADY_PAUSED", "游戏已经暂停");
  }
  const next = cloneForMutation(state);
  next.pausedFrom = state.phase;
  next.phase = "PAUSED";
  bumpVersion(next);
  return next;
}

export function resumeGame(state: GameState): GameState {
  if (state.phase !== "PAUSED" || !state.pausedFrom) {
    throw new RuleError("NOT_PAUSED", "游戏当前没有暂停");
  }
  const next = cloneForMutation(state);
  next.phase = state.pausedFrom;
  next.pausedFrom = undefined;
  bumpVersion(next);
  return next;
}

export function undoLastSale(state: GameState): GameState {
  if (!state.undoSnapshot) {
    throw new RuleError("NOTHING_TO_UNDO", "没有可撤销的最近成交");
  }
  const restored = JSON.parse(state.undoSnapshot) as GameState;
  restored.undoSnapshot = undefined;
  restored.roundStartSnapshot = serializeSnapshot(restored);
  restored.version = state.version + 1;
  return restored;
}

function validateAction(
  captain: Captain,
  position: Position,
  highestBid: number | undefined,
  action: AuctionAction,
): void {
  if (action.type === "PASS") return;
  if (!Number.isInteger(action.amount) || action.amount < 0) {
    throw new RuleError("INVALID_BID", "报价必须是大于或等于 0 的整数");
  }
  const pool = budgetPoolForPosition(position);
  if (action.amount > captain.budgets[pool]) {
    throw new RuleError("INSUFFICIENT_BUDGET", "报价超过对应资金池余额");
  }
  if (highestBid !== undefined && action.amount <= highestBid) {
    throw new RuleError("BID_NOT_HIGHER", "后手报价必须严格高于当前最高报价");
  }
}

function settleRound(state: GameState): RoundResult {
  const auction = requireAuction(state);
  const round = auction.round;
  if (!round) throw new RuleError("NO_ACTIVE_ROUND", "当前没有正在竞拍的选手");

  if (!round.highestBid) {
    const result: RoundResult = { kind: "NO_SALE", playerId: round.playerId };
    auction.cursor += 1;
    auction.round = undefined;
    state.roundStartSnapshot = undefined;
    return result;
  }

  const player = state.players[round.playerId];
  const captain = state.captains[round.highestBid.captainId];
  if (!player || !captain) {
    throw new RuleError("CORRUPT_STATE", "成交所需的选手或队长不存在");
  }
  const pool = budgetPoolForPosition(auction.position);
  player.status = "SOLD";
  player.soldToCaptainId = captain.id;
  player.soldPosition = auction.position;
  captain.roster[auction.position] = player.id;
  captain.budgets[pool] -= round.highestBid.amount;
  state.undoSnapshot = state.roundStartSnapshot;
  state.roundStartSnapshot = undefined;
  auction.cursor += 1;
  auction.round = undefined;

  return {
    kind: "SALE",
    playerId: player.id,
    captainId: captain.id,
    position: auction.position,
    amount: round.highestBid.amount,
  };
}

function assertActiveAuction(state: GameState): void {
  if (state.phase === "PAUSED") {
    throw new RuleError("GAME_PAUSED", "暂停期间不能改变游戏状态");
  }
  if (!state.auction || state.phase !== state.auction.phase) {
    throw new RuleError("NO_ACTIVE_AUCTION", "当前不在有效拍卖阶段");
  }
}

function requireAuction(state: GameState) {
  if (!state.auction) throw new RuleError("NO_ACTIVE_AUCTION", "没有拍卖状态");
  return state.auction;
}

function cloneForMutation(state: GameState): GameState {
  return structuredClone(state);
}

function serializeSnapshot(state: GameState): string {
  const snapshot = cloneForMutation(state);
  snapshot.undoSnapshot = undefined;
  snapshot.roundStartSnapshot = undefined;
  return JSON.stringify(snapshot);
}

function bumpVersion(state: GameState): void {
  state.version += 1;
}
