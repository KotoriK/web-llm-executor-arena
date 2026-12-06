# Web LLM Executor Arena

Measure text generation in the browser on your own machine. The first verified measurement path is **Wllama 4.0.0 / WebAssembly in Chromium**. WebLLM, Transformers.js, and MediaPipe are still experimental adapters and do not publish results.

## Run it

Use Node.js 24 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm --dir automation exec playwright install chromium
pnpm test                     # Two browser smoke checks; no model download or measurements
pnpm benchmark                # Wllama measurement; first run downloads ~676 MB
pnpm process:results          # Validate, aggregate and export measured data
pnpm build                    # Type-check and build the static website
pnpm --dir website preview   # Inspect the local website
```

On Linux, use Playwright's `install --with-deps chromium` if browser system libraries are missing. Set `ARENA_CHROMIUM_EXECUTABLE` to use an installed Chromium binary instead.

The benchmark uses the [pinned Qwen2.5-0.5B-Instruct Q8_0 GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/6dd44a1fb35d11b5d1b28902876ce3cc9e882d0e/qwen2.5-0.5b-instruct-q8_0.gguf). The runner verifies its SHA-256 and passes a local file to the browser. Subsequent runs reuse `results/models/`; set `ARENA_WLLAMA_MODEL_PATH` to a previously downloaded copy of that exact file if automatic download is unavailable. Model bytes and generated results are ignored by Git; the benchmark doesn't upload either.

For a fast real-runtime check without downloading Qwen, set `ARENA_WLLAMA_FIXTURE` to the absolute path of a small generative GGUF you already have and run `pnpm benchmark`. This runs the same browser adapter but never writes a benchmark result under the canonical Qwen name.

## Interpreting results

- **Model initialization** measures the runtime loading the weights from a browser Blob. Artifact transfer is excluded.
- **Time to first visible output** starts at the generation request and ends at the first nonempty streamed text; it need not coincide with an individual token.
- **Native decode rate** is reported by the Wllama decoder. The harness never counts stream chunks or words as tokens. The configured token cap is not used as the actual generated count.
- `results/raw/` stores successful measurements. `results/processed/` stores cohort statistics and CSV/Markdown exports. Old scaffold metrics and mocks are not aggregated. Cohorts keep model, browser, runtime, host configuration, and scenario separate; they are not an overall ranking.
- The site shows an explicit empty state until data is available. It never substitutes example numbers.

Run `pnpm test:results` for result-loading, empty-state, grouping, and export checks. `pnpm --dir automation typecheck` checks the measurement harness.

The experimental adapters can be exercised individually with `pnpm test:webllm`, `pnpm test:transformers`, and `pnpm test:mediapipe`. They require their own compatible browser/WebGPU and artifacts. Their timings have not been standardized with Wllama, so they are not used in the measured dataset.
