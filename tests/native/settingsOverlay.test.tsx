// tests/native/settingsOverlay.test.tsx — the settings: what each switch changes in the game, the body that
// scrolls (UI-01), a bug report, and leaving the account.
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { DeviceEventEmitter, Platform, StyleSheet, Text } from 'react-native';

// Hoisted above the factory below, which is why it carries the `mock` prefix
// jest requires for an out-of-scope reference.
const mockPush = jest.fn<(...to: unknown[]) => void>();
const mockBack = jest.fn();
/** Who answers the system's Back, the last first. */
const mockSystemBack: (() => void)[] = [];
jest.mock('@/lib/useBackGuard', () => ({
  ...jest.requireActual<object>('@/lib/useBackGuard'),
  useSystemBack: (active: boolean, onBack: () => void) => {
    const { useEffect } = jest.requireActual<typeof React>('react');
    useEffect(() => {
      if (!active) return;
      mockSystemBack.push(onBack);
      return () => void mockSystemBack.splice(mockSystemBack.indexOf(onBack), 1);
    }, [active, onBack]);
  },
}));
jest.mock('expo-router', () => ({
  router: { push: (...to: unknown[]) => mockPush(...to), back: () => mockBack(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  // The bug-report control sends the route it was opened from.
  usePathname: () => '/lobby',
}));

import { ModalBanner } from '@/components/ModalBanner';
import { SettingsModal } from '@/components/SettingsModal';
import { useBanner, useNotification } from '@/context/NotificationContext';
import { useScreenShakeEnabled } from '@/lib/screenShake';
import { setMotionPreference, setReduceFlashes, useReduceFlashes } from '@/lib/accessibility';
import { useSuitColors } from '@/components/CardView';
import { useTableChoices } from '@/context/SettingsContext';
import { offlineTurnSeconds } from '@/lib/game/turnSchedule';
import { en as locale } from '@/locales/en';
import { Colors } from '@/lib/theme';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { httpRequests, route, unreachable } from './mocks/http';

const sentTo = (method: string, path: string) =>
  httpRequests().filter((r) => r.method === method && r.path === path);
const bugReports = () => sentTo('POST', '/api/bug-reports').map((r) => r.body);
const logouts = () => sentTo('POST', '/api/auth/logout').length;

let notify: ReturnType<typeof useNotification> & ReturnType<typeof useBanner>;

function Probe() {
  notify = { ...useNotification(), ...useBanner() };
  return (
    <>
      <Text>{`shake:${useScreenShakeEnabled()}`}</Text>
      <Text>{`clock:${useTableChoices().offlineClock}`}</Text>
      <Text>{`clubs:${useSuitColors().clubs}`}</Text>
      <Text>{`flashes:${useReduceFlashes()}`}</Text>
    </>
  );
}

const openHelp = () => fireEvent.press(screen.getByLabelText(locale['settings.viewHelp']));
const openAccount = () => fireEvent.press(screen.getByLabelText(locale['settings.viewAccount']));

async function mount(id = 'u1') {
  await setWindow({ width: 568, height: 320 });
  return renderApp(
    <>
      <Probe />
      <SettingsModal />
      <ModalBanner />
    </>,
    { user: { id, username: 'Ana' } }
  );
}

describe('the settings', () => {
  it('its screen-shake switch turns the table shake off', async () => {
    const view = await mount();
    expect(screen.getByText('shake:true')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['settings.screenShakeA11yLabel']));
    expect(screen.getByText('shake:false')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['settings.screenShakeA11yLabel']));
    await view.unmount();
  });

  it('its reduce-flashes switch holds flashes back on its own', async () => {
    setMotionPreference('off');
    setReduceFlashes(false);
    const view = await mount();
    expect(screen.getByText('flashes:false')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['settings.reduceFlashes']));
    expect(screen.getByText('flashes:true')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['settings.reduceFlashes']));
    expect(screen.getByText('flashes:false')).toBeTruthy();
    setMotionPreference('system');
    await view.unmount();
  });

  it('its four-colour suits switch is off by default and turns the clubs green', async () => {
    const view = await mount();
    expect(screen.getByText(`clubs:${Colors.club}`)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(locale['settings.fourColourSuits']));
    expect(screen.getByText(`clubs:${Colors.clubGreen}`)).toBeTruthy();
    await view.unmount();
  });

  it('its turn clock chips set the offline table clock, the timed ones naming their seconds', async () => {
    const view = await mount();
    expect(screen.getByText('clock:standard')).toBeTruthy();
    const timed = (label: string, clock: 'standard' | 'relaxed') =>
      `${label}, ${locale['settings.turnClockSeconds'].replace('{{seconds}}', String(offlineTurnSeconds(clock)))}`;
    await fireEvent.press(screen.getByLabelText(timed(locale['settings.turnClockRelaxed'], 'relaxed')));
    expect(screen.getByText('clock:relaxed')).toBeTruthy();
    await fireEvent.press(within(screen.getByLabelText(locale['settings.turnClockA11yLabel'])).getByLabelText(locale['settings.turnClockOff']));
    expect(screen.getByText('clock:off')).toBeTruthy();
    await view.unmount();

    const next = await mount();
    expect(await screen.findByText('clock:off')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(timed(locale['settings.turnClockStandard'], 'standard')));
    expect(screen.getByText('clock:standard')).toBeTruthy();
    await next.unmount();
  });

  it('puts the delete-account control inside a scroll view', async () => {
    const view = await mount();
    await openAccount();
    const body = screen.getByTestId('settings-scroll');
    expect(
      within(body).getByLabelText(locale['settings.deleteAccount'])
    ).toBeTruthy();
    await view.unmount();
  });

  // Two banners read one queue; a dismissal from either must drop one entry.
  it('drops a notification once when both banners dismiss it', async () => {
    const view = await mount();
    await act(async () => {
      notify.showNotification({ type: 'game_info', title: 'A', message: 'primo' });
      notify.showNotification({ type: 'game_info', title: 'B', message: 'secondo' });
    });
    await act(async () => {
      notify.dismissNotification();
      notify.dismissNotification();
    });
    expect(notify.notification?.message).toBe('secondo');
    await view.unmount();
  });

  // The control's own round trip: open, type, send, and both outcomes of
  // what the server does with it.
  describe('reporting a bug', () => {
    it('gives the words the page, and what is over the keyboard while that is up', async () => {
      const view = await mount();
      await setWindow({ width: 844, height: 390, fontScale: 1 });
      await openHelp();
      await fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
      const field = () => StyleSheet.flatten(screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']).props.style);
      expect(field()).toMatchObject({ flexGrow: 1, height: undefined });
      await act(async () => DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { height: 200 } }));
      expect(field().flexGrow).toBeUndefined();
      expect(field().height).toBeGreaterThan(0);
      await view.unmount();
    });

    it('sends the reporter\'s own context and nothing about the table', async () => {
      route('POST', '/api/bug-reports', { body: { ok: true } });
      const view = await mount();
      await openHelp();

      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
      });
      await act(async () => {
        fireEvent.changeText(
          screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']),
          'the cards went weird'
        );
      });
      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.reportBugSend']));
      });

      // appVersion is read from Constants.expoConfig?.version, which the
      // jest-expo preset's own mock does not populate — undefined here, not
      // a value this test controls or should pin beyond that.
      expect(bugReports()).toEqual([
        {
          description: 'the cards went weird',
          screen: '/lobby',
          appVersion: undefined,
          platform: Platform.OS,
          locale: 'en',
        },
      ]);
      expect(
        screen.getByText(locale['settings.reportBugSentBody'], { includeHiddenElements: true })
      ).toBeTruthy();
      // The form closes on success.
      expect(
        screen.queryByLabelText(locale['settings.reportBugFieldA11yLabel'])
      ).toBeNull();
      await view.unmount();
    });

    it('leaves the form open and the text intact when the send fails', async () => {
      route('POST', '/api/bug-reports', unreachable);
      const view = await mount();
      await openHelp();

      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
      });
      await act(async () => {
        fireEvent.changeText(
          screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']),
          'stuck on the exchange screen'
        );
      });
      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.reportBugSend']));
      });

      expect(
        screen.getByText(locale['settings.reportBugFailedBody'], { includeHiddenElements: true })
      ).toBeTruthy();
      // Not cleared: a player who lost their draft to a failed send has no
      // reason to trust send again.
      expect(
        screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']).props.value
      ).toBe('stuck on the exchange screen');
      // And re-enabled, not left stuck on "Sending…" forever.
      expect(screen.getByLabelText(locale['settings.reportBugSend'])).toBeEnabled();
      // The draft outlives the page, so the next test would open on it.
      await fireEvent.changeText(screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']), '');
      await view.unmount();
    });

    it('is put away by Back and by a press beside it, with what was written kept', async () => {
      const view = await mount();
      await openHelp();
      const open = () => fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
      const field = () => screen.queryByLabelText(locale['settings.reportBugFieldA11yLabel']);
      await open();
      await fireEvent.changeText(field()!, 'half a sentence');
      const besides = () => view.container.queryAll(({ props }) => props.style === StyleSheet.absoluteFill && !!props.onResponderRelease);
      const ways = [...besides().map((_, i) => () => besides()[i]!.props.onResponderRelease()), () => mockSystemBack.at(-1)!()];
      expect(ways.length).toBeGreaterThan(2);
      for (const goBack of ways) {
        await act(async () => goBack());
        expect(field()).toBeNull();
        expect(mockSystemBack).toEqual([]);
        await open();
        expect(field()!.props.value).toBe('half a sentence');
      }
      expect(mockBack).not.toHaveBeenCalled();
      await fireEvent.changeText(field()!, '');
      await view.unmount();
    });

    it('keeps what was written when the page itself is left, and from the next account', async () => {
      const report = async () => {
        await openHelp();
        await fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
        return screen.getByLabelText(locale['settings.reportBugFieldA11yLabel']);
      };
      let view = await mount();
      await fireEvent.changeText(await report(), 'half a sentence');
      await view.unmount();

      view = await mount();
      expect((await report()).props.value).toBe('half a sentence');
      await view.unmount();

      view = await mount('u2');
      expect((await report()).props.value).toBe('');
      await view.unmount();

      view = await mount();
      await fireEvent.changeText(await report(), '');
      await view.unmount();
    });

    it('refuses to send an empty report', async () => {
      const view = await mount();
      await openHelp();

      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.reportBug']));
      });

      expect(screen.getByLabelText(locale['settings.reportBugSend'])).toBeDisabled();
      expect(bugReports()).toEqual([]);
      await view.unmount();
    });
  });

  // Leaving is one of two account controls that sit together, and the pair has
  // to stay told apart: one is reversible and the other is not.
  describe('logging out', () => {
    beforeEach(() => {
      route('POST', '/api/auth/logout', { body: { ok: true } });
      mockPush.mockReset();
    });

    async function pressLogout() {
      await act(async () => {
        fireEvent.press(screen.getByLabelText(locale['settings.logoutA11yLabel']));
      });
    }

    it('asks before it goes', async () => {
      const view = await mount();
      await openAccount();
      await pressLogout();

      expect(
        screen.getByText(locale['settings.logoutConfirmBody'], { includeHiddenElements: true })
      ).toBeTruthy();
      expect(logouts()).toBe(0);
      await view.unmount();
    });

    it('lands on the auth screen once confirmed', async () => {
      const view = await mount();
      await openAccount();
      await pressLogout();
      await act(async () => {
        fireEvent.press(screen.getByTestId('confirm-accept', { includeHiddenElements: true }));
      });

      expect(logouts()).toBe(1);
      expect(mockPush).toHaveBeenCalledWith('/auth', { inTransition: true });
      await view.unmount();
    });

    it('cancelling leaves the session alone', async () => {
      const view = await mount();
      await openAccount();
      await pressLogout();
      await act(async () => {
        fireEvent.press(screen.getByTestId('confirm-cancel', { includeHiddenElements: true }));
      });

      expect(logouts()).toBe(0);
      expect(mockPush).not.toHaveBeenCalled();
      await view.unmount();
    });

    // `logout` posts to the server before it clears anything locally, so a
    // failed post leaves the player signed in — and being told that is the
    // difference between a slow button and a dead one.
    it('says so when the server cannot be reached, and stays put', async () => {
      route('POST', '/api/auth/logout', unreachable);
      const view = await mount();
      await openAccount();
      await pressLogout();
      await act(async () => {
        fireEvent.press(screen.getByTestId('confirm-accept', { includeHiddenElements: true }));
      });

      expect(
        screen.getByText(locale['settings.logoutFailedBody'], { includeHiddenElements: true })
      ).toBeTruthy();
      expect(mockPush).not.toHaveBeenCalled();
      await view.unmount();
    });

    it('each account control is one node, and only one of them alarms', async () => {
      const view = await mount();
      await openAccount();

      for (const label of [
        locale['settings.logoutA11yLabel'],
        locale['settings.deleteAccount'],
      ]) {
        expect(screen.queryAllByLabelText(label, { includeHiddenElements: false })).toHaveLength(1);
      }
      // The visible words are hidden behind their own control's label, or a
      // screen reader announces each row twice.
      for (const word of [locale['settings.logout'], locale['settings.deleteAccount']]) {
        expect(screen.queryAllByText(word, { includeHiddenElements: false })).toHaveLength(0);
      }

      const colourOf = (label: string, word: string) => {
        const text = within(screen.getByLabelText(label)).getByText(word, {
          includeHiddenElements: true,
        });
        return (StyleSheet.flatten(text.props.style) as { color?: string }).color;
      };
      expect(colourOf(locale['settings.logoutA11yLabel'], locale['settings.logout'])).toBe(
        Colors.text
      );
      expect(
        colourOf(locale['settings.deleteAccount'], locale['settings.deleteAccount'])
      ).toBe(Colors.dangerDim);
      await view.unmount();
    });
  });
});
