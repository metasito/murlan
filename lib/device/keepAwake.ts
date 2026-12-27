import {
  activateKeepAwakeAsync,
  addListener,
  deactivateKeepAwake,
  KeepAwakeEventState,
} from "expo-keep-awake";
import { useLiveMatchAwake as useAwake, type ScreenLock } from "./keepAwakeShared";

const lock: ScreenLock = {
  take: activateKeepAwakeAsync,
  release: deactivateKeepAwake,
  onRelease: (tag, released) => {
    const sub = addListener(tag, ({ state }) => {
      if (state === KeepAwakeEventState.RELEASE) released();
    });
    return () => sub.remove();
  },
};

export function useLiveMatchAwake(live: boolean): void {
  useAwake(live, lock);
}
