import assert from "node:assert/strict";
import test from "node:test";
import { fetchEvents } from "./fetch-events-data.mjs";
const events = (page, n = 100) => Array.from({ length: n }, (_, i) => ({ id: (page - 1) * 100 + i }));
function mocked(pages) {
  const calls = [];
  return { calls, fetch: async (url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    calls.push(page);
    const data = pages[page];
    if (!data || data.status) return { ok: false, status: data?.status ?? 404 };
    return { ok: true, json: async () => data };
  }};
}
test("full last page stops without requesting nonexistent page 5", async () => {
  const api = mocked(Object.fromEntries([1, 2, 3, 4].map(page => [page, {
    current_page: page, total_pages: 4, next: page === 4 ? null : page + 1, results: events(page)
  }])));
  assert.equal((await fetchEvents(api.fetch)).results.length, 400);
  assert.deepEqual(api.calls, [1,2,3,4]);
});
test("explicit next overrides shorter intermediate page", async () => {
  const api = mocked({1:{next:2,results:events(1,10)},2:{next:null,results:events(2,8)}});
  assert.equal((await fetchEvents(api.fetch)).results.length, 18);
});
test("total_pages fallback stops at full final page", async () => {
  const api = mocked({1:{total_pages:1,results:events(1)}});
  assert.equal((await fetchEvents(api.fetch)).results.length, 100);
  assert.deepEqual(api.calls,[1]);
});
test("strictly rejects advertised page that fails", async () => {
  const api=mocked({1:{next:2,results:events(1)},2:{status:404}});
  await assert.rejects(fetchEvents(api.fetch), /page 2 returned 404/);
});
test("first page failure never passes as an empty calendar", async () => {
  const api=mocked({1:{status:503}});
  await assert.rejects(fetchEvents(api.fetch), /page 1 returned 503/);
});
test("bad pagination or malformed data fails", async () => {
  await assert.rejects(fetchEvents(mocked({1:{next:1,results:events(1)}}).fetch),/invalid next/);
  await assert.rejects(fetchEvents(mocked({1:{next:null}}).fetch),/missing results/);
});
test("legitimate empty calendar and duplicate IDs", async () => {
  assert.deepEqual(await fetchEvents(mocked({1:{next:null,results:[]}}).fetch),{results:[],duplicates:0});
  assert.deepEqual(await fetchEvents(mocked({1:{next:2,results:[{id:1}]},2:{next:null,results:[{id:1},{id:2}]}}).fetch),{results:[{id:1},{id:2}],duplicates:1});
});
test("five-page maximum is unchanged", async () => {
  const api=mocked(Object.fromEntries([1,2,3,4,5].map(page=>[page,{next:page+1,results:events(page)}])));
  assert.equal((await fetchEvents(api.fetch)).results.length,500);
  assert.deepEqual(api.calls,[1,2,3,4,5]);
});
