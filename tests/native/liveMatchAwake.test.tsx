// tests/native/liveMatchAwake.test.tsx — the screen is kept awake only while a
// match is live and the app in front: released at round-over, on leaving for
// the menu (unmount), and in the background, and taken again on return.
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import React from "react";
import { AppState, type AppStateStatus } from "react-native";
import { act, render } from "@testing-library/react-native";

const mockActivate = jest.fn((_tag?: string) => Promise.resolve());
const mockDeactivate = jest.fn((_tag?: string) => Promise.resolve());
const mockAddListener = jest.fn((_tag?: string, _cb?: unknown) => ({ remove: () => {} }));
jest.mock("expo-keep-awake", () => ({
  activateKeepAwakeAsync: (tag?: string) => mockActivate(tag),
  deactivateKeepAwake: (tag?: string) => mockDeactivate(tag),
  addListener: (tag?: string, cb?: unknown) => mockAddListener(tag, cb),
  KeepAwakeEventState: { ACTIVATE: "activate", RELEASE: "release" },
}));

import { useLiveMatchAwake } from "@/lib/device/keepAwake";

function Table({ live }: { live: boolean }) {
  useLiveMatchAwake(live);
  return null;
}

describe("keeping a live match awake", () => {
  let was: typeof AppState.currentState;
  const subscribe = AppState.addEventListener;
  let onChange: ((state: AppStateStatus) => void) | null = null;

  beforeEach(() => {
    mockActivate.mockClear();
    mockDeactivate.mockClear();
    mockAddListener.mockClear();
    was = AppState.currentState;
    AppState.currentState = "active";
    onChange = null;
    AppState.addEventListener = ((type: string, handler: (state: AppStateStatus) => void) => {
      if (type === "change") onChange = handler;
      return { remove: () => { if (onChange === handler) onChange = null; } };
    }) as typeof AppState.addEventListener;
  });
  afterEach(() => {
    AppState.currentState = was;
    AppState.addEventListener = subscribe;
  });

  const toBackground = () => act(() => { AppState.currentState = "background"; onChange?.("background"); });
  const toForeground = () => act(() => { AppState.currentState = "active"; onChange?.("active"); });

  it("holds while live and in front, and releases at round-over, in the background and on unmount", async () => {
    const view = await render(<Table live={false} />);
    expect(mockActivate).not.toHaveBeenCalled();

    await view.rerender(<Table live />);
    expect(mockActivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate).not.toHaveBeenCalled();
    const tag = mockActivate.mock.calls[0][0];
    expect(tag).toBeTruthy();

    await toBackground();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate).toHaveBeenCalledWith(tag);

    await toForeground();
    expect(mockActivate).toHaveBeenCalledTimes(2);
    expect(mockActivate).toHaveBeenLastCalledWith(tag);

    // Round over: the match is no longer live.
    await view.rerender(<Table live={false} />);
    expect(mockDeactivate).toHaveBeenCalledTimes(2);

    // A new round takes it again; leaving for the menu unmounts and releases.
    await view.rerender(<Table live />);
    expect(mockActivate).toHaveBeenCalledTimes(3);
    await view.unmount();
    expect(mockDeactivate).toHaveBeenCalledTimes(3);
    expect(mockDeactivate).toHaveBeenLastCalledWith(tag);
  });

  it("does not take the screen for a match already in the background, nor release what it never took", async () => {
    AppState.currentState = "background";
    const view = await render(<Table live />);
    expect(mockActivate).not.toHaveBeenCalled();
    await view.unmount();
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("a release during a pending take still releases, and does not leak", async () => {
    let grant: (() => void) | null = null;
    mockActivate.mockImplementationOnce(
      () => new Promise<void>((resolve) => { grant = resolve; }),
    );
    const view = await render(<Table live />);
    expect(mockActivate).toHaveBeenCalledTimes(1);
    await view.rerender(<Table live={false} />);
    expect(mockDeactivate).not.toHaveBeenCalled();
    await act(async () => { grant?.(); });
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });

  it("a lock that cannot be heard from does not take the table down", async () => {
    // jest-expo's stand-in throws here, as an unlinked native module does.
    mockAddListener.mockImplementationOnce(() => {
      throw new Error("ExpoKeepAwake.addListenerForTag is not available");
    });
    const view = await render(<Table live />);
    expect(mockActivate).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });

  it("a refused take holds nothing and retries on return to the front", async () => {
    mockActivate.mockRejectedValueOnce(new Error("no wake lock"));
    const view = await render(<Table live />);
    expect(mockActivate).toHaveBeenCalledTimes(1);
    await toBackground();
    expect(mockDeactivate).not.toHaveBeenCalled();
    await toForeground();
    expect(mockActivate).toHaveBeenCalledTimes(2);
    await view.unmount();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });
});
