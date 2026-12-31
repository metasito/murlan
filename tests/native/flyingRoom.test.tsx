// tests/native/flyingRoom.test.tsx — home's copy of a room takes a press once its keys have arrived, and not on their way.
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CAMERA_MS, type Flight } from '@/components/parts/camera';
import { FlyingRoom } from '@/components/rooms/FlyingRoom';
import { WAYS_TO_PLAY } from '@/components/homeMenuModel';
import { t } from '@/lib/i18n';
import { renderApp } from './harness/renderApp';

const METRICS = { frame: { x: 0, y: 0, width: 874, height: 402 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
/** On its way in the room is behind its veil, and a finger falls there all the same. */
const hidden = { includeHiddenElements: true };
const noop = () => {};

it.each(WAYS_TO_PLAY)('%s: the second tap of two on home starts nothing, and a tap on the key that stands does', async (mode) => {
  const clock = makeMutable(0);
  const flight: Flight = { clock, heading: makeMutable<1 | -1>(1), to: makeMutable<'room' | 'table' | 'page'>('room') };
  const onStart = jest.fn();
  const onBack = jest.fn();
  await renderApp(
    <SafeAreaProvider initialMetrics={METRICS}>
      <FlyingRoom mode={mode} flight={flight} shown leaving={false} was={{ text: 'Play', size: 18, lines: 1 }} onDraft={noop} onStart={onStart} onBack={onBack} />
    </SafeAreaProvider>
  );
  const at = (ms: number) => act(async () => { clock.set(ms); await new Promise((done) => setTimeout(done, 50)); });
  const press = async () => {
    for (const key of screen.getAllByRole('button', hidden)) if (key.props.accessibilityLabel !== t('common.back')) await fireEvent.press(key);
    await fireEvent.press(screen.getByLabelText(t('common.back'), hidden));
  };

  await at(CAMERA_MS.in / 2);
  // Else a swipe on the way would turn home's cards behind the room.
  expect(screen.getByTestId('flying-room', hidden).props.pointerEvents).toBe('auto');
  await press();
  expect(onStart).not.toHaveBeenCalled();
  expect(onBack).not.toHaveBeenCalled();

  await at(CAMERA_MS.in);
  await press();
  expect(onStart).toHaveBeenCalledTimes(1);
  expect(onBack).toHaveBeenCalledTimes(1);
});
