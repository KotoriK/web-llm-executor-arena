import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const model = JSON.parse(await readFile(new URL('../automation/config/wllama-model.json', import.meta.url), 'utf8'));
const cache = fileURLToPath(new URL('../results/models/', import.meta.url));

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function prepare() {
  if (process.env.ARENA_WLLAMA_FIXTURE) return;
  const override = process.env.ARENA_WLLAMA_MODEL_PATH;
  const target = override ? resolve(override) : resolve(cache, model.filename);
  if (await stat(target).then(() => true, (error) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  })) {
    if (await digest(target) !== model.sha256) throw new Error(`SHA-256 mismatch: ${target}`);
    console.log(`Verified pinned Qwen weights: ${target}`);
    return;
  }
  if (override) throw new Error(`Model file not found: ${target}`);
  await mkdir(dirname(target), { recursive: true });
  const temp = target + '.' + randomUUID() + '.part';
  console.log(`Downloading pinned Qwen weights (~676 MB) to ${target}`);
  try {
    const response = await fetch(model.url, { signal: AbortSignal.timeout(15 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`Hugging Face download failed: HTTP ${response.status}`);
    await pipeline(response.body, createWriteStream(temp, { flags: 'wx' }));
    if (await digest(temp) !== model.sha256) throw new Error('Downloaded weights have the wrong SHA-256');
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

prepare().catch(error => {
  console.error(error.message);
  console.error(`If automatic download is unavailable, download ${model.url} and set ARENA_WLLAMA_MODEL_PATH to the local file.`);
  process.exitCode = 1;
});
