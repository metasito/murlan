const { defineConfig } = require('eslint/config');
const baseConfig = require('./eslint.base.cjs');
const globals = require('globals');
const { guardBlocks } = require('./eslint.guards.cjs');

// The selectors live in eslint.selectors.cjs so tests/ui-rules/spacingLint can assert
// against the string this actually runs, rather than a copy of it.
const {
  SCALED_LITERAL,
  TOKEN_AS_STRING,
  TOKEN_AS_TEMPLATE,
  STRING_TOKEN_MESSAGE,
  SCALED_LITERAL_MESSAGE,
  TIMING_LITERAL,
  TIMING_LITERAL_MESSAGE,
  TOUCH_TARGET_LITERAL,
  TOUCH_TARGET_LITERAL_MESSAGE,
  HIT_SLOP_LITERAL,
  HIT_SLOP_LITERAL_MESSAGE,
  TYPE_LITERAL,
  TYPE_LITERAL_MESSAGE,
  NOTICE_PAINT,
  NOTICE_PAINT_MESSAGE,
  NOTICE_PAINT_IMPORTS,
} = require('./eslint.selectors.cjs');

const TOKEN_SYNTAX = [
  {
    // `color: "Colors.success"` type-checks (any string is a valid
    // colour) and renders as nothing. The quotes are the whole bug.
    selector: TOKEN_AS_STRING,
    message: STRING_TOKEN_MESSAGE,
  },
  {
    selector: TOKEN_AS_TEMPLATE,
    message: STRING_TOKEN_MESSAGE,
  },
  {
    // FontSize, Radius and Spacing are the numeric scales the app is
    // swept onto. Neither the string-token rules above nor
    // tests/ui-rules/tokenRoles can see a bare number, which is how one screen
    // came to ship five corner radii for one role.
    selector: SCALED_LITERAL,
    message: SCALED_LITERAL_MESSAGE,
  },
  {
    // Timing was convention until #126 decided what the game should feel
    // like. The scale exists now, so a bare millisecond is the same
    // silent drift a bare radius was.
    selector: TIMING_LITERAL,
    message: TIMING_LITERAL_MESSAGE,
  },
  {
    selector: TOUCH_TARGET_LITERAL,
    message: TOUCH_TARGET_LITERAL_MESSAGE,
  },
  {
    selector: HIT_SLOP_LITERAL,
    message: HIT_SLOP_LITERAL_MESSAGE,
  },
  {
    selector: TYPE_LITERAL,
    message: TYPE_LITERAL_MESSAGE,
  },
];

const NOTICES_DIR = "components/table/notices/**/*.{ts,tsx}";
const restrictTheme = (importNames, message, allowTypeImports) => [
  "error",
  {
    paths: ["@/lib/theme", "@/lib/tokens"].map((name) => ({ name, importNames, message, allowTypeImports })),
    patterns: [{ group: ["**/lib/theme", "**/lib/theme.ts", "**/lib/tokens", "**/lib/tokens.ts"], importNames, message, allowTypeImports }],
  },
];
const PALETTE_READER = "components/table/TableNotice.tsx";
const PALETTE_MESSAGE = `${PALETTE_READER} is the one reader of NoticePalette: paint a notice through it.`;
const PALETTE_LAYERS = restrictTheme(["NoticePalette"], PALETTE_MESSAGE, true);

module.exports = defineConfig([
  ...baseConfig,
  {
    // Generated output and agent tooling — never app code, never worth linting.
    ignores: [
      "dist/**",
      "dist-e2e/**",
      "server_dist/**",
      ".expo/**",
      "node_modules/**",
      ".worktrees/**",
      "tests/e2e/playwright-report/**",
      "tests/e2e/test-results/**",
      ".scratch/**",
      // Frozen research output: its scripts are evidence of a day's work, not code that ships.
      "docs/research/**",
      ".loop-logs/**",
      // A Workflow script body is wrapped in an async function by its harness, so on its
      // own it is not a parseable module — it top-level `return`s the workflow's result.
      ".claude/workflows/**",
      // Installed by `npm run setup`, not written here.
      ".claude/skills/**",
      ".agents/**",
      // An agent's worktree is a second checkout living inside this one, build output and all.
      // Without this, one agent running anywhere turns everyone else's lint red.
      ".claude/worktrees/**",
    ],
  },
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "context/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: {
      // A wrong dependency array is a live-bug shape here, not a style nit —
      // it has shipped a stale closure twice (context/OnlineGameContext.tsx,
      // a round-winner banner). At the default "warn", `expo lint` still
      // exits 0, so the one check that would have caught either reports
      // nothing anyone sees. Every existing case that omits a real dependency
      // on purpose already carries its own `eslint-disable-next-line` with a
      // reason, which this does not affect.
      "react-hooks/exhaustive-deps": "error",
      // A `setState` in an effect body is a cascading render. There is no local
      // exemption from this one: a comment cannot take one site out of what
      // this file decides (ADR-0005). Reset in render against the previous value,
      // derive it, or read the external thing through `useSyncExternalStore`.
      "react-hooks/set-state-in-effect": "error",
      "no-restricted-syntax": ["error", ...TOKEN_SYNTAX],
      "no-restricted-properties": [
        "error",
        {
          object: "router",
          property: "back",
          message:
            "Leave through `leaveScreen` (components/ScreenHeader.tsx): a screen a link opened has no history, and a bare back does nothing there.",
        },
      ],
    },
  },
  {
    files: ["components/ScreenHeader.tsx"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "context/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-restricted-imports": PALETTE_LAYERS },
  },
  {
    files: [PALETTE_READER],
    rules: { "@typescript-eslint/no-restricted-imports": "off" },
  },
  {
    files: [NOTICES_DIR],
    rules: {
      "no-restricted-syntax": ["error", ...TOKEN_SYNTAX, { selector: NOTICE_PAINT, message: NOTICE_PAINT_MESSAGE }],
      "@typescript-eslint/no-restricted-imports": restrictTheme(NOTICE_PAINT_IMPORTS, NOTICE_PAINT_MESSAGE, false),
    },
  },
  {
    // eslint.base.cjs registers `@typescript-eslint` only for TS files, and
    // a flat-config block may only name a rule from a plugin registered for the
    // same file — which is why this names .ts/.tsx rather than every file.
    files: ["**/*.{ts,tsx}"],
    rules: {
      // `@ts-ignore` suppresses whatever error lands on the next line, for as
      // long as it stays there; `@ts-expect-error` goes red the moment the
      // error it names is gone. Only the self-cancelling form is allowed.
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-ignore": true, "ts-expect-error": "allow-with-description" },
      ],
    },
  },
  {
    // Everything here runs under Node, not in the app bundle, so it gets
    // Node's globals instead of the browser set eslint.base.cjs assumes
    // for the client.
    files: ["*.config.{js,ts}", "scripts/**", "tools/**", "server/**", "tests/**"],
    languageOptions: { globals: globals.node },
    rules: {
      // Both rules exist because Metro inlines `process.env.X` into the client
      // bundle at build time and cannot inline a computed key. Node reads the
      // real environment at run time, so a computed key is correct here — it
      // is how the server takes its port, its database and its timeouts.
      "expo/no-dynamic-env-var": "off",
      "expo/no-env-var-destructuring": "off",
    },
  },
  {
    // Jest's own two idioms, both of which these rules read as mistakes.
    // `jest.mock()` is hoisted above the imports by babel-plugin-jest-hoist
    // whatever order it is written in, so the imports below it run second
    // either way and `import-x/first` is enforcing an order that does not
    // exist. `require()` after `jest.resetModules()` is the only way to get a
    // second, freshly-mocked copy of a module — a static import is bound once.
    files: ["tests/native/**/*.{ts,tsx}"],
    rules: {
      "import-x/first": "off",
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    // `globals` polices render purity for the React Compiler, which never
    // compiles this suite. What it flags is a Probe assigning a hook's return
    // value to a module-scope `let` so the test body can drive it. A test that
    // only reads that value wants `renderHook` instead; in these three the
    // rendered consumer *is* the subject — an animated `paddingTop`, the
    // settings sheet's rows, the banner `<SettingsModal>` draws — and the Probe
    // is only how the hook gets driven. `tests/ui-rules/hooksLint` asks the rule which
    // files still report, so this list cannot outlive what it is for.
    files: [
      "tests/native/bannerMakesRoom.test.tsx",
      "tests/native/gameSettingsSheetRows.test.tsx",
      "tests/native/settingsOverlay.test.tsx",
    ],
    rules: {
      "react-hooks/globals": "off",
    },
  },
  {
    files: ["tests/e2e/**"],
    rules: {
      // Playwright names the callback that every fixture hands its value to
      // `use`, which this rule reads as a hook called outside a component.
      // The browser-automation suite renders no React of its own.
      "react-hooks/rules-of-hooks": "off",
    },
  },
  {
    // eslint.base.cjs allows Metro's default assetExts, which lack the FLAC metro.config.js adds.
    files: ["lib/device/musicTracks.ts"],
    rules: {
      "@typescript-eslint/no-require-imports": ["warn", { allow: ["\\.flac$"] }],
    },
  },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...guardBlocks(),
]);
