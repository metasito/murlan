// The streamed loops through the real `MusicHost`, under the app's own providers: the mock `<Audio>` behaves as the
// library's does where the engine depends on it (lib/device/audioEngine.ts).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppProviders } from '@/context/AppProviders';
import { backgroundMusic, resetFeedback, setMusicVolume, startFeedback } from '@/lib/device/feedback';
import { t } from '@/lib/i18n';
import { api, bootFeedback, fileOf, settle, sounding } from './helpers/feedback';

// The crash screen's way out navigates, and there is no navigator here.
jest.mock('expo-router', () => ({ router: { dismissTo: jest.fn() } }));

let crash = false;
function Screen() {
  if (crash) throw new Error('a screen that fails to render');
  return <Text>up</Text>;
}

const app = () => (
  <AppProviders>
    <Screen />
  </AppProviders>
);

// SafeAreaProvider renders nothing until the native side reports the window's insets, as a device does.
async function mount() {
  const view = await render(app());
  await fireEvent(view.container.queryAll((n) => n.type === 'RNCSafeAreaProvider')[0], 'insetsChange', {
    nativeEvent: { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } },
  });
  return view;
}

async function play(track: 'menu' | 'hand'): Promise<void> {
  await act(async () => backgroundMusic(track));
  await settle(1000);
}

describe('the music host', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    crash = false;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  // First in the file: the engine starts once per module registry.
  it('music asked for while audio is still starting begins once it has', async () => {
    let release!: () => void;
    api().holdDecode = new Promise<void>((resolve) => (release = resolve));
    resetFeedback();
    const r = await mount();
    const started = startFeedback();
    await settle(0);
    await play('menu');
    release();
    await started;
    await settle(1000);
    expect(sounding().map(fileOf)).toEqual(['menu']);
    await r.unmount();
  });

  describe('once audio has started', () => {
    beforeEach(async () => {
      await bootFeedback({ host: false });
      // The engine outlives a test: nothing may be left playing from the one before.
      await act(async () => setMusicVolume(0));
      await settle(1000);
      resetFeedback();
    });

    it('plays the loop asked for, and never lets one connect itself to the speaker', async () => {
      const r = await mount();
      for (const track of ['menu', 'hand', 'menu'] as const) await play(track);
      expect(sounding().map(fileOf)).toEqual(['menu']);
      expect(api().speaker).toEqual([]);
      await r.unmount();
    });

    it('a file that cannot be opened leaves the loop playing, and is opened again the next time', async () => {
      const r = await mount();
      await play('menu');
      api().failOpen = true;
      await play('hand');
      expect(sounding().map(fileOf)).toEqual(['menu']);
      api().failOpen = false;
      await play('hand');
      expect(sounding().map(fileOf)).toEqual(['hand']);
      await r.unmount();
    });

    it('the loop plays on through a crash screen and the retry', async () => {
      const r = await mount();
      await play('menu');
      crash = true;
      await r.rerender(app());
      await settle(100);
      expect(sounding().map(fileOf)).toEqual(['menu']);
      crash = false;
      await fireEvent.press(r.getByRole('button', { name: t('common.backToMenu') }));
      await settle(100);
      expect(r.getByText('up')).toBeTruthy();
      expect(sounding().map(fileOf)).toEqual(['menu']);
      await r.unmount();
    });
  });
});
