/** Regenerate the lightweight mode index from Trafiklab's public SL Transport API. */
import { writeFile } from 'node:fs/promises';

const base = 'https://transport.integration.sl.se/v1';
const modeByAreaType = new Map([
  ['METROSTN', 'metro'], ['RAILWSTN', 'train'], ['TRAMSTN', 'tram'],
  ['FERRYBER', 'boat'], ['SHIPBER', 'boat'], ['BUSTERM', 'bus'],
]);
async function load(path) {
  const response = await fetch(`${base}/${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const result = await response.json();
  if (!Array.isArray(result) || !result.length) throw new Error(`Empty SL ${path}`);
  return result;
}
const [sites, stopPoints] = await Promise.all([load('sites?expand=true'), load('stop-points')]);
const areas = new Map(stopPoints.flatMap(({ stop_area: area }) => area && modeByAreaType.has(area.type)
  ? [[area.id, modeByAreaType.get(area.type)]]
  : []));
const byMode = Object.fromEntries([...new Set(modeByAreaType.values())].map((mode) => [mode, []]));
for (const site of sites) {
  if (!Number.isInteger(site.id) || !Array.isArray(site.stop_areas)) continue;
  const modes = new Set(site.stop_areas.map((id) => areas.get(id)).filter(Boolean));
  for (const mode of modes) byMode[mode].push(site.id);
}
for (const ids of Object.values(byMode)) ids.sort((a, b) => a - b);
if (byMode.metro.length < 50 || byMode.train.length < 30 || byMode.bus.length < 1_000) {
  throw new Error('SL stop-mode index is unexpectedly incomplete; leaving existing data intact.');
}
const ranges = Object.fromEntries(Object.entries(byMode).map(([mode, ids]) => {
  const ranges = [];
  for (const id of new Set(ids)) {
    const last = ranges.at(-1);
    if (last && id === last[1] + 1) last[1] = id;
    else ranges.push([id, id]);
  }
  return [mode, ranges.map(([first, last]) => first === last ? first : first + '-' + last).join(',')];
}));
await writeFile(new URL('../src/data/sl-stop-modes.json', import.meta.url), JSON.stringify(ranges) + '\n');
