import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Refresh at the existing scheduled Pages builds on Sundays, not at every
// local or pull-request build. The checked-in data works if refresh fails.
const scheduledSunday = process.env.GITHUB_EVENT_NAME === 'schedule' && new Date().getUTCDay() === 0;
if (scheduledSunday || process.env.REFRESH_STOCKHOLM_DRINKS === '1') {
  const temp = mkdtempSync(join(tmpdir(), 'nasta-stockholm-'));
  const venv = join(temp, 'venv');
  const extract = join(temp, 'Stockholm.osm.pbf');
  const python = join(venv, 'bin', 'python');
  const run = (binary, args) => execFileSync(binary, args, { stdio: 'inherit', timeout: 120_000 });
  try {
    run('curl', ['-fsSL', '--max-time', '100', 'https://download.bbbike.org/osm/bbbike/Stockholm/Stockholm.osm.pbf', '-o', extract]);
    run('python3', ['-m', 'venv', venv]);
    run(python, ['-m', 'pip', '--disable-pip-version-check', '--timeout', '15', '--retries', '1', 'install', 'osmium==4.4.0']);
    run(python, ['scripts/generate-stockholm-drinks.py', extract]);
  } catch (error) {
    console.warn('Stockholm drinks index refresh failed; using the last bundled index.', error.message);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
