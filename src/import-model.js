import { localModelPath, modelCacheName } from './storage.js';

const SUFFIXES = [
  ['q4', '_q4'], ['q4f16', '_q4f16'], ['q8', '_quantized'],
  ['fp16', '_fp16'], ['fp32', ''], ['int8', '_int8'], ['uint8', '_uint8'], ['bnb4', '_bnb4'],
];

export async function importModel(files) {
  const entries = Array.from(files, file => [file.webkitRelativePath.split('/').slice(1).join('/'), file]);
  const paths = new Map(entries);
  if (!['config.json', 'tokenizer.json', 'tokenizer_config.json'].every(path => paths.has(path))) {
    throw new Error('Seleziona la cartella che contiene config.json, tokenizer.json, tokenizer_config.json e la sottocartella onnx/.');
  }
  const config = JSON.parse(await paths.get('config.json').text());
  const kind = /^(smolvlm|idefics3)$/.test(config.model_type) ? 'vision' : 'text';
  if (kind === 'vision' && !paths.has('preprocessor_config.json')) {
    throw new Error('Per questo modello serve anche preprocessor_config.json.');
  }
  const sessions = kind === 'vision' ? ['embed_tokens', 'vision_encoder', 'decoder_model_merged'] : ['model'];
  const dtype = {};
  for (const session of sessions) {
    const selected = SUFFIXES.find(([, suffix]) => paths.has(`onnx/${session}${suffix}.onnx`));
    if (!selected) throw new Error(`Sessione ONNX mancante: ${session}.`);
    dtype[session] = selected[0];
  }

  const model = {
    id: `local/${crypto.randomUUID()}`,
    name: files[0].webkitRelativePath.split('/')[0],
    kind,
    dtype: kind === 'vision' ? dtype : dtype.model,
    description: 'Modello Transformers.js importato da una cartella ONNX locale.',
    source: 'local',
  };
  const cache = await caches.open(modelCacheName(model.id));
  try {
    for (const [path, file] of entries) {
      if (!/^(?:[^/]+\.json|onnx\/[\w.-]+)$/.test(path)) continue;
      await cache.put(`${localModelPath}${model.id}/${path}`, new Response(file, {
        headers: { 'Content-Length': String(file.size) },
      }));
    }
    return model;
  } catch (error) {
    await caches.delete(modelCacheName(model.id));
    throw error;
  }
}
