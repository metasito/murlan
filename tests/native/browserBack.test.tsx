// tests/native/browserBack.test.tsx — while the guard is on, the browser's back
// never reaches the listeners added after it (expo-router's useLinking among
// them), the URL goes forward again, and that forward is not taken for a second
// back. Only tests/e2e/online.spec.ts runs a real popstate through useLinking.
import { describe, it, expect, beforeAll, beforeEach, afterAll, jest } from '@jest/globals';
import React from 'react';
import { Platform } from 'react-native';
import { render } from '@testing-library/react-native';

type Guard = typeof import('@/lib/browserBack');

const web = globalThis as unknown as Record<string, unknown>;
const KEYS = ['history', 'addEventListener'] as const;
let saved: (readonly [string, boolean, unknown])[];
let listeners: ((e: Event) => void)[];
let forward: jest.Mock;
let guard: Guard;
let routerGo: (delta: number) => void;
const go = jest.fn();

function pop(): { stopped: boolean; reachedLater: boolean } {
  let stopped = false;
  const event = { stopImmediatePropagation: () => (stopped = true) } as unknown as Event;
  let reachedLater = false;
  for (const [i, fn] of listeners.entries()) {
    if (stopped) break;
    fn(event);
    if (i > 0) reachedLater = true;
  }
  return { stopped, reachedLater };
}

function Screen({ active, onBack }: { active: boolean; onBack: () => void }) {
  guard.useBrowserBackGuard(active, onBack);
  return null;
}

beforeAll(() => {
  saved = KEYS.map((k) => [k, k in web, web[k]] as const);
  listeners = [];
  web.addEventListener = (type: string, fn: (e: Event) => void) => {
    if (type === 'popstate') listeners.push(fn);
  };
  web.history = { go };
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  guard = require('@/lib/browserBack') as Guard;
  os.restore();
  routerGo = (web.history as { go: (delta: number) => void }).go;
  listeners.push(jest.fn());
});

beforeEach(() => {
  forward = jest.fn();
  web.history = { forward };
});

afterAll(() => {
  for (const [k, had, v] of saved) {
    if (had) web[k] = v;
    else delete web[k];
  }
});

describe("the browser's back under the guard", () => {
  it('is taken before any later listener, goes forward again, and asks once it is there', async () => {
    const onBack = jest.fn();
    const view = await render(<Screen active onBack={onBack} />);

    expect(pop()).toEqual({ stopped: true, reachedLater: false });
    expect(forward).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();

    expect(pop()).toEqual({ stopped: true, reachedLater: false });
    expect(forward).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);

    expect(pop().stopped).toBe(true);
    expect(forward).toHaveBeenCalledTimes(2);
    await view.unmount();
    // The screen went meanwhile: the way forward is still not the router's to read.
    expect(pop()).toEqual({ stopped: true, reachedLater: false });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('passes back through to the router while off, and once the screen is gone', async () => {
    const onBack = jest.fn();
    const view = await render(<Screen active={false} onBack={onBack} />);
    expect(pop()).toEqual({ stopped: false, reachedLater: true });

    await view.rerender(<Screen active onBack={onBack} />);
    await view.unmount();
    expect(pop()).toEqual({ stopped: false, reachedLater: true });
    expect(forward).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('goes back to the page below once the one over it is gone', async () => {
    const [below, over] = [jest.fn(), jest.fn()];
    const under = await render(<Screen active onBack={below} />);
    const page = await render(<Screen active onBack={over} />);
    pop();
    pop();
    expect([below, over].map((f) => f.mock.calls.length)).toEqual([0, 1]);

    await page.unmount();
    pop();
    pop();
    expect([below, over].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    await under.unmount();
  });

  it("lets the router's own step back through to the page below, once", async () => {
    const onBack = jest.fn();
    const under = await render(<Screen active onBack={onBack} />);
    routerGo(-1);
    expect(go).toHaveBeenCalledWith(-1);
    expect(pop()).toEqual({ stopped: false, reachedLater: true });
    expect(onBack).not.toHaveBeenCalled();
    pop();
    pop();
    expect(onBack).toHaveBeenCalledTimes(1);
    await under.unmount();
  });

  it('asks at the next back again when the way forward never lands', async () => {
    const onBack = jest.fn();
    const under = await render(<Screen active onBack={onBack} />);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    pop(); // the browser's own Forward: there is nothing further on to go to
    clock.mockReturnValue(1_001_000);
    pop();
    expect(onBack).not.toHaveBeenCalled();
    pop();
    expect(onBack).toHaveBeenCalledTimes(1);
    clock.mockRestore();
    await under.unmount();
  });
});
