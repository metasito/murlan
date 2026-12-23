// tests/native/moteChunkFails.test.tsx — the web's rest air is a chunk of its own: one that fails to
// load costs the air, and the table under it plays on. Jest evaluates no `import()`, so here the
// chunk rejects as an unreachable one does.
import { it, expect, jest } from '@jest/globals';
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ParticleLayer } from '@/components/table/particleLayer.web';

class Crash extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Text testID="crash">crash</Text> : this.props.children;
  }
}

const shared = <T,>(value: T) => ({ value, get: () => value, set() {}, addListener() {}, removeListener() {}, modify() {} });

it('a mote chunk that fails to load leaves the table standing', async () => {
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => context }) },
  });
  const caught = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const props = { rig: { lamp: shared({ level: 1 }), now: () => 0, sx: 1, sy: 1 }, landing: shared({ n: 0 }) };
    const view = await render(
      <Crash>
        <Text testID="table">table</Text>
        <ParticleLayer {...(props as unknown as React.ComponentProps<typeof ParticleLayer>)} />
      </Crash>
    );
    await waitFor(() => expect(caught.mock.calls.flat().some((said) => /import/.test(String(said)))).toBe(true));
    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.queryByTestId('table')).not.toBeNull();
  } finally {
    caught.mockRestore();
    if (had) Object.defineProperty(globalThis, 'document', had);
    else delete (globalThis as { document?: unknown }).document;
  }
});
