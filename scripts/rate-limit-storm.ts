// Load test: fires a burst of concurrent requests well over Discogs' 60
// req/min authenticated limit to force real 429s, so we can observe (not
// just typecheck) the backoff in src/discogs/client.ts recovering.
// Run: npx tsx scripts/rate-limit-storm.ts
import { config } from "dotenv";
import { searchReleases } from "../src/discogs/client.js";

config();

const REQUEST_COUNT = 90;

async function main() {
  const start = Date.now();

  const results = await Promise.allSettled(
    Array.from({ length: REQUEST_COUNT }, (_, i) =>
      searchReleases({ query: `test query ${i}`, perPage: 1 }),
    ),
  );

  const elapsedMs = Date.now() - start;
  const succeeded = results.filter((r) => r.status === "fulfilled").length;
  const failed = results.filter((r) => r.status === "rejected");

  console.log(`\n--- storm summary ---`);
  console.log(`requests fired: ${REQUEST_COUNT}`);
  console.log(`elapsed: ${elapsedMs}ms`);
  console.log(`succeeded: ${succeeded}`);
  console.log(`failed: ${failed.length}`);
  for (const f of failed) {
    console.log(`  - ${(f as PromiseRejectedResult).reason}`);
  }
}

main();
