import { presets } from './catalog.js';
import { escape, icon } from './view.js';

const help = text => `<details class="help"><summary title="Spiegazione" aria-label="Spiegazione">${icon('info')}</summary><p>${escape(text)}</p></details>`;
const option = (id, label, active) => `<option value="${escape(id)}"${id === active ? ' selected' : ''}>${escape(label)}</option>`;
const label = (id, text, hint) => `<div class="setting-label"><label for="${id}">${text}</label>${help(hint)}</div>`;

export function settingsView(settings, models, installed, task, note) {
  const active = models.find(model => model.id === settings.modelId);
  const ready = installed.has(active?.id);
  const busy = Boolean(task);
  const disabled = busy ? ' disabled' : '';
  const showNpu = settings.device === 'webnn-npu' || (active?.architecture === 'gemma4' && Boolean(navigator.ml));
  return `
    <div class="settings-section">
      <div class="section-title">${icon('cpu')}<h3>Motore AI</h3>${help('Transformers.js esegue modelli ONNX in un worker del browser. Il server Python distribuisce l’app e non riceve i messaggi.')}</div>
      <div class="setting-field">
        ${label('choose-model', 'Modello', active?.description ?? 'Scegli un modello dal catalogo o importa una cartella ONNX.')}
        <select id="choose-model" data-setting="modelId"${disabled}>${models.map(model =>
          option(model.id, `${model.name} · ${model.kind === 'vision' ? 'testo e immagini' : 'testo'}${installed.has(model.id) ? ' · installato' : ''}`, settings.modelId),
        ).join('')}</select>
        <p class="setting-description">${escape(active?.description)}</p>
      </div>
      <div class="model-controls">
        ${ready
          ? `<span class="installed">${icon('check')} Disponibile offline</span><button type="button" class="secondary-button" id="remove-model"${disabled}>${icon('trash-2')} Rimuovi</button>`
          : `<button type="button" class="secondary-button accent" id="download-model"${disabled}>${icon('hard-drive-download')} Scarica modello</button>`}
        <button type="button" class="secondary-button" id="import-model-button"${disabled}>${icon('folder-open')} Importa ONNX</button>
        <input type="file" id="import-input" webkitdirectory multiple hidden${disabled}>
        ${task?.kind === 'setup' ? `<button type="button" class="secondary-button" id="stop-setup">${icon('square')} Interrompi</button>` : ''}
      </div>
      <p class="setting-description" id="model-feedback" role="status">${escape(note || (ready ? '' : 'Il download iniziale richiede Internet. I file vengono salvati in questo browser.'))}</p>
      <div class="setting-field">
        ${label('choose-device', 'Esecuzione', 'Auto prova WebGPU e riparte su CPU se la GPU è assente o l’elaborazione fallisce. La modalità sperimentale NPU usa WebNN per il decoder e la visione di Gemma 4, WebGPU per gli embedding quantizzati e CPU per la sessione audio.')}
        <select id="choose-device" data-setting="device">${[
          option('auto', 'Auto · WebGPU o CPU', settings.device), option('webgpu', 'WebGPU', settings.device), option('wasm', 'CPU · WebAssembly', settings.device),
          showNpu ? option('webnn-npu', 'NPU · WebNN ibrido (sperimentale)', settings.device) : '',
        ].join('')}</select>
      </div>
    </div>
    <div class="settings-section">
      <div class="section-title">${icon('settings-2')}<h3>Interazione</h3></div>
      <div class="setting-field">
        ${label('choose-preset', 'Modalità', 'Le modalità impostano istruzioni e temperatura per assistenza generale, sintesi o scrittura. Puoi poi personalizzarle.')}
        <select id="choose-preset" data-setting="preset">${Object.entries(presets).map(([id, preset]) => option(id, preset.name, settings.preset)).join('')}</select>
      </div>
      <div class="setting-field">
        ${label('instruction', 'Istruzioni', 'Indica al modello cosa deve fare, quale tono usare e in quale lingua rispondere. Cambiare modalità sostituisce queste istruzioni.')}
        <textarea id="instruction" data-setting="instruction" rows="3" maxlength="1600">${escape(settings.instruction)}</textarea>
      </div>
      <div class="tuning">
        <div class="setting-field">${label('temperature', 'Temperatura', 'Più alta: risposte più varie. A 0 la scelta dei token è deterministica e top-p è ignorato. Valore iniziale: 0,4.')}
          <input type="number" id="temperature" data-setting="temperature" min="0" max="2" step="0.05" value="${settings.temperature}" required></div>
        <div class="setting-field">${label('top-p', 'Top-p', 'Limita la scelta ai token più probabili fino alla probabilità cumulata indicata. Valori bassi restringono la scelta. Valore iniziale: 0,9.')}
          <input type="number" id="top-p" data-setting="topP" min="0.05" max="1" step="0.05" value="${settings.topP}" required></div>
        <div class="setting-field">${label('max-tokens', 'Token max', 'Limite di nuovi token per risposta. Più token richiedono più tempo e memoria. Valore iniziale: 512.')}
          <input type="number" id="max-tokens" data-setting="maxTokens" min="32" max="2048" step="1" value="${settings.maxTokens}" required></div>
      </div>
    </div>`;
}
