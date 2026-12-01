// tests/native/phrases.test.tsx — a ready-made phrase: worded by the reader, spoken once, picked from
// the reactions' tray, and carried as its key.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { FloatingReactions, ReactionPanel } from '@/components/ReactionLayer';
import { tableLayout } from '@/components/tableLayout';
import { useOnlineTable } from '@/context/onlineGameHooks';
import { setLocale } from '@/lib/i18n';
import { clearReactions, PHRASE_TTL_MS, pushReaction, readReactions } from '@/lib/reactions';
import { Reading } from '@/lib/tokens';
import { translate } from '@/shared/i18n';
import { PHRASES, REACTIONS } from '@/shared/reactions';
import { renderApp } from './harness/renderApp';

jest.mock('@/lib/localeCatalogs', () => require('./harness/localeCatalogs'));

const LAYOUT = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
const NOBODY: ReadonlySet<string> = new Set();
const layer = <FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} layout={LAYOUT} stage="play" watching={false} />;
const words = (key: (typeof PHRASES)[number], locale: 'en' | 'it' | 'sq' = 'en') => translate(locale, `reactionLayer.phrase.${key}`);
const spoken = () => screen.queryAllByTestId('phrase-status').map((node) => node.props.accessibilityLabel);
const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(async () => {
  jest.useFakeTimers();
  await act(async () => setLocale('en'));
});
afterEach(async () => {
  await act(async () => clearReactions());
  await act(async () => setLocale('en'));
  jest.useRealTimers();
});

describe('a phrase on the felt', () => {
  it.each(['en', 'it', 'sq'] as const)("is worded in the reader's language: %s", async (locale) => {
    await act(async () => setLocale(locale));
    await render(layer);
    await act(async () => pushReaction({ phrase: 'wellPlayed', username: 'Ana', fromSeat: 1, userId: 'u1' }));
    expect(screen.getByText(words('wellPlayed', locale), { includeHiddenElements: true })).toBeTruthy();
  });

  it('is spoken once, from a region that was empty when it mounted', async () => {
    await render(layer);
    await act(async () => pushReaction({ phrase: 'wellPlayed', username: 'Ana', fromSeat: 1, userId: 'u1' }));
    expect(spoken()).toEqual(['']);
    await advance(0);
    expect(spoken()).toEqual(['Ana: Well played!']);
    expect(screen.queryByText('Well played!')).toBeNull();
    await advance(PHRASE_TTL_MS);
    expect(spoken()).toEqual([]);
    expect(screen.queryByTestId('phrase-from-1', { includeHiddenElements: true })).toBeNull();
  });

  it('is spoken again when the same seat says it again', async () => {
    await render(layer);
    const say = () => act(async () => pushReaction({ phrase: 'thanks', username: 'Ana', fromSeat: 1, userId: 'u1' }));
    await say();
    await advance(0);
    await say();
    expect(spoken()).toEqual(['']);
    await advance(0);
    expect(spoken()).toEqual(['Ana: Thank you!']);
  });
});

describe('the tray', () => {
  const tray = async () => {
    const calls = { select: jest.fn(), say: jest.fn(), close: jest.fn() };
    await render(<ReactionPanel left={0} bottom={0} onSelect={calls.select} onSay={calls.say} onClose={calls.close} />);
    return calls;
  };

  it('offers every emoji and every phrase, and says the one pressed', async () => {
    const { say, select, close } = await tray();
    expect(screen.getAllByRole('button').length).toBe(REACTIONS.length + PHRASES.length);
    for (const key of PHRASES) expect(screen.getByRole('button', { name: words(key) })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: words('goodGame') }));
    expect(say.mock.calls).toEqual([['goodGame']]);
    expect(select).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('leaves on its own after the time an invitation has', async () => {
    const { close } = await tray();
    await advance(Reading.invite - 1);
    expect(close).not.toHaveBeenCalled();
    await advance(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stays for a player walking it by key, and for a screen reader', async () => {
    const byKey = await tray();
    await fireEvent(screen.getByTestId('phrase-hello'), 'focus');
    await advance(Reading.invite * 2);
    expect(byKey.close).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId('phrase-hello'), 'blur');
    await advance(Reading.invite);
    expect(byKey.close).toHaveBeenCalledTimes(1);

    const reader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    const byEar = await tray();
    await advance(Reading.invite * 2);
    expect(reader).toHaveBeenCalled();
    expect(byEar.close).not.toHaveBeenCalled();
    reader.mockRestore();
  });
});

describe('a phrase on the wire', () => {
  const online = async () => {
    let table!: ReturnType<typeof useOnlineTable>;
    function Table() {
      const value = useOnlineTable();
      React.useEffect(() => {
        table = value;
      }, [value]);
      return layer;
    }
    const view = await renderApp(<Table />, { user: { id: 'alice', username: 'Alice' }, online: true, connected: true });
    return { view, table: () => table };
  };

  it('leaves as its key, with none of its words', async () => {
    const { view, table } = await online();
    await act(async () => table().sendPhrase('oneMore'));
    expect(view.socket().sent.filter((m) => m.event === 'game:phrase')).toEqual([{ event: 'game:phrase', args: [{ phrase: 'oneMore', intentId: expect.any(String) }] }]);
    await view.unmount();
  });

  it('is shown when this app knows it, and dropped when only a newer server does', async () => {
    const { view } = await online();
    await view.socket().deliver('game:phrase', { phrase: 'aPhraseFromNextYear', fromSeat: 1, userId: 'ana', username: 'Ana' });
    expect(readReactions()).toEqual([]);
    await view.socket().deliver('game:phrase', { phrase: 'hello', fromSeat: 1, userId: 'ana', username: 'Ana' });
    expect(readReactions()).toMatchObject([{ phrase: 'hello', fromSeat: 1, userId: 'ana', username: 'Ana' }]);
    await view.unmount();
  });
});
