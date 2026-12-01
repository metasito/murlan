import { afterEach, beforeAll, beforeEach, jest } from '@jest/globals';

import { assertWholeNumbers } from './fabricIntProps';
import { FRAME_MS } from './helpers/frames';

// Reanimated v4 drives animations from worklets on the UI thread. Under Jest
// there is no UI thread, so its own test shim stands in and makes withTiming &c
// resolve synchronously. Without it every component that animates throws on
// render rather than reporting a real failure.
require('react-native-reanimated').setUpTests?.();

// After setUpTests, which loads worklets' own jest rAF: a 0 ms setTimeout that fake timers fire every
// millisecond, a thousand frames of every running animation per second settled.
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), FRAME_MS) as unknown as number;

// usePreventRemove needs a navigator, and a screen rendered on its own has none.
jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual<object>('expo-router/react-navigation'),
  usePreventRemove: () => {},
}));

// jest-expo's stand-in answers addListener with a promise, where the real module returns a subscription.
jest.mock('expo-screen-orientation', () => ({
  ...jest.requireActual<object>('expo-screen-orientation'),
  addOrientationChangeListener: () => ({ remove: () => {} }),
}));

// jest-expo's stand-in answers getLastNotificationResponse with an object that is no response.
jest.mock('expo-notifications', () => ({
  getLastNotificationResponse: () => null,
  clearLastNotificationResponse: () => {},
  addNotificationResponseReceivedListener: () => ({ remove: () => {} }),
}));

// Window, motion and connectivity are knobs (./harness/env), never module mocks; each starts every
// test from its default, set while nothing is mounted.
beforeEach(() => require('./harness/env').resetEnv());

// Each UI job here is its own setTimeout, so a test that swaps back to real timers drops a
// frame callback's queued registration and then runs its unregistration against nothing.
type FrameRegistry = {
  frameCallbackRegistry: Map<number, unknown>;
  activeFrameCallbacks: Set<number>;
  nextCallId: number;
  previousFrameTimestamp: number | null;
  manageStateFrameCallback(id: number, on: boolean): void;
};
let frameRegistry: FrameRegistry | undefined;
Object.defineProperty(globalThis, '_frameCallbackRegistry', {
  configurable: true,
  get: () => frameRegistry,
  set(registry: FrameRegistry) {
    const manage = registry.manageStateFrameCallback;
    registry.manageStateFrameCallback = function (this: FrameRegistry, id, on) {
      if (this.frameCallbackRegistry.has(id)) manage.call(this, id, on);
    };
    frameRegistry = registry;
  },
});
// Reanimated builds that registry at load, as a job on the real clock: one turn of it here, or a
// suite that fakes timers first queues its registrations ahead of the registry on the fake one.
const realSetTimeout = setTimeout;
beforeAll(() => new Promise<void>((resolve) => realSetTimeout(resolve, 0)));
// A test's last unregistration and frame loop die with its fake clock; a callback left active keeps
// the registry from starting the next test's loop, which it does only on going from none to one.
beforeEach(() => {
  if (!frameRegistry) return;
  frameRegistry.activeFrameCallbacks.clear();
  frameRegistry.nextCallId += 1;
  frameRegistry.previousFrameTimestamp = null;
});

// AsyncStorage is a native module with no JS fallback; its own in-memory mock
// is the vendor-supported substitute.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
// One store for the whole file: a save or a token one test leaves would be the next one's boot.
// Required here, not imported: an import would load the store before a test file's own mock of it.
beforeEach(() => {
  const storage = require('@react-native-async-storage/async-storage') as { default?: { clear(): Promise<void> }; clear(): Promise<void> };
  return (storage.default ?? storage).clear();
});
jest.mock('@react-native-community/netinfo', () => require('./mocks/netInfo').netInfoModule());

// Same story for gesture-handler: GestureHandlerRootView calls into the native
// module on its first render, so mounting the app's real provider stack needs
// the vendor's own mocks.
require('react-native-gesture-handler/jestSetup');
// Under Jest worklets is its web build, which has no UI runtime to hand over.
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () =>
  require('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings.web')
);
// Stands in for app/_layout.tsx's GestureHandlerRootView around every test.
jest.mock('react-native-gesture-handler/lib/module/GestureHandlerRootViewContext', () => ({
  __esModule: true,
  default: require('react').createContext(true),
}));
// A Modal is its own native window, outside that root: what it holds needs its own.
jest.mock('@/components/AppModal', () => {
  const React = require('react') as typeof import('react');
  const { AppModal } = jest.requireActual<typeof import('@/components/AppModal')>('@/components/AppModal');
  const RootContext = require('react-native-gesture-handler/lib/module/GestureHandlerRootViewContext').default;
  return {
    AppModal: (props: React.ComponentProps<typeof AppModal>) =>
      React.createElement(AppModal, props, React.createElement(RootContext, { value: false }, props.children)),
  };
});

// Skia is a native renderer with nothing to draw into here, and its own mock needs CanvasKit
// loaded by a test environment of its own. The felt carries no game information (#1244), so
// every drawing call stands in as a no-op and every element renders only its children.
jest.mock('@shopify/react-native-skia', () => {
  const React = require('react') as typeof import('react');
  const call: object = new Proxy(function () {}, {
    get: (_, key) => (key === 'then' ? undefined : call),
    apply: () => call,
  });
  const element = ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children);
  const Skia = new Proxy(call, { get: (_, key) => (key === 'Surface' ? { Make: () => call, MakeOffscreen: () => null } : call) });
  return new Proxy({ Skia, PaintStyle: {}, useCanvasRef: () => React.useRef(null) } as Record<string | symbol, unknown>, {
    get: (known, key) => (key === '__esModule' ? true : key in known ? known[key] : element),
  });
});

// Under Jest reanimated runs every mapper on each shared-value write, not once a frame, so the felt
// rebuilt its shadow paths and its glow per card per tick; with nothing to draw them into, they are not built.
jest.mock('@/components/table/cardShadows', () => ({ ...jest.requireActual<object>('@/components/table/cardShadows'), buildShadow: () => {}, shadowClusters: () => [], buildGlow: () => {} }));

// expo/fetch extends a native Response that does not exist here, so `import`ing
// it throws at module load — before any test runs — for every file that reaches
// lib/query-client. The platform's own fetch has the interface the app uses.
jest.mock('expo/fetch', () => ({
  fetch: (...args: unknown[]) =>
    (globalThis.fetch as (...a: unknown[]) => unknown)(...args),
}));

// The network's two edges, faked where the app meets them so every module above runs for real.
jest.mock('socket.io-client', () => require('./mocks/socketIo').socketIoModule());
const fakeFetch = (...args: Parameters<typeof import('./mocks/http').fakeFetch>) => require('./mocks/http').fakeFetch(...args);
const installFakeFetch = () => Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fakeFetch });
installFakeFetch();
// Again before each test: on the android project, loading a test file reinstalls expo's own fetch over this one.
beforeEach(() => {
  installFakeFetch();
  require('./mocks/http').resetHttp();
  (globalThis as { __fakeSockets?: import('./mocks/socketIo').FakeSocket[] }).__fakeSockets?.forEach((s) => s.reset());
});

/**
 * Whatever a test left on screen is checked against Fabric's integer props
 * (tests/native/fabricIntProps.ts), so a fraction that would throw while the
 * view is mounted on a device fails here instead — in whichever test rendered
 * it, without that test having to know the rule exists.
 *
 * Declared before the testing library is loaded, and jest runs `afterEach`
 * hooks in the order they were declared: the library's own auto-cleanup
 * therefore registers second and unmounts second, leaving the tree standing
 * for this to read. That ordering is the whole reason the `require` sits below
 * the hook rather than at the top of the file — and why it is not inside it,
 * since a suite that resets the module registry would then be loading the
 * library, and registering its hooks, from within a running test.
 */
afterEach(() => {
  let tree: unknown;
  try {
    tree = testingLibrary.screen.toJSON();
  } catch {
    // Nothing was rendered, so there is nothing to convert.
    return;
  }
  assertWholeNumbers(tree);
});

// Read through the module rather than destructured: `screen` is a live binding
// the library reassigns on every render, and a copy taken here would be the
// one from before the first one.
const testingLibrary = require('@testing-library/react-native') as {
  screen: { toJSON: () => unknown };
  configure: (options: { asyncUtilTimeout: number }) => void;
};

// The library's 1 s default for waitFor/findBy is a boot on a loaded CI runner (run 41726009844):
// a wait that ends on its condition costs nothing longer, and this stays far under a test's own limit.
testingLibrary.configure({ asyncUtilTimeout: 10_000 });

// A fake-timer test that fails before restoring leaves the next one on a clock nothing advances.
// Declared below the testing library's `require` so its cleanup unmounts under the clock the tree
// was rendered on. Spies and replaced properties only: `restoreMocks` in the config would also
// wipe the `jest.fn(impl)` inside module-factory mocks.
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// The one mock of each audio layer: every other test reads what it recorded.
jest.mock('react-native-audio-api', () => require('./mocks/audioApi').audioApiModule());
jest.mock('@/modules/murlan-audio-session', () => require('./mocks/audioApi').audioSessionModule());
jest.mock('@/lib/device/assetFiles', () => ({
  localFiles: async (modules: number[]) => modules.map((_, i) => `file:///asset-${i}`),
}));
jest.mock('react-native-turbo-haptics', () => require('./mocks/turboHaptics').turboHapticsModule());
beforeEach(() => {
  require('./mocks/audioApi').newEpoch();
  require('./mocks/turboHaptics').turboHapticsState().calls.length = 0;
});
