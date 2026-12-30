// Bound both the active jobs and the FIFO backlog. Aborted requests relinquish their place.
export class AdmissionQueue {
  private active = 0;
  private waiting = new Set<() => void>();
  private readonly capacity: number;
  constructor(capacity: number) { this.capacity = capacity; }

  acquire(signal?: AbortSignal, timeout = 18000): Promise<(() => void) | null> {
    if (signal?.aborted || this.waiting.size >= 24) return Promise.resolve(null);
    return new Promise(resolve => {
      const cleanup = () => {
        this.waiting.delete(grant);
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
      };
      const cancel = () => { cleanup(); resolve(null); };
      const grant = () => {
        cleanup();
        this.active++;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.active--;
          this.waiting.values().next().value?.();
        });
      };
      const timer = setTimeout(cancel, timeout);
      signal?.addEventListener('abort', cancel, { once: true });
      if (this.active < this.capacity) grant();
      else this.waiting.add(grant);
    });
  }
}
