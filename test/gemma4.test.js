import assert from 'node:assert/strict';
import test from 'node:test';
import { EdenEngine } from '../src/engine.js';
import { gemma4Profile, gemma4SessionOptions } from '../src/gemma4.js';

const files = [
  'onnx/decoder_model_merged_q4.onnx',
  'onnx/decoder_model_merged_q4.onnx_data',
  'onnx/decoder_model_merged_q4.onnx_data_1',
  'onnx/embed_tokens_quantized.onnx',
  'onnx/vision_encoder.onnx',
  'onnx/audio_encoder.onnx',
];

test('Gemma 4 picks a Q4 decoder and shares its data shards across devices', () => {
  assert.deepEqual(gemma4Profile(files), {
    dtype: { decoder_model_merged: 'q4', embed_tokens: 'q8', vision_encoder: 'fp32', audio_encoder: 'fp32' },
    externalData: { decoder_model_merged: 2, embed_tokens: 0, vision_encoder: 0, audio_encoder: 0 },
  });
  assert.throws(() => gemma4Profile(files.slice(1)), /decoder_model_merged_q4/);
  assert.throws(() => gemma4Profile(files.filter(file => file !== files[1])), /Dati ONNX mancanti/);
});

test('Gemma 4 makes WebGPU available in every NPU session', () => {
  const { dtype } = gemma4Profile(files);
  assert.deepEqual(gemma4SessionOptions('webnn-npu', dtype, true), {
    device: 'webnn-npu',
    session_options: {
      executionProviders: [{ name: 'webnn', deviceType: 'npu' }, 'webgpu'],
    },
  });
  assert.throws(() => gemma4SessionOptions('webnn-npu', dtype, false), /richiede WebGPU/);
  assert.deepEqual(gemma4SessionOptions('webnn-npu', { ...dtype, embed_tokens: 'fp32' }, false), {
    device: {
      embed_tokens: 'wasm',
      decoder_model_merged: 'webnn-npu',
      vision_encoder: 'webnn-npu',
      audio_encoder: 'wasm',
    },
  });
  assert.deepEqual(gemma4SessionOptions('webgpu', dtype, true), { device: 'webgpu' });
  assert.deepEqual(gemma4SessionOptions('wasm', dtype, false), { device: 'wasm' });
});

function useMockWorkers(t, npuRetry = false) {
  const calls = [];
  const previous = globalThis.Worker;
  globalThis.Worker = class extends EventTarget {
    terminated = false;

    postMessage({ id, settings }) {
      calls.push({ worker: this, device: settings.device });
      queueMicrotask(() => {
        if (this.terminated) return;
        const emit = data => this.dispatchEvent(new MessageEvent('message', { data: { id, ...data } }));
        if (settings.device === 'webnn-npu') {
          emit({ type: 'device', device: 'webnn-npu' });
          emit({ type: 'error', message: "Provider type for GatherBlockQuantized node with name 'node_embedding_Quant' is not set." });
        } else if (settings.device === 'wasm' || (npuRetry && settings.device === 'webgpu')) {
          const text = settings.device === 'wasm' ? 'Risposta CPU' : 'Risposta GPU';
          emit({ type: 'device', device: settings.device });
          emit({ type: 'token', token: text });
          emit({ type: 'done', device: settings.device, text });
        } else {
          emit({ type: 'device', device: 'webgpu' });
          emit({ type: 'token', token: 'Token GPU parziale' });
          emit({ type: 'error', message: 'GPU device lost' });
        }
      });
    }

    terminate() {
      this.terminated = true;
    }
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.Worker;
    else globalThis.Worker = previous;
  });
  return calls;
}

test('Auto retries failed GPU generation once in a new CPU worker', async t => {
  const calls = useMockWorkers(t);
  const engine = new EdenEngine();
  const updates = [];
  const request = { spec: { id: 'gemma4' }, settings: { device: 'auto' } };

  const result = await engine.run('generate', request, update => updates.push(update));
  assert.equal(result.text, 'Risposta CPU');
  assert.deepEqual(updates.map(update => update.type), ['device', 'token', 'fallback', 'device', 'token']);
  assert.deepEqual(calls.map(call => call.device), ['auto', 'wasm']);
  assert.equal(calls[0].worker.terminated, true);
  assert.notEqual(calls[0].worker, calls[1].worker);

  await engine.run('generate', request);
  assert.equal(calls[2].device, 'wasm');
  assert.equal(calls[2].worker, calls[1].worker);
  assert.equal(request.settings.device, 'auto');
  engine.stop();
});

test('A request explicitly configured for WebGPU surfaces the GPU error', async t => {
  const calls = useMockWorkers(t);
  const engine = new EdenEngine();
  await assert.rejects(engine.run('prepare', {
    spec: { id: 'gemma4' }, settings: { device: 'webgpu' },
  }), /GPU device lost/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].worker.terminated, true);
});

test('A Gemma 4 NPU provider error can recover on WebGPU with the same model', async t => {
  const calls = useMockWorkers(t, true);
  const engine = new EdenEngine();
  const updates = [];
  const request = { spec: { id: 'gemma4', architecture: 'gemma4' }, settings: { device: 'webnn-npu' } };

  const result = await engine.run('generate', request, update => updates.push(update));
  assert.equal(result.text, 'Risposta GPU');
  assert.deepEqual(updates.find(update => update.type === 'fallback'), { type: 'fallback', device: 'webgpu' });
  assert.deepEqual(calls.map(call => call.device), ['webnn-npu', 'webgpu']);
  assert.equal(calls[0].worker.terminated, true);

  await engine.run('generate', request);
  assert.equal(calls[2].device, 'webgpu');
  assert.equal(calls[2].worker, calls[1].worker);
  assert.equal(request.settings.device, 'webnn-npu');
  engine.stop();
});
