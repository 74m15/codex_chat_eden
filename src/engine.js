/** Browser transport for the Eden worker. Python workers can call the same message protocol. */
export class EdenEngine {
  #worker;
  #request;
  #running = false;
  #cpuModels = new Set();

  async run(action, payload, onUpdate) {
    if (this.#running) throw new Error('Il motore è occupato.');
    const { spec, settings } = payload;
    const workerDevice = settings.device === 'auto' && this.#cpuModels.has(spec.id) ? 'wasm' : settings.device;
    let activeDevice;
    this.#running = true;
    try {
      const result = await this.#invoke(action, { ...payload, settings: { ...settings, device: workerDevice } }, update => {
        if (update.type === 'device') activeDevice = update.device;
        onUpdate?.(update);
      });
      if (result.device === 'webgpu') this.#cpuModels.delete(spec.id);
      return result;
    } catch (error) {
      if (error.name === 'AbortError' || workerDevice !== 'auto' || activeDevice !== 'webgpu') throw error;

      // ORT keeps rejected session operations in a worker-wide promise chain.
      // A fresh worker releases GPU resources and starts with a clean CPU runtime.
      onUpdate?.({ type: 'fallback', device: 'wasm' });
      const result = await this.#invoke(action, { ...payload, settings: { ...settings, device: 'wasm' } }, onUpdate);
      this.#cpuModels.add(spec.id);
      return result;
    } finally {
      this.#running = false;
    }
  }

  #invoke(action, payload, onUpdate) {
    if (!this.#worker) {
      const worker = new Worker(new URL('./inference.worker.js', import.meta.url), { type: 'module' });
      this.#worker = worker;
      worker.addEventListener('message', ({ data }) => {
        if (worker !== this.#worker || data.id !== this.#request?.id) return;
        const request = this.#request;
        if (data.type === 'done' || data.type === 'error') {
          this.#request = undefined;
          if (data.type === 'done') request.resolve(data);
          else {
            this.#disposeWorker();
            request.reject(new Error(data.message));
          }
        } else {
          request.onUpdate?.(data);
        }
      });
      worker.addEventListener('error', event => {
        if (worker !== this.#worker) return;
        this.#disposeWorker();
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

  #disposeWorker() {
    this.#worker?.terminate();
    this.#worker = undefined;
  }

  stop() {
    this.#disposeWorker();
    this.#request?.reject(new DOMException('Elaborazione interrotta.', 'AbortError'));
    this.#request = undefined;
  }
}
