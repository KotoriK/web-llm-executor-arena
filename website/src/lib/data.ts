import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

type Stats = {
  mean: number; median: number; min: number; max: number; stdDev: number;
  p50: number; p90: number; p95: number; p99: number;
};

export type Cohort = {
  runtime: string;
  version: string;
  model: string;
  quantization: string;
  modelBytes: number;
  backend: string;
  browser: string;
  platform: string;
  hardware: { cores: number; memory?: number; cpuModel?: string };
  configuration?: { threads?: number };
  testCount: number;
  performance: Record<'loadTime' | 'ttft' | 'tokensPerSecond', Stats>;
};

export const describeCohort = (cohort: Cohort) =>
  `${cohort.runtime} ${cohort.version} · ${cohort.backend} · ${cohort.browser} · ${cohort.platform} · ${cohort.quantization}`;

export async function loadAggregatedResults(): Promise<Cohort[]> {
  const resultsDir = process.env.ARENA_RESULTS_DIR ?? resolve(process.cwd(), '../results/processed');
  try {
    const data = JSON.parse(await readFile(resolve(resultsDir, 'aggregated.json'), 'utf8'));
    if (!Array.isArray(data) || data.some(row => !row.performance?.loadTime || !row.performance?.ttft
      || !row.performance?.tokensPerSecond || !row.browser || !row.platform)) {
      throw new Error('Unsupported aggregate format. Run pnpm process:results again.');
    }
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
