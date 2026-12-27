import type { HarnessEvent } from './types.js';

type Listener<T> = (event: T) => void;

/** Minimal synchronous event bus; listener failures never interrupt the harness. */
export class EventBus<T extends { type: string }> {
  private readonly listeners = new Set<Listener<T>>();

  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: T): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error('Harness event listener failed:', error);
      }
    }
  }
}

export type HarnessBus = EventBus<HarnessEvent>;
