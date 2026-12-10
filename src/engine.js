/** Browser transport for the Eden worker. Python workers can call the same message protocol. */
export class EdenEngine {
  #worker;
  #request;

  run(action, payload, onUpdate) {
    if (this.#request) return Promise.reject(new Error('Il motore è occupato.'));
    if (!this.#worker) {
      this.#worker = new Worker(new URL('./inference.worker.js', import.meta.url), { type: 'module' });
      this.#worker.addEventListener('message', ({ data }) => {
        if (data.id !== this.#request?.id) return;
        const request = this.#request;
        if (data.type === 'done' || data.type === 'error') {
          this.#request = undefined;
          if (data.type === 'done') request.resolve(data);
          else request.reject(new Error(data.message));
        } else {
          request.onUpdate?.(data);
        }
      });
      this.#worker.addEventListener('error', event => {
        this.#worker.terminate();
        this.#worker = undefined;
        this.#request?.reject(new Error(event.message || 'Impossibile avviare il worker di inferenza.'));
        this.#request = undefined;
      });
    }
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      this.#request = { id, resolve, reject, onUpdate };
      try {
        this.#worker.postMessage({ id, action, ...payload });
      } catch (error) {
        this.#request = undefined;
        reject(error);
      }
    });
  }

  stop() {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#request?.reject(new DOMException('Elaborazione interrotta.', 'AbortError'));
    this.#request = undefined;
  }
}
