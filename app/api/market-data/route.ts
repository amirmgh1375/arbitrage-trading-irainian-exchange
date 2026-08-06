import {
  EXCHANGES,
  TRACKED_SYMBOLS,
  type ExchangeHealth,
  type ExchangeName,
  type MarketDataResponse,
  type MarketQuote,
  type TrackedSymbol,
} from "../../lib/market-types";

export const dynamic = "force-dynamic";

type AdapterResult = {
  quotes: MarketQuote[];
  message?: string;
  limited?: boolean;
};

type BitpinMarket = {
  id: number;
  currency1?: { code?: string };
  currency2?: { code?: string };
  tradable?: boolean;
  suspended?: boolean;
};

type RamzinexPair = {
  id: number;
  base_currency?: { symbol?: { en?: string } };
  quote_currency?: { symbol?: { en?: string } };
  is_p2p_enabled?: boolean;
  is_temporarily_suspended?: boolean;
};

let bitpinCache: { expiresAt: number; markets: BitpinMarket[] } | null = null;
let ramzinexCache: { expiresAt: number; pairs: RamzinexPair[] } | null = null;

function numeric(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asSymbol(value: string | undefined): TrackedSymbol | null {
  const normalized = value?.toUpperCase();
  return TRACKED_SYMBOLS.find((symbol) => symbol === normalized) ?? null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6_000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "application/json",
        "user-agent": "ArbiterMarketScanner/0.1",
      },
      cache: "no-store",
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

function firstLevel(
  value: unknown,
): { price: number; quantity: number | null } | null {
  if (!Array.isArray(value) || !value.length) return null;
  const level = value[0];

  if (Array.isArray(level)) {
    const price = numeric(level[0]);
    const quantity = numeric(level[1]);
    return price ? { price, quantity: quantity || null } : null;
  }

  if (level && typeof level === "object") {
    const row = level as Record<string, unknown>;
    const price = numeric(row.price);
    const quantity = numeric(row.quantity ?? row.remain ?? row.amount);
    return price ? { price, quantity: quantity || null } : null;
  }

  return null;
}

async function fetchNobitex(): Promise<AdapterResult> {
  const data = await fetchJson<Record<string, unknown>>(
    "https://apiv2.nobitex.ir/v3/orderbook/all",
  );
  const quotes: MarketQuote[] = [];

  for (const symbol of TRACKED_SYMBOLS) {
    const book = data[`${symbol}IRT`] as
      | { bids?: unknown; asks?: unknown; lastUpdate?: number }
      | undefined;
    const bid = firstLevel(book?.bids);
    const ask = firstLevel(book?.asks);
    if (!bid || !ask) continue;

    quotes.push({
      exchange: "Nobitex",
      symbol,
      quoteCurrency: "IRT",
      // Nobitex's IRT order-book values are rial-denominated despite the symbol.
      // Normalize them to toman so every venue is compared in the same unit.
      bid: bid.price / 10,
      ask: ask.price / 10,
      bidQuantity: bid.quantity,
      askQuantity: ask.quantity,
      timestamp: numeric(book?.lastUpdate) || Date.now(),
      indicative: false,
      source: "Nobitex v3 order book",
    });
  }

  return { quotes };
}

async function fetchWallex(): Promise<AdapterResult> {
  const data = await fetchJson<{
    result?: Record<string, { bid?: unknown; ask?: unknown }>;
  }>("https://api.wallex.ir/v2/depth/all");
  const quotes: MarketQuote[] = [];

  for (const symbol of TRACKED_SYMBOLS) {
    const book = data.result?.[`${symbol}TMN`];
    const bid = firstLevel(book?.bid);
    const ask = firstLevel(book?.ask);
    if (!bid || !ask) continue;

    quotes.push({
      exchange: "Wallex",
      symbol,
      quoteCurrency: "IRT",
      bid: bid.price,
      ask: ask.price,
      bidQuantity: bid.quantity,
      askQuantity: ask.quantity,
      timestamp: Date.now(),
      indicative: false,
      source: "Wallex v2 depth",
    });
  }

  return { quotes };
}

async function bitpinMarkets(): Promise<BitpinMarket[]> {
  if (bitpinCache && bitpinCache.expiresAt > Date.now()) {
    return bitpinCache.markets;
  }

  const response = await fetchJson<{ results?: BitpinMarket[] }>(
    "https://api.bitpin.ir/v1/mkt/markets/?page=1",
  );
  const markets = response.results ?? [];
  bitpinCache = { expiresAt: Date.now() + 15 * 60_000, markets };
  return markets;
}

async function fetchBitpin(): Promise<AdapterResult> {
  const selected = (await bitpinMarkets()).filter(
    (market) =>
      asSymbol(market.currency1?.code) &&
      market.currency2?.code?.toUpperCase() === "IRT" &&
      market.tradable !== false &&
      market.suspended !== true,
  );

  const results = await Promise.allSettled(
    selected.flatMap((market) => [
      fetchJson<{ orders?: unknown }>(
        `https://api.bitpin.ir/v2/mth/actives/${market.id}/?type=buy`,
      ),
      fetchJson<{ orders?: unknown }>(
        `https://api.bitpin.ir/v2/mth/actives/${market.id}/?type=sell`,
      ),
    ]),
  );

  const quotes: MarketQuote[] = [];
  selected.forEach((market, index) => {
    const buyResult = results[index * 2];
    const sellResult = results[index * 2 + 1];
    if (buyResult.status !== "fulfilled" || sellResult.status !== "fulfilled") {
      return;
    }

    const symbol = asSymbol(market.currency1?.code);
    const bid = firstLevel(buyResult.value.orders);
    const ask = firstLevel(sellResult.value.orders);
    if (!symbol || !bid || !ask) return;

    quotes.push({
      exchange: "Bitpin",
      symbol,
      quoteCurrency: "IRT",
      bid: bid.price,
      ask: ask.price,
      bidQuantity: bid.quantity,
      askQuantity: ask.quantity,
      timestamp: Date.now(),
      indicative: false,
      source: "Bitpin v2 active orders",
    });
  });

  return { quotes };
}

async function ramzinexPairs(): Promise<RamzinexPair[]> {
  if (ramzinexCache && ramzinexCache.expiresAt > Date.now()) {
    return ramzinexCache.pairs;
  }

  const response = await fetchJson<{ data?: { pairs?: RamzinexPair[] } }>(
    "https://api.ramzinex.com/exchange/api/v2.0/exchange/pairs",
  );
  const pairs = response.data?.pairs ?? [];
  ramzinexCache = { expiresAt: Date.now() + 15 * 60_000, pairs };
  return pairs;
}

async function fetchRamzinex(): Promise<AdapterResult> {
  const pairs = (await ramzinexPairs()).filter(
    (pair) =>
      asSymbol(pair.base_currency?.symbol?.en) &&
      pair.quote_currency?.symbol?.en?.toUpperCase() === "IRR" &&
      pair.is_p2p_enabled !== false &&
      pair.is_temporarily_suspended !== true,
  );

  const results = await Promise.allSettled(
    pairs.map((pair) =>
      fetchJson<{ data?: { buys?: unknown; sells?: unknown } }>(
        `https://publicapi.ramzinex.com/exchange/api/v1.0/exchange/orderbooks/${pair.id}/buys_sells`,
      ),
    ),
  );
  const quotes: MarketQuote[] = [];

  pairs.forEach((pair, index) => {
    const result = results[index];
    if (result.status !== "fulfilled") return;
    const symbol = asSymbol(pair.base_currency?.symbol?.en);
    const bid = firstLevel(result.value.data?.buys);
    const ask = firstLevel(result.value.data?.sells);
    if (!symbol || !bid || !ask) return;

    quotes.push({
      exchange: "Ramzinex",
      symbol,
      quoteCurrency: "IRT",
      bid: bid.price / 10,
      ask: ask.price / 10,
      bidQuantity: bid.quantity,
      askQuantity: ask.quantity,
      timestamp: Date.now(),
      indicative: false,
      source: "Ramzinex public order book",
    });
  });

  return { quotes };
}

async function fetchAbanTether(): Promise<AdapterResult> {
  return {
    quotes: [],
    limited: true,
    message:
      "Connector ready; a documented public executable order book is not currently available.",
  };
}

const adapters: Record<ExchangeName, () => Promise<AdapterResult>> = {
  Nobitex: fetchNobitex,
  Wallex: fetchWallex,
  Bitpin: fetchBitpin,
  Ramzinex: fetchRamzinex,
  "Aban Tether": fetchAbanTether,
};

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  const results = await Promise.all(
    EXCHANGES.map(async (exchange) => {
      const exchangeStartedAt = Date.now();
      try {
        const result = await adapters[exchange]();
        const health: ExchangeHealth = {
          exchange,
          status: result.limited ? "limited" : "live",
          latencyMs: Date.now() - exchangeStartedAt,
          markets: result.quotes.length,
          message:
            result.message ??
            `${result.quotes.length} executable order books connected`,
        };
        return { quotes: result.quotes, health };
      } catch (error) {
        const rawMessage = error instanceof Error ? error.message : "Feed unavailable";
        const health: ExchangeHealth = {
          exchange,
          status: "offline",
          latencyMs: Date.now() - exchangeStartedAt,
          markets: 0,
          message: rawMessage.length > 120 ? `${rawMessage.slice(0, 117)}…` : rawMessage,
        };
        return { quotes: [] as MarketQuote[], health };
      }
    }),
  );

  const payload: MarketDataResponse = {
    generatedAt: Date.now(),
    quoteCurrency: "IRT",
    quotes: results.flatMap((result) => result.quotes),
    health: results.map((result) => result.health),
    warnings: [
      "Signals assume funds are already available on both exchanges.",
      "Confirm withdrawal network, wallet status, and account-specific fees before trading.",
      `Full scan completed in ${Date.now() - startedAt} ms.`,
    ],
  };

  return Response.json(payload, {
    headers: {
      "cache-control": "no-store, max-age=0",
    },
  });
}
