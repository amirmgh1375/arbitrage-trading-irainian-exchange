import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${pathname}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the arbitrage dashboard shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Arbiter — Iranian Crypto Arbitrage Scanner<\/title>/i);
  assert.match(html, /Arbitrage desk/);
  assert.match(html, /Opportunity board/);
  assert.match(html, /Exchange health/);
  assert.match(html, /Cost model/);
  assert.match(html, /No route/);
  assert.doesNotMatch(html, /Signal only/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/i);
});

test("ships the live market route and removes disposable starter assets", async () => {
  const [route, dashboard, packageJson] = await Promise.all([
    readFile(new URL("../app/api/market-data/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ArbitrageDashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  for (const exchange of ["Nobitex", "Wallex", "Bitpin", "Ramzinex", "Aban Tether"]) {
    assert.match(route, new RegExp(exchange.replace(" ", "\\s"), "i"));
  }
  assert.match(route, /orderbook|depth/);
  assert.match(dashboard, /calculateOpportunities/);
  assert.match(dashboard, /minimumProfit/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);

  await assert.rejects(access(new URL("../app/_sites-preview/SkeletonPreview.tsx", templateRoot)));
  await assert.rejects(access(new URL("../app/_sites-preview/preview.css", templateRoot)));
});
