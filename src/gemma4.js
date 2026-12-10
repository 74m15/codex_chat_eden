// Use a 4-bit language decoder and prefer the same profile for the supporting
// graphs. Avoid float16-only graphs so the files can be reused by CPU fallback.
const SESSION_DTYPES = [
  ['q4', '_q4'],
  ['q8', '_quantized'],
  ['int8', '_int8'],
  ['uint8', '_uint8'],
  ['fp32', ''],
];

export function gemma4SessionOptions(device, dtype, gpuAvailable) {
  if (device !== 'webnn-npu') return { device };

  // GatherBlockQuantized can occur in any graph, including the decoder. Give
  // each session access to WebGPU after WebNN partitions the supported nodes.
  if (gpuAvailable) {
    return {
      device,
      session_options: {
        executionProviders: [{ name: 'webnn', deviceType: 'npu' }, 'webgpu'],
      },
    };
  }
  if (dtype.embed_tokens !== 'fp32') {
    throw new Error('Il profilo NPU di Gemma 4 richiede WebGPU per gli embedding quantizzati. Verifica WebGPU o importa la sola variante FP32 degli embedding (embed_tokens.onnx).');
  }
  return {
    device: {
      embed_tokens: 'wasm',
      decoder_model_merged: device,
      vision_encoder: device,
      audio_encoder: 'wasm',
    },
  };
}

export function gemma4Profile(files) {
  const paths = new Set(files);
  const dtype = {};
  const externalData = {};
  for (const session of ['decoder_model_merged', 'embed_tokens', 'vision_encoder', 'audio_encoder']) {
    const variants = session === 'decoder_model_merged' ? SESSION_DTYPES.slice(0, 1) : SESSION_DTYPES;
    const selected = variants.find(([, suffix]) => paths.has(`onnx/${session}${suffix}.onnx`));
    if (!selected) {
      throw new Error(`Sessione Gemma 4 mancante o incompatibile: ${session}${session === 'decoder_model_merged' ? '_q4' : ''}.onnx.`);
    }

    const [format, suffix] = selected;
    dtype[session] = format;
    const prefix = `onnx/${session}${suffix}.onnx_data`;
    const chunks = [...paths].filter(path => path === prefix || path.startsWith(`${prefix}_`));
    for (let index = 0; index < chunks.length; index++) {
      const path = index === 0 ? prefix : `${prefix}_${index}`;
      if (!paths.has(path)) throw new Error(`Dati ONNX mancanti: ${path}.`);
    }
    externalData[session] = chunks.length;
  }
  return { dtype, externalData };
}

export async function catalogGemma4Profile(spec, cache, download) {
  const key = `/_eden_models/${spec.id}/eden-profile.json`;
  const cached = await cache.match(key);
  if (cached) return cached.json();
  if (!download) throw new Error('Profilo Gemma 4 assente. Scarica o importa di nuovo il modello.');

  const response = await fetch(`https://huggingface.co/api/models/${spec.id}`, { credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`Catalogo di Gemma 4 non disponibile (HTTP ${response.status}). Controlla l’accesso a Hugging Face o importa una cartella ONNX locale.`);
  }
  const { siblings, sha } = await response.json();
  if (!Array.isArray(siblings)) throw new Error('Hugging Face non ha restituito l’elenco dei file Gemma 4.');
  const profile = { ...gemma4Profile(siblings.map(file => file.rfilename)), revision: sha };
  await cache.put(key, Response.json(profile));
  return profile;
}
