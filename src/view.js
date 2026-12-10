const rawIcons = import.meta.glob('/node_modules/lucide-static/icons/{plus,panel-left,search,message-square,chevron-down,settings-2,arrow-up,arrow-up-right,paperclip,file-text,image,pen-line,cpu,shield-check,hard-drive-download,x,check,ellipsis,trash-2,download,folder-open,info,square,loader-circle,copy,monitor,pencil,circle-alert}.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});

export const icon = name => rawIcons[`/node_modules/lucide-static/icons/${name}.svg`] ?? '';
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export const brand = '<img src="/eden.svg" alt="" width="34" height="34">';
export const iconButton = (symbol, label, attrs = '') =>
  `<button type="button" class="icon-button" aria-label="${label}" title="${label}" ${attrs}>${icon(symbol)}</button>`;

export const shell = `
<div class="layout" id="layout">
  <button class="scrim" id="scrim" aria-label="Chiudi cronologia" type="button"></button>
  <aside class="sidebar" id="sidebar" aria-label="Cronologia delle conversazioni">
    <div class="brand-row">
      <div class="brand">${brand}<span>eden<span class="brand-dot">.</span></span></div>
      ${iconButton('panel-left', 'Comprimi barra laterale', 'id="close-sidebar" aria-controls="sidebar"')}
    </div>
    <div class="sidebar-actions">
      <button type="button" class="new-chat" id="new-chat">${icon('plus')} Nuova conversazione</button>
      <button type="button" class="search-chat" id="search-chat">${icon('search')} Cerca <kbd>Ctrl K</kbd></button>
    </div>
    <div class="history">
      <h2>Conversazioni</h2>
      <nav id="conversations" aria-label="Conversazioni salvate"></nav>
    </div>
    <div class="sidebar-bottom">
      <button type="button" class="engine-link" id="sidebar-models">
        <span class="engine-icon">${icon('cpu')}</span>
        <span><strong>Motore locale</strong><small id="sidebar-status"></small></span>
        ${icon('arrow-up-right')}
      </button>
    </div>
  </aside>
  <main class="main">
    <header class="topbar">
      <div class="top-title">
        ${iconButton('panel-left', 'Espandi barra laterale', 'id="open-sidebar" aria-controls="sidebar"')}
        <div><p>Studio locale</p><h1 id="page-title">Nuova conversazione</h1></div>
      </div>
      <div class="top-actions">
        <button type="button" class="model-button" id="header-models">${icon('cpu')}<span id="header-model-name"></span>${icon('chevron-down')}</button>
        ${iconButton('settings-2', 'Impostazioni conversazione', 'id="settings"')}
        <div class="chat-actions" id="chat-actions" hidden>
          ${iconButton('ellipsis', 'Azioni conversazione', 'id="chat-actions-button" aria-expanded="false" aria-controls="chat-menu"')}
          <div class="chat-menu" id="chat-menu" hidden>
            <button type="button" id="rename-chat">${icon('pencil')} Rinomina</button>
            <button type="button" id="export-chat">${icon('download')} Esporta Markdown</button>
            <button type="button" id="delete-chat" class="danger">${icon('trash-2')} Elimina</button>
          </div>
        </div>
      </div>
    </header>
    <section class="conversation" id="conversation" aria-label="Messaggi" tabindex="0">
      <div class="empty-state" id="empty-state">
        <img class="hero-mark" src="/eden.svg" alt="" width="60" height="60">
        <h2>Da dove<br class="mobile-break"> iniziamo?</h2>
        <p>Scrivi, esplora documenti e analizza immagini.<br class="desktop-break"> Eden elabora tutto su questo dispositivo.</p>
        <div class="suggestions">
          <button type="button" data-suggestion="pdf"><span class="suggestion-icon">${icon('file-text')}</span><span><strong>Leggi un PDF</strong><small>Trova i punti chiave</small></span>${icon('arrow-up-right')}</button>
          <button type="button" data-suggestion="image"><span class="suggestion-icon">${icon('image')}</span><span><strong>Analizza un’immagine</strong><small>Esplora ciò che contiene</small></span>${icon('arrow-up-right')}</button>
          <button type="button" data-suggestion="write"><span class="suggestion-icon">${icon('pen-line')}</span><span><strong>Scrivi una bozza</strong><small>Parti da un’idea</small></span>${icon('arrow-up-right')}</button>
        </div>
      </div>
      <div class="messages content-width" id="messages" hidden></div>
    </section>
    <div class="compose-area content-width">
      <p class="notice" role="status" id="notice" hidden></p>
      <form class="composer" id="composer">
        <div class="pending" id="pending" hidden></div>
        <label class="sr-only" for="prompt">Messaggio a Eden</label>
        <textarea id="prompt" placeholder="Scrivi un messaggio…" rows="1" maxlength="6000"></textarea>
        <div class="composer-actions">
          <button type="button" class="attachment-button" id="attach">${icon('paperclip')} <span>Allega file</span></button>
          <input type="file" id="attachment-input" multiple hidden>
          <button type="submit" class="send-button" id="send" title="Invia messaggio" aria-label="Invia messaggio">${icon('arrow-up')}</button>
        </div>
      </form>
      <div class="composer-footer">
        <span id="privacy-label">${icon('shield-check')} Dati salvati su questo dispositivo</span>
        <span id="key-hint"><kbd>Invio</kbd> per inviare</span>
      </div>
    </div>
  </main>
</div>
<dialog id="settings-dialog" class="dialog settings-dialog" aria-labelledby="settings-heading">
  <div class="dialog-header">
    <div><p>Configurazione</p><h2 id="settings-heading">Motore e interazione</h2></div>
    ${iconButton('x', 'Chiudi impostazioni', 'data-close="settings-dialog"')}
  </div>
  <div class="settings-content" id="settings-content"></div>
  <div class="dialog-footer"><button type="button" class="primary-button" data-close="settings-dialog">Fine</button></div>
</dialog>
<dialog id="search-dialog" class="dialog search-dialog" aria-labelledby="search-heading">
  <div class="dialog-header"><h2 id="search-heading">Cerca conversazioni</h2>${iconButton('x', 'Chiudi ricerca', 'data-close="search-dialog"')}</div>
  <div class="search-field">${icon('search')}<input id="search-input" type="search" placeholder="Titolo o messaggio…" aria-label="Cerca per titolo o messaggio"></div>
  <div id="search-results" class="search-results"></div>
</dialog>
<dialog id="edit-dialog" class="dialog search-dialog" aria-labelledby="edit-heading">
  <form id="edit-form">
    <div class="dialog-header"><h2 id="edit-heading"></h2>${iconButton('x', 'Annulla', 'data-close="edit-dialog"')}</div>
    <div class="edit-body"><label for="edit-input" class="sr-only">Titolo della conversazione</label><input id="edit-input" maxlength="100"><p id="delete-confirmation" hidden></p></div>
    <div class="dialog-footer"><button type="button" class="secondary-button" data-close="edit-dialog">Annulla</button><button type="submit" class="primary-button" id="edit-confirm"></button></div>
  </form>
</dialog>`;

export function fileChip(file, removable = false) {
  return `<span class="file-chip">${icon(file.kind === 'image' ? 'image' : 'file-text')}
    <span><strong>${escape(file.name)}</strong><small>${escape(file.detail)}</small></span>
    ${removable ? iconButton('x', 'Rimuovi allegato', `data-remove-file="${escape(file.id)}"`) : ''}
  </span>`;
}

export function messageView(message) {
  const assistant = message.role === 'assistant';
  const actions = assistant && !message.error && message.text
    ? `<div class="message-actions">${iconButton('copy', 'Copia risposta', `data-copy="${message.id}"`)}${iconButton('download', 'Scarica risposta', `data-export="${message.id}"`)}</div>`
    : '';
  return `<article class="message ${message.role}${message.error ? ' message-error' : ''}" data-message="${message.id}">
    ${assistant ? `<div class="message-author">${brand}<strong>Eden</strong></div>` : ''}
    ${message.attachments?.length ? `<div class="message-files">${message.attachments.map(file => fileChip(file)).join('')}</div>` : ''}
    <div class="message-text">${escape(message.text || (message.pending ? 'Sto preparando la risposta…' : ''))}</div>${actions}
  </article>`;
}
