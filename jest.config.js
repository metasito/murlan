// Native-renderer tests. These run the app's code through React Native's own
// renderer with Platform.OS set to ios/android, which is the one thing the
// Playwright web suite structurally cannot do: react-native-web resolves a
// different module graph and takes the other side of every Platform branch.
//
// Every suite runs twice, once per platform, so a branch that is correct on
// Android and wrong on iOS shows up as one red project rather than a pass.
//
// Tests are .test.tsx on purpose: `npm test` globs tests/**/*.test.ts and must
// not pick these up — docs/agents/checks.md, "Node's TypeScript loader".
// Paths are interpolated rather than written as `<rootDir>/…`: substituting
// that token puts the checkout's own separators back into the glob, and on
// Windows micromatch reads a backslash as an escape rather than a separator. A
// checkout under a path like .claude/worktrees then matches no test at all, and
// jest reports a clean "no tests found" instead of a failure.
const rootDir = __dirname.replace(/\\/g, '/');

const PILE_ON_ONE_PLATFORM =
  'Counts pile-card mounts and flight clocks; trick.ts, the pile and useFlightClock branch only on web, and CardView on ios against android only in a style, never in what mounts.';
const IOS_ONLY = {
  'everyMomentHasACaller.test.tsx':
    'Asks which moment each table change raises; nothing from GameTable to lib/device/feedback branches on ios against android.',
  'oneSoundPerMoment.test.tsx':
    'Times the effects a bot round starts in the mocked audio graph; nothing from GameTable to lib/device/feedback branches on ios against android.',
  'tableTextContrast.test.tsx':
    'Loads the table components as each platform itself (ios, android, web), variants included, in the one project that runs it, so a second project repeats the same three loads.',
  'pileMountsOnceFull.test.tsx': PILE_ON_ONE_PLATFORM,
  'pileMountsOnceReduced.test.tsx': PILE_ON_ONE_PLATFORM,
};

const COMPILED = `${rootDir}/tests/native/**/*.compiled.test.tsx`;

const project = (platform) => ({
  preset: `jest-expo/${platform}`,
  displayName: platform,
  rootDir,
  testMatch: [
    `${rootDir}/tests/native/**/*.test.tsx`,
    `!${COMPILED}`,
    ...(platform === 'ios' ? [] : Object.keys(IOS_ONLY).map((file) => `!${rootDir}/tests/native/${file}`)),
  ],
  setupFilesAfterEnv: [`${rootDir}/tests/native/setup.ts`],
  // react-native-worklets and Reanimated ship `.native.ts` files that call into
  // a real native module `setUpTests()` cannot stand in for under Jest.
  // Reanimated's resolver sends its own web-only modules and every worklets
  // request to the plain (mockable) implementation instead — without it,
  // requiring react-native-reanimated throws before any test runs.
  resolver: require.resolve('react-native-reanimated/jest/resolver'),
  testEnvironment: `${rootDir}/tests/native/harness/timeoutHeadroomEnvironment.mjs`,
  // jest-expo's own list, and Yoga, which comes as a module of the newer kind (tests/native/helpers/nativeLayout.ts).
  transformIgnorePatterns: require(`jest-expo/${platform}/jest-preset`).transformIgnorePatterns.map((pattern) => pattern.replace('(?!(', '(?!(yoga-layout|')),
  // jest-expo stubs `react-native/asset-registry`, but react-native's index and its Image resolvers
  // require the private module behind that entry point directly, and so meet the real, empty registry.
  moduleNameMapper: { '(^|/)private/assets/AssetRegistry$': `${rootDir}/tests/native/harness/assetRegistry.ts` },
  // jest-expo transforms Metro's default asset extensions; FLAC is one metro.config.js adds.
  transform: { '^.+\\.flac$': require.resolve('jest-expo/src/preset/assetFileTransformer.js') },
});

// The app ships through the React Compiler and jest-expo's caller leaves it off, so a render count
// taken in the two projects above is a tree the phone never runs. Asked of Metro's caller flag, as
// scripts/build/reactCompilerOptions.mjs does, never configured beside it.
const compiled = {
  ...project('ios'),
  displayName: 'compiled',
  testMatch: [COMPILED],
  transform: {
    ...project('ios').transform,
    '\\.[jt]sx?$': [
      'babel-jest',
      { caller: { name: 'metro', bundler: 'metro', platform: 'ios', isServer: false, isReactServer: false, supportsReactCompiler: true } },
    ],
  },
};

module.exports = {
  projects: [project('ios'), project('android'), compiled],
  // Jest's own reporter that prints a file only when it failed, then the summary.
  reporters: process.env.CI ? ['agent', `${rootDir}/tools/suites/native/native-budget.mjs`, `${rootDir}/tools/suites/native/results-jest-reporter.mjs`] : ['agent'],
  globalSetup: `${rootDir}/tools/suites/preflightMemory.mjs`,
  // Eight times the slowest test and hook measured on the default (tests/native/helpers/timeoutHeadroom.mjs):
  // 4.3 s on CI's cold transform cache, 8.6 s in ten local runs at CI's two workers. A test that needs
  // more names its own.
  testTimeout: 80_000,
  // A worker holds a whole React Native module graph, and jest's default is one
  // per core — enough of them to exhaust a developer machine's memory. CI's runner has nothing else on it: a third
  // worker takes a fifth off the suite, and a fourth slows each file toward its budget.
  maxWorkers: process.env.CI ? 3 : '50%',
};
