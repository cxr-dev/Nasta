import { access, writeFile, rename } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = join(root, "public", "events-data.json");
const VISIT_STOCKHOLM_EVENTS_URL =
  "https://api.visitstockholm.com/api/public-v1/events/";
const FETCH_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const failOnFetchError = process.env.FAIL_ON_EVENTS_FETCH_ERROR === "true";

export async function fetchEvents(fetchPage = fetch) {
  const allResults = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${VISIT_STOCKHOLM_EVENTS_URL}?${new URLSearchParams({ size: String(PAGE_SIZE), page: String(page) })}`;
    const res = await fetchPage(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`fetch-events-data: page ${page} returned ${res.status}`);

    const data = await res.json();
    if (!Array.isArray(data.results)) throw new Error(`fetch-events-data: missing results on page ${page}`);
    if (data.current_page !== undefined && data.current_page !== page) {
      throw new Error(`fetch-events-data: unexpected current_page on page ${page}`);
    }
    allResults.push(...data.results);

    // The API explicitly reports next:null on its last page, even if full.
    // Never request a page beyond the advertised end.
    if (Object.hasOwn(data, "next")) {
      if (data.next === null) break;
      if (data.next !== page + 1 || data.results.length === 0) {
        throw new Error(`fetch-events-data: invalid next page on page ${page}`);
      }
    } else if (Number.isInteger(data.total_pages)) {
      if (page >= data.total_pages) break;
      if (data.results.length === 0) throw new Error(`fetch-events-data: empty intermediate page ${page}`);
    } else if (data.results.length < PAGE_SIZE) {
      break;
    }
  }

  const seen = new Set();
  const results = allResults.filter((e) => {
    const key = e.id ?? e.url ?? JSON.stringify(e);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { results, duplicates: allResults.length - results.length };
}

async function main() {
  let snapshot;
  // A calendar change during pagination can invalidate a formerly valid page.
  // Restart once; a persistent failure still blocks the strict production build.
  try {
    snapshot = await fetchEvents();
  } catch (err) {
    console.warn("fetch-events-data: retrying the full snapshot —", err.message);
    snapshot = await fetchEvents();
  }
  const temporary = outputPath + ".tmp";
  await writeFile(temporary, JSON.stringify({ results: snapshot.results }));
  await rename(temporary, outputPath);
  console.log(`fetch-events-data: ${snapshot.results.length} events (${snapshot.duplicates} duplicates removed) written to public/events-data.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async (err) => {
    if (failOnFetchError) {
      console.error("fetch-events-data: failed, stopping build —", err.message);
      process.exitCode = 1;
      return;
    }
    console.warn("fetch-events-data: failed, retaining previous data if present —", err.message);
    try { await access(outputPath); }
    catch { await writeFile(outputPath, JSON.stringify({ results: [] })); }
  });
}
