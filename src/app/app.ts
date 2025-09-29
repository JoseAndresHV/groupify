import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Signal,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { StorageService } from './storage.service';
import { DrawState, GroupResult, parseLines, shuffle, uuid } from './shared';

type Phase = DrawState['phase'];

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrls: ['./app.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-h-screen p-6 md:p-10 max-w-7xl mx-auto' },
})
export class App {
  private readonly store = inject(StorageService);
  readonly listEl = viewChild<ElementRef<HTMLDivElement>>('listContainer');

  readonly s: WritableSignal<
    DrawState & {
      remainder: number;
      postRulePlanned: boolean;
      lastSelected: string | null;
      autoPlay: boolean;
    }
  > = signal({
    phase: 'idle' as Phase,
    inputRaw: '',
    groupSize: 3,
    all: [],
    queue: [],
    groups: [],
    targetSizes: [],
    currentGroup: 0,
    selected: [],
    highlightIndex: -1,
    animating: false,
    remainder: 0,
    postRulePlanned: false,
    lastSelected: null,
    autoPlay: false,
  });

  constructor() {
    const persisted = this.store.state();
    if (persisted) this.s.set(this.coerceState(persisted));
    effect(() => this.store.state.set(this.s()));
  }

  readonly participants: Signal<string[]> = computed(() =>
    parseLines(this.s().inputRaw)
  );
  readonly linesCount: Signal<number> = computed(() => {
    const n = this.s().inputRaw.split(/\r?\n/).length || 6;
    return Math.max(6, Math.min(24, n));
  });
  readonly canPrepare: Signal<boolean> = computed(
    () =>
      this.participants().length >= 2 &&
      this.s().groupSize >= 2 &&
      this.s().phase !== 'drawing'
  );
  readonly canNext: Signal<boolean> = computed(
    () =>
      (this.s().phase === 'prepared' || this.s().phase === 'drawing') &&
      this.s().queue.length > 0 &&
      !this.s().animating
  );
  readonly canUndo: Signal<boolean> = computed(
    () =>
      (this.s().phase === 'prepared' || this.s().phase === 'drawing') &&
      this.s().selected.length > 0 &&
      !this.s().animating
  );
  readonly isComplete: Signal<boolean> = computed(
    () => this.s().phase === 'complete'
  );
  readonly visibleGroups: Signal<GroupResult[]> = computed(() =>
    this.s().groups.filter((g) => g.members.length > 0)
  );

  setInputRaw(v: string): void {
    this.patch({ inputRaw: v });
  }
  setGroupSize(n: number): void {
    this.patch({ groupSize: Math.max(2, Math.floor(n || 0)) });
  }

  private computeBaseTargets(total: number, size: number): number[] {
    const base = Math.floor(total / size);
    return new Array(base).fill(size);
  }

  prepare(): void {
    const names = shuffle(this.participants());
    const size = Math.max(2, Math.floor(this.s().groupSize));
    const targets = this.computeBaseTargets(names.length, size);
    const remainder = names.length % size;
    const groups: GroupResult[] = Array.from(
      { length: targets.length },
      () => ({ id: uuid(), members: [] })
    );
    this.s.set({
      phase: 'prepared',
      inputRaw: this.s().inputRaw,
      groupSize: size,
      all: names.slice(),
      queue: names.slice(),
      groups,
      targetSizes: targets,
      currentGroup: 0,
      selected: [],
      highlightIndex: -1,
      animating: false,
      remainder,
      postRulePlanned: false,
      lastSelected: null,
      autoPlay: false,
    });
  }

  private planRemainderIfNeeded(
    queueAfterPick: number,
    groups: GroupResult[],
    targetSizes: number[]
  ): {
    groups: GroupResult[];
    targetSizes: number[];
    nextGroup: number;
    postRulePlanned: boolean;
  } {
    const allFilled = groups.every(
      (g, i) => g.members.length >= (targetSizes[i] ?? 0)
    );
    if (!allFilled) {
      const idx = groups.findIndex(
        (g, i) => g.members.length < (targetSizes[i] ?? 0)
      );
      return {
        groups,
        targetSizes,
        nextGroup: Math.max(0, idx),
        postRulePlanned: this.s().postRulePlanned,
      };
    }
    if (allFilled && !this.s().postRulePlanned && queueAfterPick > 0) {
      const size = this.s().groupSize;
      const r = this.s().remainder;
      if (r > size / 2) {
        const newGroups = [...groups, { id: uuid(), members: [] as string[] }];
        const newTargets = [...targetSizes, r];
        return {
          groups: newGroups,
          targetSizes: newTargets,
          nextGroup: newGroups.length - 1,
          postRulePlanned: true,
        };
      } else {
        const rand = Math.floor(Math.random() * groups.length);
        const newTargets = targetSizes.slice();
        newTargets[rand] = (newTargets[rand] ?? 0) + r;
        const idx = groups.findIndex(
          (g, i) => g.members.length < (newTargets[i] ?? 0)
        );
        return {
          groups,
          targetSizes: newTargets,
          nextGroup: Math.max(0, idx),
          postRulePlanned: true,
        };
      }
    }
    const idx = groups.findIndex(
      (g, i) => g.members.length < (targetSizes[i] ?? 0)
    );
    return {
      groups,
      targetSizes,
      nextGroup: Math.max(0, idx),
      postRulePlanned: this.s().postRulePlanned,
    };
  }

  next(): void {
    const st = this.s();
    if (st.queue.length === 0 || st.animating) return;
    this.patch({ animating: true });

    const len = st.queue.length;
    const spins = 2 + Math.floor(Math.random() * 3);
    const extra = 3 + Math.floor(Math.random() * 5);
    const steps = Math.max(12, Math.min(60, spins * len + extra));

    const fakeA = Math.floor(steps * 0.55);
    const fakeB = Math.floor(steps * 0.82);
    const fakePauses = new Set([fakeA, fakeB]);

    const maxMs = 3000;
    const pauseMs = 220 + Math.floor(Math.random() * 180);
    const pausesTotal = fakePauses.size * pauseMs;
    const basePerStep = Math.max(30, Math.floor((maxMs - pausesTotal) / steps));

    let t = 0;

    const tick = () => {
      const q = this.s().queue;
      const idx = t % (q.length || 1);
      this.patch({ highlightIndex: idx });
      this.scrollHighlightIntoView(q[idx] ?? '', false);

      t++;
      if (t <= steps) {
        const isPause = fakePauses.has(t);
        setTimeout(tick, isPause ? pauseMs : basePerStep);
      } else {
        const pickIndex = this.s().highlightIndex;
        const name = this.s().queue[pickIndex] ?? '';
        if (!name) {
          this.patch({ animating: false, highlightIndex: -1 });
          return;
        }

        const newQueue = this.s().queue.slice();
        newQueue.splice(pickIndex, 1);

        let cg = this.s().currentGroup;
        let groups = this.s().groups.slice();
        let targetSizes = this.s().targetSizes.slice();

        groups[cg] = { ...groups[cg], members: [...groups[cg].members, name] };
        const selected = [...this.s().selected, name];

        const planned = this.planRemainderIfNeeded(
          newQueue.length,
          groups,
          targetSizes
        );
        groups = planned.groups;
        targetSizes = planned.targetSizes;
        cg = planned.nextGroup;

        const done =
          newQueue.length === 0 &&
          groups.every((g, i) => g.members.length >= (targetSizes[i] ?? 0));

        this.s.set({
          ...this.s(),
          queue: newQueue,
          groups,
          targetSizes,
          selected,
          currentGroup: cg,
          phase: done ? 'complete' : 'drawing',
          highlightIndex: -1,
          animating: false,
          postRulePlanned: planned.postRulePlanned,
          lastSelected: name,
        });

        this.scrollHighlightIntoView(name, true);
      }
    };
    tick();
  }

  playToggle(): void {
    const now = !this.s().autoPlay;
    this.patch({ autoPlay: now });
    if (now) this.autoLoop();
  }

  private autoLoop(): void {
    if (!this.s().autoPlay) return;
    if (this.isComplete()) {
      this.patch({ autoPlay: false });
      return;
    }
    if (this.canNext() && !this.s().animating) this.next();
    setTimeout(() => this.autoLoop(), 60);
  }

  skipAll(): void {
    const st = this.s();
    if (st.phase === 'idle' || st.queue.length === 0) return;

    const size = st.groupSize;
    const baseTargets = this.computeBaseTargets(st.queue.length, size);
    const r = st.queue.length % size;

    let targetSizes = baseTargets.slice();
    if (r > size / 2) {
      targetSizes = [...targetSizes, r];
    } else if (r > 0) {
      const rand = Math.floor(Math.random() * targetSizes.length);
      targetSizes[rand] = (targetSizes[rand] ?? 0) + r;
    }

    const groups: GroupResult[] = Array.from(
      { length: targetSizes.length },
      () => ({ id: uuid(), members: [] })
    );
    const names = st.queue.slice();
    let idx = 0;
    for (let gi = 0; gi < targetSizes.length; gi++) {
      const need = targetSizes[gi];
      for (let k = 0; k < need && idx < names.length; k++) {
        groups[gi].members.push(names[idx++]);
      }
    }

    const last = names[names.length - 1] ?? null;

    this.s.set({
      ...st,
      groups,
      targetSizes,
      queue: [],
      selected: names,
      currentGroup: Math.max(0, groups.length - 1),
      phase: 'complete',
      highlightIndex: -1,
      animating: false,
      postRulePlanned: true,
      lastSelected: last,
      autoPlay: false,
    });
  }

  undo(): void {
    const st = this.s();
    if (st.animating) return;

    let cg = st.currentGroup;
    if (st.groups[cg]?.members.length === 0 && cg > 0) cg = cg - 1;
    const g = st.groups[cg];
    if (!g || g.members.length === 0) return;

    const name = g.members[g.members.length - 1];
    const groups = st.groups.slice();
    groups[cg] = { ...g, members: g.members.slice(0, -1) };

    const selected = st.selected.slice();
    const idxSel = selected.lastIndexOf(name);
    if (idxSel > -1) selected.splice(idxSel, 1);

    const queue = [name, ...st.queue];
    const lastSelected = selected.length ? selected[selected.length - 1] : null;

    this.s.set({
      ...st,
      groups,
      selected,
      queue,
      currentGroup: cg,
      phase: 'prepared',
      highlightIndex: -1,
      lastSelected,
    });
  }

  clearAll(): void {
    this.s.set({
      phase: 'idle',
      inputRaw: '',
      groupSize: 3,
      all: [],
      queue: [],
      groups: [],
      targetSizes: [],
      currentGroup: 0,
      selected: [],
      highlightIndex: -1,
      animating: false,
      remainder: 0,
      postRulePlanned: false,
      lastSelected: null,
      autoPlay: false,
    });
    this.store.clear();
  }

  reshuffle(): void {
    if (this.s().phase === 'idle') return;
    this.prepare();
  }

  copy(format: 'csv' | 'tsv' = 'tsv'): void {
    const lines: string[] = [];
    this.s().groups.forEach((g, i) => {
      lines.push(`Group ${i + 1}`);
      g.members.forEach((m) => lines.push(m));
      lines.push('');
    });
    const text = lines.join('\n');
    navigator.clipboard.writeText(text).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    });
  }

  private patch(
    p: Partial<
      DrawState & {
        remainder: number;
        postRulePlanned: boolean;
        lastSelected: string | null;
        autoPlay: boolean;
      }
    >
  ): void {
    this.s.set({ ...this.s(), ...p });
  }

  private coerceState(raw: unknown): DrawState & {
    remainder: number;
    postRulePlanned: boolean;
    lastSelected: string | null;
    autoPlay: boolean;
  } {
    const d = (raw ?? {}) as any;
    return {
      phase: d?.phase ?? 'idle',
      inputRaw: d?.inputRaw ?? '',
      groupSize: typeof d?.groupSize === 'number' ? d.groupSize : 3,
      all: Array.isArray(d?.all) ? d.all.slice() : [],
      queue: Array.isArray(d?.queue) ? d.queue.slice() : [],
      groups: Array.isArray(d?.groups)
        ? d.groups.map((g: any) => ({
            id: g.id ?? uuid(),
            members: Array.isArray(g.members) ? g.members.slice() : [],
          }))
        : [],
      targetSizes: Array.isArray(d?.targetSizes) ? d.targetSizes.slice() : [],
      currentGroup: typeof d?.currentGroup === 'number' ? d.currentGroup : 0,
      selected: Array.isArray(d?.selected) ? d.selected.slice() : [],
      highlightIndex:
        typeof d?.highlightIndex === 'number' ? d.highlightIndex : -1,
      animating: !!d?.animating,
      remainder: typeof d?.remainder === 'number' ? d.remainder : 0,
      postRulePlanned: !!d?.postRulePlanned,
      lastSelected: typeof d?.lastSelected === 'string' ? d.lastSelected : null,
      autoPlay: !!d?.autoPlay,
    };
  }

  private scrollHighlightIntoView(name: string, smooth: boolean): void {
    if (!name) return;
    const container = this.listEl()?.nativeElement;
    if (!container) return;
    const safe = this.cssEscape(name);
    const item = container.querySelector(
      `li[data-name="${safe}"]`
    ) as HTMLElement | null;
    if (!item) return;

    let top = 0;
    let cur: HTMLElement | null = item;
    while (cur && cur !== container) {
      top += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
    }
    const itemCenter = top + item.offsetHeight / 2;
    const viewCenter = container.scrollTop + container.clientHeight / 2;
    const delta = itemCenter - viewCenter;

    if (Math.abs(delta) > 4) {
      container.scrollTo({
        top: container.scrollTop + delta,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }

  private cssEscape(s: string): string {
    if ((globalThis as any).CSS?.escape)
      return (globalThis as any).CSS.escape(s);
    return s.replace(/["\\]/g, '\\$&');
  }

  groupIndex(g: GroupResult): number {
    return this.s().groups.findIndex((x) => x.id === g.id);
  }

  trackByIndex = (i: number) => i;
  trackById = (_: number, g: GroupResult) => g.id;
}
