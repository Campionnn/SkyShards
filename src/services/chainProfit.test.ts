import { describe, expect, it } from "vitest";
import type { Data, Shard } from "../types/types";
import type { OrderLevel } from "./dataService";
import { CHAIN_BATCH_SIZE, getChainRows } from "./chainProfit";
import type { MarketData, MarketSettings } from "./profitCalculator";

/**
 * Multi-step fusion profits on a hand-built graph:
 *   M = 1 A + 1 B           (a cheap intermediate)
 *   T = 1 M + 1 C           (the target; buying M is dearer than fusing it)
 *   S = 1 A + 1 C           (a fusion that loses money: S sells for less than its inputs)
 *   D = 1 A + 1 B           (cheaper to buy than to fuse, but sells for more than fusing costs)
 *   P = 1 Q + 1 A, Q = 1 P + 1 B   (a recipe loop: P is bought, Q fused from it, P fused from Q)
 * fuse_amount is 1 everywhere so the costs are easy to follow.
 */

const shard = (id: string): Shard => ({ id, name: id, family: "", type: "", rarity: "common", fuse_amount: 1, internal_id: `SHARD_${id}`, rate: 0 });

const recipe = (input1: string, input2: string) => ({ inputs: [input1, input2] as [string, string], outputQuantity: 1, isReptile: false });

const data: Data = {
  shards: Object.fromEntries(["A", "B", "C", "M", "T", "S", "D", "P", "Q"].map((id) => [id, shard(id)])),
  recipes: {
    M: [recipe("A", "B")],
    T: [recipe("M", "C")],
    S: [recipe("A", "C")],
    D: [recipe("A", "B")],
    P: [recipe("Q", "A")],
    Q: [recipe("P", "B")],
  },
};

const level = (price: number): OrderLevel => ({ price, amount: 1000, orders: 1 });

const buyPrices = { A: 10, B: 20, C: 30, M: 100, T: 500, S: 1000, D: 5, P: 5, Q: 1000 };
const sellPrices = { A: 9, B: 18, C: 27, M: 90, T: 120, S: 35, D: 40, P: 4, Q: 900 };

const market: MarketData = {
  buyPrices,
  sellPrices,
  volumes: {},
  orderBooks: Object.fromEntries(
    Object.keys(buyPrices).map((id) => [
      id,
      { sellOffers: [level(buyPrices[id as keyof typeof buyPrices])], buyOrders: [level(sellPrices[id as keyof typeof sellPrices])] },
    ]),
  ),
  buyOverrides: new Set(),
  sellOverrides: new Set(["T"]),
};

const SETTINGS: MarketSettings = { buyMode: "instant", sellMode: "instant", taxPercent: 0, marketShare: 1 };

describe("getChainRows", () => {
  const { rows, treeFor } = getChainRows(data, market, SETTINGS, 0);
  const row = (id: string) => rows.find((r) => r.outputId === id)!;

  it("fuses intermediates when that beats buying them", () => {
    const target = row("T");
    // M fused = 10 + 20 = 30 (buying it costs 100), so T = 30 + 30 = 60.
    expect(target.costPerShard).toBeCloseTo(60);
    expect(target.depth).toBe(2);
    expect(target.profit).toBeCloseTo(120 - 60);
    expect(target.batchProfit).toBeCloseTo(60 * CHAIN_BATCH_SIZE);
    // A batch of 10 T: 10 fusions of M and 10 of T, buying 10 each of A, B and C.
    expect(target.fusionsPerBatch).toBe(20);
    expect(Object.fromEntries(target.materials)).toEqual({ A: 10, B: 10, C: 10 });
    expect(target.usesOverride).toBe(true);
    expect(treeFor("T").method).toBe("recipe");
  });

  it("limits a chain by its least traded shard at your market share (pages-audit A3)", () => {
    const volumes = {
      T: { instantBuy: 50, instantSell: 30 },
      A: { instantBuy: 100, instantSell: 100 },
      B: { instantBuy: 5, instantSell: 1000 },
      C: { instantBuy: 200, instantSell: 200 },
    };
    const liquid = { ...market, volumes };
    // A batch of 10 T buys 10 each of A, B and C: one of each per T. B (5/h bought instantly) is
    // the bottleneck; half of that is ours.
    const instant = getChainRows(data, liquid, { ...SETTINGS, marketShare: 0.5 }, 0).rows.find((r) => r.outputId === "T")!;
    expect(instant.volume).toBe(5);
    expect(instant.shardsPerHour).toBeCloseTo(2.5);
    expect(instant.profitPerHour).toBeCloseTo(60 * 2.5);
    expect(instant.fillHours).toBe(0);
    // With a sell offer, T waits behind the 1000 already offered and fills with instant buys (50/h).
    const offer = getChainRows(data, liquid, { ...SETTINGS, sellMode: "offer", marketShare: 0.5 }, 0).rows.find((r) => r.outputId === "T")!;
    expect(offer.fillHours).toBeCloseTo((1000 + 2.5) / 50);
    // Without volume data nothing can be traded.
    expect(row("T").shardsPerHour).toBe(0);
    expect(row("T").fillHours).toBe(Infinity);
  });

  it("prices a batch with whole fusions, like its shopping list (pages-audit A5)", () => {
    // E = F + C makes 2, F = A + B makes 2. Per shard: F 15, E (15 + 30) / 2 = 22.5. A batch of
    // 10 E takes 5 E fusions, so 5 F, so 3 F fusions (one F left over): 3 A, 3 B and 5 C.
    const two = (input1: string, input2: string) => ({ inputs: [input1, input2] as [string, string], outputQuantity: 2, isReptile: false });
    const batchData: Data = {
      shards: Object.fromEntries(["A", "B", "C", "E", "F"].map((id) => [id, shard(id)])),
      recipes: { E: [two("F", "C")], F: [two("A", "B")] },
    };
    const prices = { A: 10, B: 20, C: 30, E: 1000, F: 1000 };
    const batchMarket: MarketData = { ...market, buyPrices: prices, sellPrices: { ...prices, E: 40 }, sellOverrides: new Set() };
    const e = getChainRows(batchData, batchMarket, SETTINGS, 0).rows.find((r) => r.outputId === "E")!;
    expect(e.costPerShard).toBeCloseTo(22.5);
    expect(Object.fromEntries(e.materials)).toEqual({ A: 3, B: 3, C: 5 });
    expect(e.batchCost).toBeCloseTo(3 * 10 + 3 * 20 + 5 * 30);
    expect(e.batchShards).toBe(10);
    // 10 × 40 − 240, not 10 × (40 − 22.5).
    expect(e.batchProfit).toBeCloseTo(400 - 240);
  });

  it("sells every shard a batch's last fusion makes", () => {
    // Reptile, 1 × 1.2 with Crocodile 10: 9 fusions for 10 shards make 10.8.
    const reptileData: Data = {
      shards: Object.fromEntries(["A", "B", "R"].map((id) => [id, shard(id)])),
      recipes: { R: [{ inputs: ["A", "B"], outputQuantity: 1, isReptile: true }] },
    };
    const prices = { A: 10, B: 20, R: 1000 };
    const r = getChainRows(reptileData, { ...market, buyPrices: prices, sellPrices: { ...prices, R: 50 }, sellOverrides: new Set() }, SETTINGS, 10).rows[0];
    expect(r.batchShards).toBeCloseTo(10.8);
    expect(r.batchCost).toBeCloseTo(9 * 30);
    expect(r.batchProfit).toBeCloseTo(10.8 * 50 - 9 * 30);
  });

  it("applies tax to the sale", () => {
    const taxed = getChainRows(data, market, { ...SETTINGS, taxPercent: 10 }, 0).rows.find((r) => r.outputId === "T")!;
    expect(taxed.profit).toBeCloseTo(120 * 0.9 - 60);
  });

  it("keeps losing chains (filtered later by Only profitable) and lists every shard that has a recipe", () => {
    expect(row("S").profit).toBeCloseTo(35 - 40);
    // A, B and C have no recipe, so they never appear.
    expect(rows.map((r) => r.outputId).sort()).toEqual(["D", "M", "P", "Q", "S", "T"]);
  });

  it("fuses the result even when buying it is cheaper (pages-audit A1)", () => {
    // Buying D costs 5, fusing it 10 + 20; it still sells for 40.
    const fused = row("D");
    expect(fused.costPerShard).toBeCloseTo(30);
    expect(fused.profit).toBeCloseTo(40 - 30);
    expect(fused.depth).toBe(1);
    expect(treeFor("D").method).toBe("recipe");
  });

  it("keeps a fusing loop finite with the calculator's cycle nodes (pages-audit A4)", () => {
    // X = Y + A and Y = X + B, both reptile (1 × 1.2 with Crocodile 10): each makes the other
    // cheaper, so the solver picks both recipes and they form a loop (there is none without the
    // Crocodile: X = Y + A is always dearer than Y).
    const reptile = (input1: string, input2: string) => ({ inputs: [input1, input2] as [string, string], outputQuantity: 1, isReptile: true });
    const loopData: Data = {
      shards: Object.fromEntries(["A", "B", "X", "Y"].map((id) => [id, shard(id)])),
      recipes: { X: [reptile("Y", "A")], Y: [reptile("X", "B")] },
    };
    const prices = { A: 10, B: 10, X: 1000, Y: 1000 };
    const loopMarket: MarketData = { ...market, buyPrices: prices, sellPrices: prices, sellOverrides: new Set() };
    const loop = getChainRows(loopData, loopMarket, SETTINGS, 10);
    expect(loop.rows.map((r) => r.outputId).sort()).toEqual(["X", "Y"]);
    expect(loop.treeFor("X").method).toBe("cycle");
    const x = loop.rows.find((r) => r.outputId === "X")!;
    // The outside inputs, plus one fuse's worth of X bought to enter the loop (as in the calculator).
    expect([...x.materials.keys()].sort()).toEqual(["A", "B", "X"]);
    expect(x.materials.get("X")).toBe(1);
    expect(x.costPerShard).toBeLessThan(1000);
  });

  it("buys the result where it appears again lower in its own chain", () => {
    // P is bought (5) everywhere but at the top: P <- Q + A, Q <- P + B, so 5 + 20 + 10.
    const loop = row("P");
    expect(loop.costPerShard).toBeCloseTo(35);
    expect(loop.depth).toBe(2);
    expect(Object.fromEntries(loop.materials)).toEqual({ P: 10, B: 10, A: 10 });
  });
});
