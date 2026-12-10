import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import './style.css';
import { acceptFiles, readAttachment } from './attachments.js';
import { catalog, defaultSettings, presets } from './catalog.js';
import { buildContext } from './context.js';
import { EdenEngine } from './engine.js';
import { importModel } from './import-model.js';
import { settingsView } from './settings.js';
import { modelCacheName, readAll, remove, save } from './storage.js';
import { escape, fileChip, icon, messageView, shell } from './view.js';

const $ = id => document.getElementById(id);
$('app').innerHTML = shell;
const engine = new EdenEngine();
const chats = new Map();
const drafts = new Map();
const installed = new Map();
let current;
let task;
let modelNote = '';
let storageAvailable = true;
let attachmentsInProgress = false;

const deviceLabel = {
  'webnn-npu': 'profilo NPU ibrido',
  webgpu: 'WebGPU',
  wasm: 'CPU',
};
const fallbackNote = device => device === 'webgpu'
  ? 'WebNN incompatibile con questa sessione. Eden riprova su WebGPU.'
  : 'WebGPU non riuscito. Eden riprova su CPU.';

function newConversation() {
  return {
    id: crypto.randomUUID(),
    title: 'Nuova conversazione',
    updated: Date.now(),
    messages: [],
    settings: { ...defaultSettings(), ...current?.settings },
  };
}

function draft() {
  if (!drafts.has(current.id)) drafts.set(current.id, { text: '', files: [] });
  return drafts.get(current.id);
}

function models() {
  return [...catalog, ...[...installed.values()].filter(model => model.source === 'local')];
}

function selectedModel() {
  return models().find(model => model.id === current.settings.modelId) ?? catalog[0];
}

function sortedChats() {
  return [...chats.values()].sort((a, b) => b.updated - a.updated);
}

function notice(text = '') {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

async function persist(chat) {
  if (!chat.messages.length) return;
  chats.set(chat.id, chat);
  try {
    await save('conversations', structuredClone({ ...chat, messages: chat.messages.filter(message => !message.pending) }));
  } catch {
    notice('Salvataggio locale non riuscito. Controlla lo spazio disponibile nel browser.');
  }
}

function renderHistory() {
  $('conversations').innerHTML = sortedChats().length
    ? sortedChats().map(chat => `<button type="button" class="history-entry" data-chat="${chat.id}" ${chat.id === current.id ? 'aria-current="page"' : ''}>
        ${icon('message-square')}<span>${escape(chat.title)}</span>
      </button>`).join('')
    : '<p class="history-empty">Nessuna conversazione</p>';
}

function refreshHeader() {
  const spec = selectedModel();
  $('page-title').textContent = current.title;
  $('header-model-name').textContent = spec.name;
  $('sidebar-status').textContent = task
    ? 'Elaborazione in corso'
    : installed.has(spec.id) ? 'Disponibile offline' : 'Modello da installare';
  $('chat-actions').hidden = !current.messages.length;
}

function renderPending() {
  $('pending').innerHTML = draft().files.map(file => fileChip(file, true)).join('');
  $('pending').hidden = !draft().files.length;
  renderSend();
}

function renderSend() {
  const stop = task?.kind === 'generate';
  $('send').innerHTML = icon(stop ? 'square' : 'arrow-up');
  $('send').title = stop ? 'Interrompi risposta' : 'Invia messaggio';
  $('send').setAttribute('aria-label', $('send').title);
  $('send').disabled = !!task && !stop || attachmentsInProgress || !storageAvailable
    || !stop && !draft().text.trim() && !draft().files.length;
  $('attach').disabled = attachmentsInProgress || !storageAvailable;
}

function renderTranscript(scroll = false) {
  $('empty-state').hidden = current.messages.length > 0;
  $('messages').hidden = !current.messages.length;
  $('messages').innerHTML = current.messages.map(messageView).join('');
  if (scroll) $('conversation').scrollTop = $('conversation').scrollHeight;
}

function chooseChat(chat) {
  if (current && !current.messages.length && chat.id !== current.id && !draft().text.trim() && !draft().files.length) {
    drafts.delete(current.id);
  }
  current = chat;
  localStorage.setItem('eden-active', chat.id);
  $('prompt').value = draft().text;
  notice();
  closeChatMenu();
  renderHistory();
  refreshHeader();
  renderPending();
  renderTranscript(true);
  if (matchMedia('(max-width: 720px)').matches) setCollapsed(true);
}

function setCollapsed(collapsed) {
  $('layout').classList.toggle('collapsed', collapsed);
  $('sidebar').inert = collapsed;
  $('open-sidebar').setAttribute('aria-expanded', String(!collapsed));
  localStorage.setItem('eden-sidebar', collapsed ? 'closed' : 'open');
}

function closeChatMenu() {
  $('chat-menu').hidden = true;
  $('chat-actions-button').setAttribute('aria-expanded', 'false');
}

function renderSettings() {
  $('settings-content').innerHTML = settingsView(current.settings, models(), installed, task, modelNote);
}

function openSettings() {
  modelNote = '';
  renderSettings();
  $('settings-dialog').showModal();
}

function setModelNote(text) {
  modelNote = text;
  if ($('model-feedback')) $('model-feedback').textContent = text;
}

function taskUpdate(state) {
  task = state;
  refreshHeader();
  renderSend();
  if ($('settings-dialog').open) renderSettings();
}

async function addAttachments(files) {
  if (!files.length || attachmentsInProgress) return;
  const target = draft();
  const chat = current;
  attachmentsInProgress = true;
  renderSend();
  notice('Lettura degli allegati…');
  const errors = [];
  try {
    for (const file of files) {
      if (target.files.length >= 5) { errors.push('Puoi allegare fino a cinque file per messaggio.'); break; }
      try {
        const attachment = await readAttachment(file);
        if (attachment.kind === 'image' && target.files.filter(item => item.kind === 'image').length >= 3) {
          throw new Error('Massimo tre immagini per messaggio.');
        }
        target.files.push(attachment);
      } catch (error) {
        errors.push(`${file.name} — ${error.message}`);
      }
    }
  } finally {
    attachmentsInProgress = false;
    renderPending();
    if (current === chat) notice(errors.join(' '));
  }
}

async function prepareModel(spec, download, chat) {
  const settings = { ...chat.settings };
  let fallback;
  const { device } = await engine.run('prepare', { spec, settings, download }, update => {
    if (update.type === 'fallback') fallback = update.device;
    if (update.type === 'device') {
      setModelNote(fallback ? fallbackNote(fallback)
        : `Inizializzazione ${deviceLabel[update.device] ?? update.device}…`);
    }
    if (update.type === 'progress') {
      const percent = Number.isFinite(update.progress) ? ` · ${Math.round(update.progress)}%` : '';
      setModelNote(`${update.file}${percent}`);
    }
  });
  const result = await save('models', spec);
  if (result !== spec.id) throw new Error('Impossibile salvare il modello.');
  installed.set(spec.id, spec);
  navigator.storage.persist?.().catch(() => {});
  return device;
}

async function installSelected() {
  if (task || !storageAvailable) return;
  const chat = current;
  const spec = selectedModel();
  setModelNote('Preparazione del modello…');
  taskUpdate({ kind: 'setup' });
  try {
    const device = await prepareModel(spec, true, chat);
    setModelNote(`Modello pronto per l’uso offline su ${deviceLabel[device] ?? device}.`);
  } catch (error) {
    setModelNote(error.name === 'AbortError' ? 'Download interrotto.' : `Download non riuscito. ${error.message}`);
  } finally {
    taskUpdate(undefined);
  }
}

async function installFromFolder(files) {
  if (task || !files.length || !storageAvailable) return;
  const chat = current;
  let spec;
  setModelNote('Copia e verifica dei file locali…');
  taskUpdate({ kind: 'import' });
  try {
    spec = await importModel(files);
    const device = await prepareModel(spec, false, chat);
    chat.settings.modelId = spec.id;
    await persist(chat);
    setModelNote(`Modello importato e pronto su ${deviceLabel[device] ?? device}.`);
  } catch (error) {
    if (spec && !installed.has(spec.id)) await caches.delete(modelCacheName(spec.id));
    setModelNote(`Importazione non riuscita. ${error.message}`);
  } finally {
    taskUpdate(undefined);
  }
}

async function removeSelectedModel() {
  if (task) return;
  const spec = selectedModel();
  taskUpdate({ kind: 'remove' });
  try {
    engine.stop();
    await caches.delete(modelCacheName(spec.id));
    await remove('models', spec.id);
    installed.delete(spec.id);
    if (spec.source === 'local') {
      for (const chat of new Set([current, ...chats.values()])) {
        if (chat.settings.modelId !== spec.id) continue;
        chat.settings.modelId = catalog[0].id;
        await persist(chat);
      }
    }
    setModelNote('Modello rimosso dal browser.');
  } catch (error) {
    setModelNote(`Rimozione non riuscita. ${error.message}`);
  } finally {
    taskUpdate(undefined);
  }
}

async function generateReply() {
  if (task?.kind === 'generate') { engine.stop(); return; }
  if (task || attachmentsInProgress || !storageAvailable) return;

  const chat = current;
  const composing = draft();
  if (!composing.text.trim() && !composing.files.length) return;
  const text = composing.text.trim() || 'Analizza gli allegati e riassumi i punti principali.';
  const user = { id: crypto.randomUUID(), role: 'user', text, attachments: composing.files };
  const context = buildContext([...chat.messages, user]);
  let spec = selectedModel();
  if (context.images.length && spec.kind !== 'vision') {
    spec = models().find(model => installed.has(model.id) && model.kind === 'vision') ?? catalog.find(model => model.kind === 'vision');
    chat.settings.modelId = spec.id;
    await persist(chat);
    refreshHeader();
  }
  if (!installed.has(spec.id)) {
    openSettings();
    setModelNote(context.images.length ? 'Scarica o importa un modello visivo per analizzare le immagini.' : 'Installa il modello per inviare il messaggio.');
    return;
  }

  const settings = { ...chat.settings };
  const reply = { id: crypto.randomUUID(), role: 'assistant', text: '', pending: true };
  chat.messages.push(user);
  if (chat.messages.length === 1) {
    const title = composing.text.trim() || composing.files[0]?.name || chat.title;
    chat.title = title.length > 48 ? `${title.slice(0, 47)}…` : title;
  }
  chat.updated = Date.now();
  drafts.delete(chat.id);
  $('prompt').value = '';
  notice();
  taskUpdate({ kind: 'generate' });
  renderPending();
  // Save the user turn before generation. The transient placeholder lives only in memory.
  const stored = persist(chat);
  chat.messages.push(reply);
  renderHistory();
  renderTranscript(true);
  try {
    const result = await engine.run('generate', { spec, settings, context }, update => {
      if (update.type === 'fallback') {
        reply.text = '';
        if (chat === current) {
          notice(fallbackNote(update.device));
          renderTranscript(true);
        }
      }
      if (update.type === 'token') {
        reply.text += update.token;
        if (chat === current) {
          const scrolling = $('conversation');
          const atBottom = scrolling.scrollHeight - scrolling.scrollTop - scrolling.clientHeight < 100;
          const rendered = $('messages').querySelector(`[data-message="${reply.id}"] .message-text`);
          if (rendered) rendered.textContent = reply.text;
          if (atBottom) scrolling.scrollTop = scrolling.scrollHeight;
        }
      }
    });
    reply.text = result.text;
  } catch (error) {
    if (error.name === 'AbortError') {
      if (!reply.text.trim()) chat.messages.pop();
      if (chat === current) notice('Risposta interrotta.');
    } else {
      reply.error = true;
      reply.text = [reply.text.trim(), `Errore del motore. ${error.message}`].filter(Boolean).join('\n\n');
    }
  } finally {
    delete reply.pending;
    await stored;
    await persist(chat);
    taskUpdate(undefined);
    renderHistory();
    if (chat === current) renderTranscript(true);
  }
}

function exportMarkdown(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderSearch() {
  const query = $('search-input').value.trim().toLowerCase();
  const found = sortedChats().filter(chat => !query || chat.title.toLowerCase().includes(query)
    || chat.messages.some(message => message.text.toLowerCase().includes(query)));
  $('search-results').innerHTML = found.length
    ? found.map(chat => `<button type="button" class="history-entry" data-search-chat="${chat.id}">${icon('message-square')}<span>${escape(chat.title)}</span></button>`).join('')
    : '<p class="history-empty">Nessun risultato</p>';
}

function openSearch() {
  if (document.querySelector('dialog[open]')) return;
  $('search-input').value = '';
  renderSearch();
  $('search-dialog').showModal();
  $('search-input').focus();
}

function editChat(action) {
  closeChatMenu();
  const editing = action === 'rename';
  if (!editing && task?.kind === 'generate') { notice('Interrompi la generazione prima di eliminare una conversazione.'); return; }
  const editingDialog = $('edit-dialog');
  editingDialog.dataset.action = action;
  $('edit-heading').textContent = editing ? 'Rinomina conversazione' : 'Elimina conversazione';
  $('edit-input').hidden = !editing;
  $('edit-input').required = editing;
  $('edit-input').value = editing ? current.title : '';
  $('delete-confirmation').hidden = editing;
  $('delete-confirmation').textContent = `Eliminare “${current.title}” e i suoi allegati da questo dispositivo?`;
  $('edit-confirm').textContent = editing ? 'Salva' : 'Elimina';
  editingDialog.showModal();
  if (editing) $('edit-input').select();
}

$('open-sidebar').onclick = () => setCollapsed(false);
$('close-sidebar').onclick = () => setCollapsed(true);
$('scrim').onclick = () => setCollapsed(true);
$('new-chat').onclick = () => { chooseChat(newConversation()); $('prompt').focus(); };
$('search-chat').onclick = openSearch;
$('search-input').oninput = renderSearch;
$('search-results').onclick = event => {
  const result = event.target.closest('[data-search-chat]');
  if (!result) return;
  $('search-dialog').close();
  chooseChat(chats.get(result.dataset.searchChat));
};
$('conversations').onclick = event => {
  const result = event.target.closest('[data-chat]');
  if (result) chooseChat(chats.get(result.dataset.chat));
};
for (const id of ['sidebar-models', 'header-models', 'settings']) $(id).onclick = openSettings;
$('attach').onclick = () => { $('attachment-input').accept = acceptFiles; $('attachment-input').click(); };
$('attachment-input').onchange = event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  void addAttachments(files);
};
$('prompt').oninput = () => { draft().text = $('prompt').value; renderSend(); };
$('prompt').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!task) $('composer').requestSubmit();
  }
};
$('composer').onsubmit = event => { event.preventDefault(); void generateReply(); };
$('pending').onclick = event => {
  const file = event.target.closest('[data-remove-file]');
  if (file) { draft().files = draft().files.filter(item => item.id !== file.dataset.removeFile); renderPending(); }
};
$('empty-state').onclick = event => {
  const suggestion = event.target.closest('[data-suggestion]')?.dataset.suggestion;
  if (suggestion === 'write') {
    $('prompt').value = 'Aiutami a scrivere una bozza su ';
    $('prompt').oninput();
    $('prompt').focus();
  } else if (suggestion) {
    $('attachment-input').accept = suggestion === 'pdf' ? '.pdf' : '.png,.jpg,.jpeg,.webp';
    $('attachment-input').click();
  }
};
$('settings-content').onchange = async event => {
  const field = event.target;
  if (field.id === 'import-input') { await installFromFolder(Array.from(field.files)); return; }
  const key = field.dataset.setting;
  if (!key) return;
  if (field.type === 'number' && !field.validity.valid) { field.reportValidity(); return; }
  current.settings[key] = field.type === 'number' ? field.valueAsNumber : field.value;
  if (key === 'preset') {
    const preset = presets[field.value];
    current.settings.instruction = preset.instruction;
    current.settings.temperature = preset.temperature;
  }
  if (key === 'preset' || key === 'modelId') {
    modelNote = '';
    renderSettings();
    $(field.id)?.focus();
  }
  refreshHeader();
  await persist(current);
};
$('settings-content').onclick = event => {
  const button = event.target.closest('button');
  if (button?.id === 'import-model-button') $('import-input').click();
  if (button?.id === 'download-model') void installSelected();
  if (button?.id === 'remove-model') void removeSelectedModel();
  if (button?.id === 'stop-setup') engine.stop();
};
$('chat-actions-button').onclick = () => {
  const opening = $('chat-menu').hidden;
  $('chat-menu').hidden = !opening;
  $('chat-actions-button').setAttribute('aria-expanded', String(opening));
};
$('rename-chat').onclick = () => editChat('rename');
$('delete-chat').onclick = () => editChat('delete');
$('export-chat').onclick = () => {
  closeChatMenu();
  const content = current.messages.filter(message => !message.error && !message.pending)
    .map(message => `## ${message.role === 'user' ? 'Tu' : 'Eden'}\n\n${message.text}`).join('\n\n');
  exportMarkdown(`# ${current.title}\n\n${content}\n`, 'conversazione-eden.md');
};
$('messages').onclick = async event => {
  const button = event.target.closest('[data-copy],[data-export]');
  const message = current.messages.find(item => item.id === (button?.dataset.copy || button?.dataset.export));
  if (!message) return;
  if (button.dataset.export) exportMarkdown(message.text, 'risposta-eden.md');
  if (button.dataset.copy) {
    try { await navigator.clipboard.writeText(message.text); notice('Risposta copiata.'); }
    catch { notice('Impossibile accedere agli appunti.'); }
  }
};
$('edit-form').onsubmit = async event => {
  event.preventDefault();
  const chat = current;
  if ($('edit-dialog').dataset.action === 'rename') {
    const title = $('edit-input').value.trim();
    if (!title) return;
    chat.title = title;
    await persist(chat);
    refreshHeader();
    renderHistory();
  } else {
    try {
      await remove('conversations', chat.id);
    } catch {
      $('edit-dialog').close();
      notice('Impossibile eliminare la conversazione.');
      return;
    }
    chats.delete(chat.id);
    drafts.delete(chat.id);
    chooseChat(sortedChats()[0] ?? newConversation());
  }
  $('edit-dialog').close();
};
document.addEventListener('click', event => {
  const close = event.target.closest('[data-close]');
  if (close) $(close.dataset.close).close();
  if (!event.target.closest('.chat-actions')) closeChatMenu();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openSearch();
  }
  if (event.key === 'Escape') {
    if ($('search-dialog').open) {
      event.preventDefault();
      $('search-dialog').close();
    }
    closeChatMenu();
  }
});

async function start() {
  const mobile = matchMedia('(max-width: 720px)').matches;
  setCollapsed(mobile || localStorage.getItem('eden-sidebar') === 'closed');
  try {
    const [existingChats, existingModels] = await Promise.all([readAll('conversations'), readAll('models')]);
    for (const chat of existingChats) chats.set(chat.id, chat);
    for (const model of existingModels) {
      if (await caches.has(modelCacheName(model.id))) installed.set(model.id, model);
    }
  } catch {
    storageAvailable = false;
  }
  chooseChat(chats.get(localStorage.getItem('eden-active')) ?? sortedChats()[0] ?? newConversation());
  if (!storageAvailable) notice('L’archivio locale non è disponibile. Apri Eden in Chrome su localhost o HTTPS e abilita l’archiviazione.');
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => notice('Cache dell’app non disponibile. Per ricaricare Eden, tieni attivo il server Python.'));
  }
}

await start();
