import { cpus, release, totalmem } from 'node:os';
import type { Page } from '@playwright/test';

export interface BrowserInfo {
  platform: { os: string; version: string; arch: string };
  browser: { name: string; version: string; userAgent: string };
  hardware: { cores: number; memory?: number; cpuModel?: string; systemMemoryBytes?: number };
  capabilities: { wasmSIMD: boolean; webGPU: boolean; webNN: boolean };
  gpu?: { vendor?: string; renderer?: string; driver?: string };
}

/** Playwright here launches a browser on the same host as the runner. */
export async function collectBrowserInfo(page: Page, browserName: string): Promise<BrowserInfo> {
  const observed = await page.evaluate(async () => {
    const n = navigator as Navigator & {
      deviceMemory?: number;
      gpu?: { requestAdapter(): Promise<{ info?: {
        vendor?: string; architecture?: string; device?: string; description?: string;
      } } | null> };
      ml?: { createContext?: unknown };
    };
    const adapter = await n.gpu?.requestAdapter().catch(() => null);
    const wasmSIMD = WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3,
      2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ]));
    return {
      userAgent: n.userAgent,
      hardware: { cores: n.hardwareConcurrency, memory: n.deviceMemory },
      capabilities: { wasmSIMD, webGPU: !!adapter, webNN: typeof n.ml?.createContext === 'function' },
      gpu: adapter?.info ? {
        vendor: adapter.info.vendor,
        renderer: adapter.info.device || adapter.info.architecture,
        driver: adapter.info.description,
      } : undefined,
    };
  });
  const names: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux', android: 'Android' };
  const { userAgent, ...capabilities } = observed;
  return {
    platform: { os: names[process.platform] ?? process.platform, version: release(), arch: process.arch === 'ia32' ? 'x86' : process.arch },
    browser: {
      name: browserName === 'webkit' ? 'WebKit' : browserName === 'chromium' ? 'Chromium' : 'Firefox',
      version: page.context().browser()?.version() ?? 'unknown',
      userAgent,
    },
    capabilities: capabilities.capabilities,
    gpu: capabilities.gpu,
    hardware: { ...capabilities.hardware, cpuModel: cpus()[0]?.model, systemMemoryBytes: totalmem() },
  };
}
