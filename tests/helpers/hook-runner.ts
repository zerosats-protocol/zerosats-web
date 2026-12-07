// A minimal stand-in for preact/hooks, for unit tests that run a hook without a DOM: each render() calls the hook,
// keeps its state and refs by call order, and runs the effects whose dependencies changed. Use it from a vi.mock
// factory: vi.mock('preact/hooks', async () => (await import('./helpers/hook-runner')).hookRunner.hooks).
type Effect = () => void | (() => void);

function createHookRunner() {
  let slots: unknown[] = [];
  let effectDeps: (readonly unknown[] | undefined)[] = [];
  let cleanups: ((() => void) | undefined)[] = [];
  let pending: (() => void)[] = [];
  let index = 0;
  const changed = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) => !previous
    || !next || previous.length !== next.length || previous.some((value, at) => !Object.is(value, next[at]));
  const resolve = (value: unknown, previous?: unknown) => (
    typeof value === 'function' ? (value as (previous: unknown) => unknown)(previous) : value);
  const hooks = {
    useState(initial: unknown) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = resolve(initial);
      return [slots[slot], (next: unknown) => { slots[slot] = resolve(next, slots[slot]); }];
    },
    useRef(initial: unknown) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = { current: initial };
      return slots[slot];
    },
    useEffect(effect: Effect, deps?: readonly unknown[]) {
      const slot = index++;
      if (!changed(effectDeps[slot], deps)) return;
      effectDeps[slot] = deps;
      pending.push(() => {
        cleanups[slot]?.();
        cleanups[slot] = effect() ?? undefined;
      });
    },
  };
  return {
    hooks,
    render<T>(hook: () => T): T {
      index = 0;
      const result = hook();
      pending.splice(0).forEach((run) => run());
      return result;
    },
    unmount() {
      cleanups.forEach((cleanup) => cleanup?.());
      slots = [];
      effectDeps = [];
      cleanups = [];
      pending = [];
      index = 0;
    },
  };
}

export const hookRunner = createHookRunner();
