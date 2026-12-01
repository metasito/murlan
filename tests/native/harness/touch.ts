import { act } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';

type Claims = {
  onStartShouldSetResponderCapture?: (e: unknown) => boolean;
  onStartShouldSetResponder?: (e: unknown) => boolean;
};

/**
 * A touch down as the responder system routes it: capture from the root down, then bubble from the
 * target up to the first claim. `fireEvent` calls only the nearest handler, and refuses a capture
 * outright when the nearest bubble responder declines, so it reaches neither half faithfully.
 */
export const touch = (target: TestInstance, at = { pageX: 0, pageY: 0 }) =>
  act(async () => {
    const path: Claims[] = [];
    for (let n: TestInstance | null = target; n; n = n.parent) path.push(n.props as Claims);
    const e = { nativeEvent: at };
    for (const p of [...path].reverse()) if (p.onStartShouldSetResponderCapture?.(e)) return;
    for (const p of path) if (p.onStartShouldSetResponder?.(e)) return;
  });
