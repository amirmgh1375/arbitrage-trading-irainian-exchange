import assert from "node:assert/strict";
import test from "node:test";

import { bestLevel } from "../app/api/market-data/route.ts";
import { calculateOpportunities } from "../app/lib/arbitrage.ts";

const settings = {
  notional: 10_000,
  takerFeePercent: 0.25,
  transferReserve: 100,
  minimumProfit: 300,
};

function quote(exchange, bid, ask, quantity = 1_000) {
  return {
    exchange,
    symbol: "BTC",
    quoteCurrency: "IRT",
    bid,
    ask,
    bidQuantity: quantity,
    askQuantity: quantity,
    timestamp: Date.now(),
    indicative: false,
    source: "test",
  };
}

test("calculates net ROI from total committed capital", () => {
  const opportunity = calculateOpportunities(
    [quote("Nobitex", 99, 100), quote("Wallex", 105, 106)],
    settings,
  ).find(({ symbol }) => symbol === "BTC");

  assert.ok(opportunity);

  assert.equal(opportunity.buyExchange, "Nobitex");
  assert.equal(opportunity.sellExchange, "Wallex");
  assert.equal(opportunity.netProfit, 348.75);
  assert.ok(Math.abs(opportunity.netSpreadPercent - 3.4444444444) < 0.000001);
  assert.equal(opportunity.status, "signal");
});

test("a fixed reserve cannot create a multi-hundred-percent displayed loss", () => {
  const opportunity = calculateOpportunities(
    [quote("Nobitex", 99, 100, 1), quote("Wallex", 101, 102, 1)],
    { ...settings, takerFeePercent: 0, transferReserve: 250 },
  ).find(({ symbol }) => symbol === "BTC");

  assert.ok(opportunity);

  assert.equal(opportunity.netProfit, -249);
  assert.ok(opportunity.netSpreadPercent > -100);
  assert.ok(opportunity.netSpreadPercent < 0);
  assert.equal(opportunity.status, "watch");
});

test("rejects implausible cross-venue price mismatches", () => {
  const opportunity = calculateOpportunities(
    [quote("Nobitex", 99, 100), quote("Wallex", 4_000, 4_010)],
    settings,
  ).find(({ symbol }) => symbol === "BTC");

  assert.ok(opportunity);

  assert.equal(opportunity.status, "unavailable");
  assert.equal(opportunity.buyExchange, null);
  assert.equal(opportunity.netSpreadPercent, 0);
});

test("selects the actual best level even when an exchange book is unsorted", () => {
  const levels = [[122, 2], [121, 3], [125, 1]];

  assert.deepEqual(bestLevel(levels, "bid"), { price: 125, quantity: 1 });
  assert.deepEqual(bestLevel(levels, "ask"), { price: 121, quantity: 3 });
});
