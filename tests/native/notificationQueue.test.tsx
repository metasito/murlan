// tests/native/notificationQueue.test.tsx — a flaky link must not stack banners.
import { describe, it, expect, jest } from '@jest/globals';
import { Reading } from '@/lib/theme';
import React, { useEffect } from 'react';
import { act, render } from '@testing-library/react-native';

import { moveApp } from './helpers/appState';
import {
  NOTIFICATION_QUEUE_MAX,
  NotificationProvider,
  useBanner,
  useNotification,
  useTableNotice,
  type NotificationData,
} from '@/context/NotificationContext';

const probe: { current?: ReturnType<typeof useNotification> & ReturnType<typeof useBanner> } = {};
function Probe() {
  const value = { ...useNotification(), ...useBanner() };
  useEffect(() => {
    probe.current = value;
  });
  return null;
}
const ctx = () => probe.current!;

const note = (message: string): NotificationData => ({ type: 'connection', title: 'Link', message });

async function drain(): Promise<string[]> {
  const seen: string[] = [];
  for (let shown = ctx().notification; shown; shown = ctx().notification) {
    seen.push(shown.message);
    await act(async () => ctx().dismissNotification());
  }
  return seen;
}

describe('the notification queue', () => {
  it('drops a notification identical to one already queued', async () => {
    const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
    await act(async () => {
      ctx().showNotification(note('not delivered'));
      ctx().showNotification(note('not delivered'));
      ctx().showNotification(note('other'));
      ctx().showNotification(note('not delivered'));
    });
    expect(await drain()).toEqual(['not delivered', 'other']);
    await view.unmount();
  });

  it('withdraws a notification, shown or waiting, and only that one', async () => {
    const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
    const shown = note('shown');
    const waiting = note('waiting');
    await act(async () => {
      ctx().showNotification(shown);
      ctx().showNotification(waiting);
      ctx().showNotification(note('kept'));
    });
    await act(async () => {
      ctx().withdrawNotification(waiting);
      ctx().withdrawNotification(shown);
      ctx().withdrawNotification(note('kept'));
    });
    expect(await drain()).toEqual(['kept']);
    await view.unmount();
  });

  it('never trims a waiting sticky notification', async () => {
    const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
    const sent = Array.from({ length: NOTIFICATION_QUEUE_MAX + 2 }, (_, i) => `m${i}`);
    await act(async () => {
      ctx().showNotification(note('shown'));
      ctx().showNotification({ ...note('sticky'), sticky: true });
      sent.forEach((m) => ctx().showNotification(note(m)));
    });
    expect(await drain()).toContain('sticky');
    await view.unmount();
  });

  it('keeps a sticky one on screen for a notice of reading, then shows a later banner ahead of it, which comes back after it', async () => {
    jest.useFakeTimers();
    try {
      const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
      await act(async () => ctx().showNotification({ ...note('sticky'), sticky: true }));
      await act(async () => ctx().showNotification(note('later')));
      await act(async () => jest.advanceTimersByTime(Reading.notice - 1));
      expect(ctx().notification?.message).toBe('sticky');
      await act(async () => jest.advanceTimersByTime(1));
      expect(ctx().notification?.message).toBe('later');
      expect(await drain()).toEqual(['later', 'sticky']);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows a later banner ahead of a sticky one still waiting', async () => {
    const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
    await act(async () => {
      ctx().showNotification(note('shown'));
      ctx().showNotification({ ...note('sticky'), sticky: true });
      ctx().showNotification(note('later'));
    });
    expect(await drain()).toEqual(['shown', 'later', 'sticky']);
    await view.unmount();
  });

  it('keeps the banner on screen and the newest behind it once full', async () => {
    const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
    const sent = Array.from({ length: NOTIFICATION_QUEUE_MAX + 4 }, (_, i) => `m${i}`);
    await act(async () => sent.forEach((m) => ctx().showNotification(note(m))));
    expect(await drain()).toEqual([sent[0], ...sent.slice(sent.length - NOTIFICATION_QUEUE_MAX + 1)]);
    await view.unmount();
  });

  // A queued banner's onPress acts for the account that was signed in when it came.
  it.each([
    ['signing out', undefined],
    ['switching account', 'u2'],
  ])('is emptied by %s', async (_, next) => {
    const tree = (accountId: string | undefined) => (
      <NotificationProvider accountId={accountId}><Probe /></NotificationProvider>
    );
    const view = await render(tree('u1'));
    await act(async () => ['a', 'b', 'c'].forEach((m) => ctx().showNotification(note(m))));
    expect(ctx().notification?.message).toBe('a');

    await view.rerender(tree(next));

    expect(ctx().notification).toBeNull();
    expect(await drain()).toEqual([]);
    await view.unmount();
  });
});

describe('a notification for the table', () => {
  const table: { notice?: NotificationData | null } = {};
  function Table({ inView }: { inView: boolean }) {
    const { notice } = useTableNotice(inView);
    useEffect(() => {
      table.notice = notice;
    });
    return null;
  }

  it('goes to the banner when the table goes before it took it', async () => {
    const at = (inView: boolean) => <NotificationProvider><Probe /><Table inView={inView} /></NotificationProvider>;
    const view = await render(at(true));
    await act(async () => ctx().showNotification(note('rejoin refused')));
    expect(table.notice?.message).toBe('rejoin refused');
    expect(ctx().notification).toBeNull();

    await view.rerender(at(false));
    expect(table.notice).toBeNull();
    expect(await drain()).toEqual(['rejoin refused']);
    await view.unmount();
  });

  it('leaves the banner once the table takes it', async () => {
    function Taking() {
      const { notice, take } = useTableNotice(true);
      useEffect(() => {
        if (notice) take(notice);
      }, [notice, take]);
      return null;
    }
    const view = await render(<NotificationProvider><Probe /><Taking /></NotificationProvider>);
    await act(async () => ctx().showNotification(note('auto-passed')));
    await view.rerender(<NotificationProvider><Probe /></NotificationProvider>);
    expect(ctx().notification).toBeNull();
    await view.unmount();
  });
});

describe('a notification nobody could see', () => {
  it('is dropped on the way back once its reading time has passed, unless it can be acted on', async () => {
    jest.useFakeTimers();
    try {
      const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
      await act(async () => ctx().showNotification({ ...note('on screen'), duration: 4000 }));
      await moveApp('background');
      await act(async () => {
        ctx().showNotification({ ...note('invite'), type: 'game_invite', onPress: () => {} });
      });
      await act(async () => jest.advanceTimersByTime(5000));
      await act(async () => ctx().showNotification({ ...note('just now'), duration: 4000 }));
      await act(async () => jest.advanceTimersByTime(1000));
      await moveApp('active');
      expect((await drain()).sort()).toEqual(['invite', 'just now']);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is kept over an absence shorter than its reading time', async () => {
    jest.useFakeTimers();
    try {
      const view = await render(<NotificationProvider><Probe /></NotificationProvider>);
      await act(async () => ctx().showNotification({ ...note('on screen'), duration: 4000 }));
      await moveApp('background');
      await act(async () => jest.advanceTimersByTime(3000));
      await moveApp('active');
      expect(await drain()).toEqual(['on screen']);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
