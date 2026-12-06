import { Wllama } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { checkWasmSIMD, createLogger, createStatusUpdater } from '../shared/utils.js';

const log = createLogger('log');
const setStatus = createStatusUpdater('status');
const threads = crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 1, 2) : 1;

class WllamaTestAPI {
  instance = null;
  metrics = null;
  modelBytes = 0;
  runtimeInfo = { name: 'wllama', version: '4.0.0', backend: 'wasm', configuration: { threads, nCtx: 1024 } };

  async initialize() {
    if (this.instance) await this.cleanup();
    this.instance = new Wllama({ default: wasmUrl }, { suppressNativeLog: true });
    this.runtimeInfo.backend = await checkWasmSIMD() ? 'wasm-simd' : 'wasm';
    return true;
  }

  async loadModel(model) {
    // Playwright uses a file-backed Blob so the browser never downloads or
    // duplicates the checkpoint before the benchmark starts.
    if (!(model instanceof Blob) || model.size === 0) throw new Error('Expected a local GGUF file');
    this.modelBytes = model.size;
    this.metrics = null;
    setStatus('Initializing the model…', 'loading');
    const started = performance.now();
    await this.instance.loadModel([model], {
      n_gpu_layers: 0, n_threads: threads, n_ctx: 1024,
    });
    this.loadTime = performance.now() - started;
    setStatus('Model loaded', 'ready');
    return true;
  }

  async generate(prompt, { maxTokens = 50, temperature = 0.7 } = {}) {
    if (!this.instance?.isModelLoaded()) throw new Error('Model not loaded');
    this.metrics = null;
    setStatus('Generating…', 'loading');
    let response = '';
    let timings;
    let firstOutput;
    const started = performance.now();
    const stream = await this.instance.createCompletion({
      prompt, stream: true, max_tokens: maxTokens, temperature, cache_prompt: false,
    });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.text;
      if (delta) {
        firstOutput ??= performance.now();
        response += delta;
      }
      if (chunk.timings) timings = chunk.timings;
    }
    const duration = performance.now() - started;
    if (firstOutput === undefined || !timings || timings.predicted_n < 2 || !(timings.predicted_per_second > 0)) {
      throw new Error('Response has no measurable native decode rate');
    }
    this.metrics = {
      loadTime: this.loadTime, ttft: firstOutput - started,
      tokensPerSecond: timings.predicted_per_second, tokenCount: timings.predicted_n, duration,
      modelBytes: this.modelBytes,
    };
    setStatus('Generation complete', 'ready');
    return response;
  }

  getMetrics() {
    if (!this.metrics) throw new Error('No completed measurement');
    return { ...this.metrics };
  }

  getRuntimeInfo() { return { ...this.runtimeInfo }; }

  async cleanup() {
    await this.instance?.exit();
    this.instance = null;
    this.metrics = null;
  }
}

try {
  const api = new WllamaTestAPI();
  await api.initialize();
  window.testAPI = api;
  document.getElementById('info').style.display = 'block';
  document.getElementById('runtime-name').textContent = api.runtimeInfo.name;
  document.getElementById('runtime-version').textContent = api.runtimeInfo.version;
  document.getElementById('runtime-backend').textContent = api.runtimeInfo.backend;
  document.getElementById('wasm-simd').textContent = api.runtimeInfo.backend === 'wasm-simd' ? 'Supported' : 'Not supported';
  setStatus('Ready for testing', 'ready');
} catch (error) {
  log(error.message, 'error');
  setStatus(error.message, 'error');
}
