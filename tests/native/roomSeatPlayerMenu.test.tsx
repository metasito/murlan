// tests/native/roomSeatPlayerMenu.test.tsx — a stranger met in the room can be reported or blocked
// from their seat; the viewer's own seat and a bot's offer nothing.
import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { RoomSeatList } from '@/components/RoomSeatList';
import { en as locale } from '@/locales/en';
import { renderApp } from './harness/renderApp';

const ME = { seatIndex: 0, userId: 'u_me', username: 'Ana' };
const STRANGER = { seatIndex: 1, userId: 'u_ben', username: 'Ben' };
const BOT = { seatIndex: 2, userId: 'bot:2', username: 'Luan' };

const menuOf = (username: string) => locale['playerMenu.openA11yLabel'].replace('{{username}}', username);

describe("the room's seat list", () => {
  it("opens Report and Block on another player's seat, and on no one else's", async () => {
    const view = await renderApp(
      <RoomSeatList
        maxSeats={4}
        gameMode="free_for_all"
        players={[ME, STRANGER, BOT]}
        hostUserId={ME.userId}
        myUserId={ME.userId}
        isLandscape={false}
      />,
      { user: { id: ME.userId, username: ME.username } }
    );
    expect(screen.getAllByTestId('player-menu')).toHaveLength(1);
    expect(screen.queryByLabelText(menuOf(ME.username))).toBeNull();
    expect(screen.queryByLabelText(menuOf(BOT.username))).toBeNull();

    const reportBen = locale['playerMenu.reportTitle'].replace('{{username}}', STRANGER.username);
    expect(screen.queryByLabelText(reportBen)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText(menuOf(STRANGER.username)));
    });
    expect(screen.getByLabelText(reportBen)).toBeTruthy();
    await view.unmount();
  });
});
