/** Promise-based client for the log engine worker. */
import type { Envelope, Reply, Request, ResponseMap } from '../worker/protocol';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

class EngineClient {
  private worker: Worker | undefined;
  private next = 1;
  private pending = new Map<number, Pending>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), {
      type: 'module',
      name: 'log-engine',
    });
    w.onmessage = (msg: MessageEvent<Reply>) => {
      const p = this.pending.get(msg.data.id);
      if (!p) return;
      this.pending.delete(msg.data.id);
      if (msg.data.ok) p.resolve(msg.data.data);
      else p.reject(new Error(msg.data.error));
    };
    w.onerror = (e) => {
      const err = new Error(e.message || 'The log engine stopped');
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }

  call<T extends Request>(request: T): Promise<ResponseMap[T['type']]> {
    const w = this.ensure();
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const envelope: Envelope = { id, request };
      w.postMessage(envelope);
    });
  }
}

export const engine = new EngineClient();
