import {
  AutoModelForCausalLM, AutoModelForImageTextToText, AutoProcessor, AutoTokenizer,
  Gemma4ForConditionalGeneration, Gemma4Processor, RawImage, TextStreamer, env,
} from '@huggingface/transformers';
import { catalogGemma4Profile, gemma4Devices } from './gemma4.js';
import { localModelPath, modelCacheName } from './storage.js';

env.localModelPath = localModelPath;
env.useCustomCache = true;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL('/runtime/ort-wasm-simd-threaded.asyncify.mjs', self.location.origin).href,
  wasm: new URL('/runtime/ort-wasm-simd-threaded.asyncify.wasm', self.location.origin).href,
};
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
  ? Math.max(1, Math.min(4, self.navigator.hardwareConcurrency ?? 1))
  : 1;

let loaded;
let busy = false;

async function hasWebGPU() {
  try {
    return Boolean(await self.navigator.gpu?.requestAdapter());
  } catch {
    // Chromium may expose WebGPU while the current driver blocks access.
    return false;
  }
}

async function getEngine(spec, device, download, emit) {
  const key = `${spec.id}:${device}`;
  if (loaded?.key === key && !download) return loaded;
  if (loaded) {
    await loaded.model.dispose();
    loaded = undefined;
  }

  env.allowLocalModels = !download;
  env.allowRemoteModels = download;
  const cache = await caches.open(modelCacheName(spec.id));
  const gemma4 = spec.architecture === 'gemma4';
  const profile = gemma4 && spec.source !== 'local' ? await catalogGemma4Profile(spec, cache, download) : spec;
  const devices = gemma4 ? gemma4Devices(device, profile.dtype) : device;
  if (devices.embed_tokens === 'webgpu' && !(await hasWebGPU())) {
    throw new Error('Il profilo NPU di Gemma 4 richiede WebGPU per gli embedding quantizzati. Verifica WebGPU o importa la sola variante FP32 degli embedding (embed_tokens.onnx).');
  }
  let writeError;
  env.customCache = {
    match: key => cache.match(key),
    async put(key, response) {
      try {
        await cache.put(key, response);
      } catch (error) {
        writeError = error;
        throw error;
      }
    },
  };
  const options = {
    dtype: profile.dtype,
    device: devices,
    revision: profile.revision,
    use_external_data_format: profile.externalData,
    local_files_only: !download,
    progress_callback: ({ status, file, progress }) => {
      if (status === 'progress' || status === 'initiate') emit('progress', { file, progress });
    },
  };
  const vision = spec.kind === 'vision';
  const Processor = gemma4 ? Gemma4Processor : vision ? AutoProcessor : AutoTokenizer;
  const Model = gemma4 ? Gemma4ForConditionalGeneration : vision ? AutoModelForImageTextToText : AutoModelForCausalLM;
  const tokenizerOrProcessor = await Processor.from_pretrained(spec.id, options);
  const model = await Model.from_pretrained(spec.id, options);
  if (writeError) {
    await model.dispose();
    throw new Error('Impossibile salvare tutti i file del modello. Controlla lo spazio disponibile nel browser.');
  }
  loaded = { key, model, tokenizerOrProcessor };
  return loaded;
}

async function generate(engine, spec, settings, context, emit) {
  const { model, tokenizerOrProcessor } = engine;
  const { transcript, images } = context;
  const instruction = settings.instruction.trim();
  let inputs;
  let tokenizer = tokenizerOrProcessor;

  if (spec.kind === 'vision') {
    tokenizer = tokenizerOrProcessor.tokenizer;
    const chat = transcript.map(({ role, content }) => ({
      role,
      content: [{ type: 'text', text: content }],
    }));
    const last = chat.at(-1);
    last.content[0].text = [instruction, last.content[0].text].filter(Boolean).join('\n\n');
    last.content.unshift(...images.map(() => ({ type: 'image' })));
    const prompt = tokenizerOrProcessor.apply_chat_template(chat, { add_generation_prompt: true, tokenize: false });
    const rawImages = images.length ? await Promise.all(images.map(blob => RawImage.fromBlob(blob))) : null;
    if (spec.architecture === 'gemma4') {
      inputs = await tokenizerOrProcessor(prompt, rawImages, null, { add_special_tokens: false });
    } else {
      inputs = rawImages
        ? await tokenizerOrProcessor(prompt, rawImages)
        : tokenizer(prompt, { add_special_tokens: false });
    }
  } else {
    if (images.length) throw new Error('Seleziona un modello con supporto immagini.');
    const chat = instruction ? [{ role: 'system', content: instruction }, ...transcript] : transcript;
    inputs = tokenizer.apply_chat_template(chat, {
      add_generation_prompt: true,
      tokenize: true,
      return_dict: true,
    });
  }

  let streamed = '';
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    callback_function: token => {
      streamed += token;
      if (token) emit('token', { token });
    },
  });
  const result = await model.generate({
    ...inputs,
    max_new_tokens: settings.maxTokens,
    do_sample: settings.temperature > 0,
    ...(settings.temperature > 0 && { temperature: settings.temperature, top_p: settings.topP }),
    streamer,
  });
  const text = streamed.trim() || tokenizer.decode(result.tolist()[0].slice(inputs.input_ids.dims.at(-1)), { skip_special_tokens: true }).trim();
  if (!text) throw new Error('Il modello ha restituito una risposta vuota.');
  return text;
}

self.addEventListener('message', async ({ data }) => {
  const { id, action, spec, settings, context, download } = data;
  const emit = (type, payload = {}) => self.postMessage({ id, type, ...payload });
  if (busy) {
    emit('error', { message: 'Il motore sta già elaborando una richiesta.' });
    return;
  }
  busy = true;
  try {
    if (!['prepare', 'generate'].includes(action)) throw new Error('Operazione sconosciuta.');
    let device = settings.device;
    if (device === 'auto' || device === 'webgpu') {
      const available = await hasWebGPU();
      if (!available && device === 'webgpu') throw new Error('WebGPU non è disponibile. Seleziona Auto o CPU.');
      device = available ? 'webgpu' : 'wasm';
    }
    if (device === 'webnn-npu' && !self.navigator.ml) {
      throw new Error('WebNN non è disponibile in questo browser. Verifica le impostazioni di Chrome o scegli un altro dispositivo.');
    }
    emit('device', { device });
    const engine = await getEngine(spec, device, download, emit);
    const text = action === 'generate' ? await generate(engine, spec, settings, context, emit) : undefined;
    emit('done', { text, device });
  } catch (error) {
    emit('error', { message: error.message || String(error) });
  } finally {
    busy = false;
  }
});
