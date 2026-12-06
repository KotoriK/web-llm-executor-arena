import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('./aggregate-results.js', import.meta.url));
const exporter = fileURLToPath(new URL('./export-results.js', import.meta.url));
const temp = async t => {
  const root = await mkdtemp(join(tmpdir(), 'arena-results-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { input: join(root, 'raw'), output: join(root, 'processed') };
};
const run = ({ input, output }) => exec(process.execPath, [script, '--input', input, '--output', output]);
const read = async (output, name) => JSON.parse(await readFile(join(output, name + '.json'), 'utf8'));
function row(id, browser, loadTime) {
  return {
    meta: { version: '1.1.0', testId: 'fbbef5a0-99ed-44fe-bc43-6bb5dce1aa0' + id, timestamp: '2026-12-06T06:00:00Z' },
    runtime: { name: 'wllama', version: '4.0.0', backend: 'wasm-simd', configuration: { threads: 2 } },
    model: { name: 'Qwen 0.5B', quantization: 'q8_0', size: 120 },
    environment: {
      browser: { name: 'Chromium', version: browser },
      platform: { os: 'Linux', arch: 'x64' },
      hardware: { cores: 4 },
      capabilities: { wasmSIMD: true, webGPU: false, webNN: false },
    },
    performance: { loadTime, ttft: 12, tokensPerSecond: 29 },
  };
}

test('missing input replaces old output with explicit empty results', async (t) => {
  const paths = await temp(t);
  await mkdir(paths.output);
  await writeFile(join(paths.output, 'aggregated.json'), '[{"stale":true}]');
  await run(paths);
  assert.deepEqual(await read(paths.output, 'aggregated'), []);
  assert.equal((await read(paths.output, 'summary')).dateRange, null);
  await exec(process.execPath, [exporter, '--input', paths.output, '--output', paths.output, '--format', 'all']);
  assert.match(await readFile(join(paths.output, 'RESULTS.md'), 'utf8'), /Total Results\*\*: 0/);
});

test('isolates browser cohorts, excludes mock/legacy and duplicate results, interpolates median', async (t) => {
  const paths = await temp(t);
  const folder = join(paths.input, '2026-12');
  await mkdir(folder, { recursive: true });
  const entries = [row('1', '158', 100), row('2', '158', 300), row('3', '159', 500), row('3', '159', 500),
    { ...row('4', '158', 1), meta: { version: '1.0.0' } }, { runtime: { name: 'demo' } }];
  await Promise.all(entries.map((entry, index) => writeFile(join(folder, index + '.json'), JSON.stringify(entry))));
  await run(paths);
  const values = await read(paths.output, 'aggregated');
  assert.equal(values.length, 2);
  assert.equal(values.find(x => x.browser === 'Chromium 158').performance.loadTime.p50, 200);
  const summary = await read(paths.output, 'summary');
  assert.equal(summary.totalResults, 3);
  assert.equal(summary.runtimesTested, 1);
  await exec(process.execPath, [exporter, '--input', paths.output, '--output', paths.output, '--format', 'all']);
  assert.match(await readFile(join(paths.output, 'RESULTS.md'), 'utf8'), /Chromium 158/);
});

test('malformed current data fails rather than publishing a fabricated result', async (t) => {
  const paths = await temp(t);
  await mkdir(paths.input);
  const bad = row('1', '158', -1);
  await writeFile(join(paths.input, 'bad.json'), JSON.stringify(bad));
  await assert.rejects(run(paths), /bad\.json/);
});
