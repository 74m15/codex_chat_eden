const DATABASE = 'eden-workspace';
let connection;

function openDatabase() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('conversations', { keyPath: 'id' });
      request.result.createObjectStore('models', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      connection = undefined;
      reject(request.error);
    };
  });
  return connection;
}

async function transaction(store, mode, action) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? new Error('Salvataggio interrotto.'));
  });
}

export const readAll = store => transaction(store, 'readonly', entries => entries.getAll());
export const save = (store, entry) => transaction(store, 'readwrite', entries => entries.put(entry));
export const remove = (store, id) => transaction(store, 'readwrite', entries => entries.delete(id));

export const modelCacheName = id => `eden-model:${id}`;
export const localModelPath = '/_eden_models/';
