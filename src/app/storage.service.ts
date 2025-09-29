import { Injectable, effect, signal } from '@angular/core';
import type { DrawState } from './shared';

const KEY = 'groupify.v1.state';

@Injectable({ providedIn: 'root' })
export class StorageService {
  readonly state = signal<DrawState | null>(null);

  constructor() {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      try {
        this.state.set(JSON.parse(raw) as DrawState);
      } catch {}
    }
    effect(() => {
      const s = this.state();
      if (s) localStorage.setItem(KEY, JSON.stringify(s));
    });
  }

  clear(): void {
    this.state.set(null);
    localStorage.removeItem(KEY);
  }
}
