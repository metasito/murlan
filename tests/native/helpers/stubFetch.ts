import { jest } from '@jest/globals';

/** Answers `fetch` with `stub` until tests/native/setup.ts restores mocks after the test. */
export function stubFetch(stub: unknown): void {
  if (Object.getOwnPropertyDescriptor(globalThis, 'fetch')?.get) {
    jest.spyOn(globalThis as { fetch: unknown }, 'fetch', 'get').mockReturnValue(stub);
  } else {
    jest.spyOn(globalThis as { fetch: (...args: unknown[]) => unknown }, 'fetch').mockImplementation(stub as (...args: unknown[]) => unknown);
  }
}

/** Every request goes unanswered, as on a captive portal, until its own signal aborts it as the platform's fetch does. */
export function stubUnansweredFetch(): void {
  stubFetch(
    (_input: unknown, init: { signal?: AbortSignal } = {}) =>
      new Promise((_, reject) => {
        const abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        if (init.signal?.aborted) abort();
        init.signal?.addEventListener('abort', abort);
      })
  );
}
