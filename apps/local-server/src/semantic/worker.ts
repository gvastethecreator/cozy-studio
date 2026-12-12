// An isolated Bun child owns the native libraries. It receives only text or a catalog file
// checked by the parent, and returns a single normalized float32 vector over local IPC.
import { createRequire } from 'node:module';
import path from 'node:path';
import type * as Ort from 'onnxruntime-web';
import { authoringSharp as sharp } from '../sharpAuthoringAdapter';
import { verifyInstallation } from './assets';
import type { Input } from './engine';

type Tokenizer = {
  token_to_id(name: string): number;
  encode(value: string, options: { add_special_tokens: false }): { ids: number[] };
};

async function start(root: string) {
  await verifyInstallation(root).catch(() => process.exit(2));
  const modules = path.join(root, 'node_modules');
  const entry = path.join(modules, 'onnxruntime-node/dist/index.js');
  const runtimeRequire = createRequire(entry);
  if (
    path.relative(
      path.join(modules, 'onnxruntime-common/dist/cjs/index.js'),
      runtimeRequire.resolve('onnxruntime-common'),
    ) !== ''
  )
    throw Error();
  const { Tokenizer } = await import(
    path.join(modules, '@huggingface/tokenizers/dist/tokenizers.mjs')
  );
  const ort = runtimeRequire(entry) as typeof Ort;
  if (ort.env.versions.node !== '1.31.1') throw Error();
  ort.env.logLevel = 'error';
  sharp.cache(false);
  sharp.concurrency(1);
  let vision: Ort.InferenceSession | undefined;
  let text: Ort.InferenceSession | undefined;
  let tokenizer: Tokenizer | undefined;
  let pad: number;
  let eos: number;
  const session = (kind: 'vision' | 'text') =>
    ort.InferenceSession.create(path.join(root, 'onnx', kind + '_model_int8.onnx'), {
      executionProviders: ['cpu'],
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      executionMode: 'sequential',
    });

  async function encode(model: Ort.InferenceSession, key: string, input: Ort.Tensor) {
    try {
      const { pooler_output: output } = await model.run({ [key]: input }, ['pooler_output']);
      try {
        if (!(output.data instanceof Float32Array) || output.data.length !== 768) throw Error();
        const norm = Math.hypot(...output.data);
        if (!Number.isFinite(norm) || norm <= 0) throw Error();
        return Float32Array.from(output.data, (n) => n / norm);
      } finally {
        output.dispose();
      }
    } finally {
      input.dispose();
    }
  }

  async function search(value: string) {
    if (!tokenizer) {
      const config = await Bun.file(path.join(root, 'tokenizer_config.json')).json();
      tokenizer = new Tokenizer(
        await Bun.file(path.join(root, 'tokenizer.json')).json(),
        config,
      ) as Tokenizer;
      pad = tokenizer.token_to_id(config.pad_token);
      eos = tokenizer.token_to_id(config.eos_token);
      if (!Number.isInteger(pad) || !Number.isInteger(eos)) throw Error();
    }
    const ids = tokenizer
      .encode(value.toLowerCase(), { add_special_tokens: false })
      .ids.slice(0, 63);
    ids.push(eos);
    const tokens = new BigInt64Array(64).fill(BigInt(pad));
    tokens.set(ids.map(BigInt));
    text ??= await session('text');
    return encode(text, 'input_ids', new ort.Tensor('int64', tokens, [1, 64]));
  }

  async function image(file: string) {
    // SigLIP 2 base's pinned processor uses a 224x224 RGB image, mean and deviation 0.5.
    const size = 224;
    const pixels = await sharp(file, { limitInputPixels: 64 * 1024 * 1024 })
      .rotate()
      .resize(size, size, { fit: 'fill', kernel: 'linear' })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer()
      .catch(() => null);
    const n = size * size;
    if (!pixels || pixels.length !== n * 3) return null;
    const data = new Float32Array(3 * n);
    for (let c = 0; c < 3; c++)
      for (let i = 0; i < n; i++) data[c * n + i] = pixels[3 * i + c] / 127.5 - 1;
    vision ??= await session('vision');
    return encode(vision, 'pixel_values', new ort.Tensor('float32', data, [1, 3, size, size]));
  }

  process.on('message', async (message: unknown) => {
    const input = message as Input;
    try {
      const vector = 'file' in input ? await image(input.file) : await search(input.text);
      process.send?.({ vector });
    } catch {
      process.exit(1);
    }
  });
  process.send?.({ ready: true });
}

process.once('disconnect', () => process.exit(0));
void start(process.argv[2]).catch(() => process.exit(1));
