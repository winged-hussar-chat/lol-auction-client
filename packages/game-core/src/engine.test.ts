import { describe, expect, it } from "vitest";
import {
  RuleError,
  beginNextRound,
  createInitialState,
  orderEligibleCaptains,
  pauseGame,
  resumeGame,
  startAuctionPhase,
  submitAuctionAction,
  undoLastSale,
  type GameState,
  type Player,
} from "./index.js";

const players: Player[] = [
  {
    id: "p1",
    name: "中单一号",
    primaryPosition: "MID",
    secondaryPositions: ["SUP"],
    status: "AVAILABLE",
  },
  {
    id: "p2",
    name: "中单二号",
    primaryPosition: "MID",
    secondaryPositions: ["JUG"],
    status: "AVAILABLE",
  },
];

const firstIndex = () => 0;

function initial(): GameState {
  return createInitialState({
    roomId: "room-1",
    players,
    captains: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
    ],
  });
}

function activeRound(): GameState {
  return beginNextRound(startAuctionPhase(initial(), "MAIN_MID", firstIndex), firstIndex);
}

describe("captain ordering", () => {
  it("always places a smaller team before larger teams", () => {
    const state = initial();
    state.captains.b!.roster.JUG = "already-sold";
    state.captains.c!.roster.ADC = "already-sold";
    expect(orderEligibleCaptains(state, "MID", firstIndex)[0]).toBe("a");
  });
});

describe("auction rules", () => {
  it("accepts a zero bid and requires later bids to be strictly higher", () => {
    let state = activeRound();
    const [first, second] = state.auction!.round!.captainOrder;
    ({ state } = submitAuctionAction(state, first!, { type: "BID", amount: 0 }));

    expect(() =>
      submitAuctionAction(state, second!, { type: "BID", amount: 0 }),
    ).toThrowError(new RuleError("BID_NOT_HIGHER", "后手报价必须严格高于当前最高报价"));
  });

  it("keeps the player available when everyone passes", () => {
    let state = activeRound();
    let result;
    for (const captainId of state.auction!.round!.captainOrder) {
      ({ state, result } = submitAuctionAction(state, captainId, { type: "PASS" }));
    }
    expect(result).toEqual({ kind: "NO_SALE", playerId: "p2" });
    expect(state.players.p2!.status).toBe("AVAILABLE");
  });

  it("charges the pool for the actual purchased position", () => {
    let state = beginNextRound(
      startAuctionPhase(initial(), "SECONDARY_SUP", firstIndex),
      firstIndex,
    );
    const order = state.auction!.round!.captainOrder;
    ({ state } = submitAuctionAction(state, order[0]!, { type: "BID", amount: 3 }));
    for (const captainId of order.slice(1)) {
      ({ state } = submitAuctionAction(state, captainId, { type: "PASS" }));
    }
    const winner = state.captains[order[0]!]!;
    expect(winner.budgets.ADC_SUP_POOL).toBe(7);
    expect(winner.budgets.MID_JUG_POOL).toBe(10);
    expect(winner.roster.SUP).toBe("p1");
  });

  it("restores the exact round order when undoing the latest sale", () => {
    let state = activeRound();
    const originalOrder = [...state.auction!.round!.captainOrder];
    ({ state } = submitAuctionAction(state, originalOrder[0]!, { type: "BID", amount: 2 }));
    for (const captainId of originalOrder.slice(1)) {
      ({ state } = submitAuctionAction(state, captainId, { type: "PASS" }));
    }

    state = undoLastSale(state);
    expect(state.auction!.round!.captainOrder).toEqual(originalOrder);
    expect(state.auction!.round!.actions).toEqual({});
    expect(state.players.p2!.status).toBe("AVAILABLE");
    expect(state.captains[originalOrder[0]!]!.budgets.MID_JUG_POOL).toBe(10);
  });
});

describe("pause and resume", () => {
  it("preserves the exact active round", () => {
    const before = activeRound();
    const paused = pauseGame(before);
    expect(() =>
      submitAuctionAction(paused, paused.auction!.round!.captainOrder[0]!, {
        type: "PASS",
      }),
    ).toThrowError(/暂停期间/);

    const resumed = resumeGame(paused);
    expect(resumed.phase).toBe("MAIN_MID");
    expect(resumed.auction!.round).toEqual(before.auction!.round);
  });
});
