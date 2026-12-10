export const catalog = [
  {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct',
    name: 'Qwen 2.5 · 0.5B',
    kind: 'text',
    dtype: 'q4',
    description: 'Modello compatto per conversazioni, scrittura e documenti con testo. Funziona anche su CPU.',
  },
  {
    id: 'onnx-community/SmolVLM-256M-Instruct',
    name: 'SmolVLM · 256M',
    kind: 'vision',
    dtype: 'q4',
    description: 'Modello compatto per descrivere e confrontare immagini. Può rispondere anche a messaggi di testo.',
  },
];

export const presets = {
  assistant: {
    name: 'Assistente',
    instruction: 'Rispondi nella lingua dell’utente. Sii chiaro e segnala le incertezze.',
    temperature: 0.4,
  },
  summary: {
    name: 'Riassunto',
    instruction: 'Riassumi i punti essenziali, indica le pagine se disponibili e non inventare informazioni.',
    temperature: 0.2,
  },
  writing: {
    name: 'Scrittura',
    instruction: 'Aiuta a scrivere o rivedere il testo, rispettando lingua, tono e obiettivo dell’utente.',
    temperature: 0.7,
  },
};

export function defaultSettings() {
  return {
    modelId: catalog[0].id,
    device: 'auto',
    preset: 'assistant',
    instruction: presets.assistant.instruction,
    temperature: presets.assistant.temperature,
    topP: 0.9,
    maxTokens: 512,
  };
}
