/** Browser transport for the Eden worker. Python workers can call the same message protocol. */
export class EdenEngine {
  #worker;
  #request;
  #running = false;
  #cpuModels = new Set();
  #webnnFallbackModels = new Set();

  async run(action, payload, onUpdate) {
    if (this.#running) throw new Error('Il motore è occupato.');
    const { spec, settings } = payload;
    const gemma4Npu = settings.device === 'webnn-npu' && spec.architecture === 'gemma4';
    const useWebgpuFallback = gemma4Npu && this.#webnnFallbackModels.has(spec.id);
    let workerDevice = settings.device;
    if (workerDevice === 'auto' && this.#cpuModels.has(spec.id)) workerDevice = 'wasm';
    if (useWebgpuFallback) workerDevice = 'webgpu';
    let activeDevice;
    this.#running = true;
    try {
      if (useWebgpuFallback) onUpdate?.({ type: 'fallback', device: 'webgpu' });
      const result = await this.#invoke(action, { ...payload, settings: { ...settings, device: workerDevice } }, update => {
        if (update.type === 'device') activeDevice = update.device;
        onUpdate?.(update);
      });
      if (result.device === 'webgpu') this.#cpuModels.delete(spec.id);
      return result;
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      let fallbackDevice;
      if (workerDevice === 'auto' && activeDevice === 'webgpu') fallbackDevice = 'wasm';
      if (gemma4Npu && activeDevice === 'webnn-npu' &&
          /GatherBlockQuantized|no data transfer registered/i.test(error.message)) {
        fallbackDevice = 'webgpu';
      }
      if (!fallbackDevice) throw error;

      // ORT keeps rejected session operations in a worker-wide promise chain.
      // The failed worker was disposed, so the retry starts with a fresh runtime.
      onUpdate?.({ type: 'fallback', device: fallbackDevice });
      const result = await this.#invoke(action, { ...payload, settings: { ...settings, device: fallbackDevice } }, onUpdate);
      if (fallbackDevice === 'wasm') this.#cpuModels.add(spec.id);
      else this.#webnnFallbackModels.add(spec.id);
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
