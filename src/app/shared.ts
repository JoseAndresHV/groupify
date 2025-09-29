export type Phase = 'idle' | 'prepared' | 'drawing' | 'complete';

export interface GroupResult {
  id: string;
  members: string[];
}

export interface DrawState {
  phase: Phase;
  inputRaw: string;
  groupSize: number;
  all: string[];
  queue: string[];
  groups: GroupResult[];
  targetSizes: number[];
  currentGroup: number;
  selected: string[];
  highlightIndex: number;
  animating: boolean;
}

export function uuid(): string {
  return (
    (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)) +
    '-' +
    Date.now()
  );
}

export function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function shuffle<T>(a: T[]): T[] {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}
