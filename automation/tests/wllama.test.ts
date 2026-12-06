import { test, expect } from '@playwright/test';
import { collectBrowserInfo } from '../fixtures/browser-info.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateUUID, saveTestResult } from '../fixtures/result-saver.js';
const model = JSON.parse(readFileSync(new URL("../config/wllama-model.json", import.meta.url), "utf8")) as { name: string; url: string; filename: string };

test('measures wllama WASM text generation', async ({ page, browserName }) => {
  const fixture = !!process.env.ARENA_WLLAMA_FIXTURE;
  const file = process.env.ARENA_WLLAMA_FIXTURE ?? process.env.ARENA_WLLAMA_MODEL_PATH
    ?? fileURLToPath(new URL('../../results/models/' + model.filename, import.meta.url));
  const scenario = {
    name: 'Raw text completion',
    prompt: 'Once upon a time, there was a little cat named Lily.',
    maxTokens: fixture ? 12 : 64,
    temperature: 0,
  };
  await page.goto('/wllama/');
  await expect(page.locator('#status')).toHaveClass(/\bready\b/, { timeout: 30_000 });
  const environment = await collectBrowserInfo(page, browserName);
  try {
    await page.locator('#arena-model').setInputFiles(file);
    await page.evaluate(async () => {
      const input = document.querySelector<HTMLInputElement>('#arena-model');
      const modelFile = input?.files?.[0];
      if (!modelFile) throw new Error('No local model file selected');
      await window.testAPI.loadModel(modelFile);
    });
    const output = await page.evaluate(({ prompt, ...options }) => window.testAPI.generate(prompt, options), scenario);
    const { loadTime, ttft, tokensPerSecond, tokenCount, duration, modelBytes } =
      await page.evaluate(() => window.testAPI.getMetrics());
    expect(output.length).toBeGreaterThan(0);
    for (const metric of [loadTime, ttft, tokensPerSecond, duration, modelBytes]) {
      expect(Number.isFinite(metric)).toBe(true);
      expect(metric).toBeGreaterThan(0);
    }
    expect(tokenCount).toBeGreaterThan(1);
    expect(tokenCount).toBeLessThanOrEqual(scenario.maxTokens);
    const runtime = await page.evaluate(() => window.testAPI.getRuntimeInfo());
    console.log(JSON.stringify({ fixture, runtime, modelBytes, loadTime, ttft, tokensPerSecond, tokenCount }));
    if (!fixture) {
      await saveTestResult({
        meta: { testId: generateUUID(), timestamp: new Date().toISOString(), version: '1.1.0' },
        environment,
        runtime,
        model: { name: model.name, quantization: 'q8_0', size: modelBytes!, url: model.url, parameters: '0.5B' },
        performance: { loadTime, ttft, tokensPerSecond },
        testScenario: scenario,
        outputs: [{ prompt: scenario.prompt, response: output, tokenCount: tokenCount!, duration }],
      });
    }
  } finally {
    await page.evaluate(() => window.testAPI.cleanup()).catch((error: unknown) => {
      console.warn('Could not clean up browser model:', error);
    });
  }
});
