#!/usr/bin/env node

import { readdir, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: { input: { type: 'string' }, output: { type: 'string' } } });
const input = resolve(values.input ?? join(workspace, 'results/raw'));
const output = resolve(values.output ?? join(workspace, 'results/processed'));

async function* jsonFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT' && dir === input) return;
    throw error;
  }
  for (const entry of entries) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* jsonFiles(file);
    else if (entry.isFile() && entry.name.endsWith('.json')) yield file;
  }
}

function stats(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const quantile = (q) => {
    const index = q * (sorted.length - 1);
    const lo = Math.floor(index);
    return sorted[lo] + (sorted[Math.ceil(index)] - sorted[lo]) * (index - lo);
  };
  return {
    count: sorted.length, mean, median: quantile(.5), min: sorted[0], max: sorted.at(-1),
    stdDev: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length),
    p50: quantile(.5), p90: quantile(.9), p95: quantile(.95), p99: quantile(.99),
  };
}

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(JSON.parse(await readFile(join(workspace, 'results/schema.json'), 'utf8')));
const groups = new Map();
const measured = [];
const ids = new Set();
let excluded = 0;

for await (const file of jsonFiles(input)) {
  const row = JSON.parse(await readFile(file, 'utf8'));
  // Old runs included mock token counts, incompatible timings, and fabricated
  // smoke data. Never merge them into measured results.
  if (row?.meta?.version === '1.0.0' || row?.runtime?.name === 'demo') {
    excluded++;
    continue;
  }
  if (!validate(row)) throw new Error(`${file}: ${ajv.errorsText(validate.errors)}`);
  if (row.meta.version !== '1.1.0') throw new Error(`${file}: unsupported metrics version`);
  if (row.errors?.length || ids.has(row.meta.testId)) { excluded++; continue; }
  ids.add(row.meta.testId);
  const { runtime, model, testScenario, environment, meta, performance } = row;
  const context = {
    runtime: runtime.name, version: runtime.version, backend: runtime.backend,
    model: model.name, quantization: model.quantization, modelBytes: model.size,
    browser: `${environment.browser.name} ${environment.browser.version}`,
    platform: [environment.platform.os, environment.platform.version, environment.platform.arch].filter(Boolean).join(' '),
    hardware: environment.hardware, gpu: environment.gpu,
    scenario: testScenario,
    configuration: runtime.configuration,
  };
  const key = JSON.stringify(context);
  const group = groups.get(key) ?? { context, rows: [] };
  groups.set(key, group);
  group.rows.push({ timestamp: meta.timestamp, performance });
  measured.push(row);
}

const aggregated = [...groups.values()].map(({ context, rows }) => {
  rows.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return {
    ...context, testCount: rows.length,
    performance: {
      loadTime: stats(rows.map(r => r.performance.loadTime)),
      ttft: stats(rows.map(r => r.performance.ttft)),
      tokensPerSecond: stats(rows.map(r => r.performance.tokensPerSecond)),
      peakMemory: null,
    },
    firstTest: rows[0].timestamp, lastTest: rows.at(-1).timestamp,
  };
});
const comparison = aggregated.map(({ performance, ...context }) => ({
  ...context, avgLoadTime: performance.loadTime.mean, avgTTFT: performance.ttft.mean,
  avgTokensPerSecond: performance.tokensPerSecond.mean,
}));
const timestamps = measured.map(row => row.meta.timestamp).sort((a, b) => Date.parse(a) - Date.parse(b));
const summary = {
  generatedAt: new Date().toISOString(), totalResults: measured.length,
  runtimesTested: new Set(measured.map(row => row.runtime.name)).size,
  dateRange: timestamps.length ? { first: timestamps[0], last: timestamps.at(-1) } : null,
};
await mkdir(output, { recursive: true });
for (const [file, data] of Object.entries({ aggregated, comparison, summary })) {
  await writeFile(join(output, file + '.json'), JSON.stringify(data, null, 2) + '\n');
}
console.log(`Aggregated ${measured.length} measurements into ${aggregated.length} cohorts (${excluded} excluded).`);
