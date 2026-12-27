// tests/native/onlineStatusRow.test.tsx — the online lobby says in words that it is not
// connected yet, and takes the words away once it is: there is no state told by colour alone
// (#130). See tests/native/visibilityHelpers.ts.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { screen } from '@testing-library/react-native';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';

import { expectVisible } from './visibilityHelpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }));

import OnlineLobbyScreen from '@/app/(online)/index';


/** `id` apart per test: an account's socket outlives the render, connected or not. */
const mount = async (id: string, connected: boolean) => {
  await setWindow({ width: 390, height: 844 });
  return renderApp(<OnlineLobbyScreen />, { user: { id, username: 'Ana' }, online: true, connected });
};

describe('the online lobby connection status', () => {
  it('says nothing about a connection that stands', async () => {
    const r = await mount('u1', true);
    expect(screen.queryByText('Connecting…')).toBeNull();
    await r.unmount();
  });

  it('names the connecting state, actually visible, and says it aloud', async () => {
    const r = await mount('u2', false);
    const said = screen.getAllByText('Connecting…', { includeHiddenElements: true });
    const drawn = said.filter((node) => !node.props.accessibilityLiveRegion);
    expect([said.length, drawn.length]).toEqual([2, 1]);
    // The drawn words are kept from the screen reader, which the matcher counts as unseen: what they stand on answers for them.
    expectVisible(drawn[0].parent!, 'Connecting…');
    await r.unmount();
  });
});
