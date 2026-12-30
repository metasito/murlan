# Bundle size report

Generated: 2026-12-30

Regenerate with `node scripts/build/bundle-report.mjs > docs/engineering/BUNDLE.md` after adding/removing dependencies.

## Production dependencies (installed size in `node_modules/`)

Total: **127.85 MB** across 54 declared dependencies.

| Package | Installed size |
|---|---|
| react-native | 20.67 MB |
| react-native-worklets | 17.37 MB |
| @shopify/react-native-skia | 11.11 MB |
| drizzle-orm | 10.03 MB |
| react-native-audio-api | 9.14 MB |
| react-dom | 7.77 MB |
| zod | 5.86 MB |
| @expo/vector-icons | 5.74 MB |
| react-native-reanimated | 4.88 MB |
| expo-router | 3.93 MB |
| react-native-svg | 3.65 MB |
| react-native-screens | 3.61 MB |
| react-native-gesture-handler | 3.06 MB |
| expo-font | 2.93 MB |
| react-native-web | 2.87 MB |
| expo | 2.00 MB |
| @tanstack/react-query | 1.75 MB |
| expo-updates | 1.66 MB |
| socket.io | 1.60 MB |
| expo-notifications | 1.48 MB |
| socket.io-client | 1.34 MB |
| pino | 689.2 KB |
| @react-native-community/netinfo | 504.0 KB |
| @react-native-async-storage/async-storage | 371.9 KB |
| redis | 312.1 KB |
| expo-splash-screen | 297.7 KB |
| react-native-safe-area-context | 285.2 KB |
| expo-clipboard | 262.1 KB |
| jose | 220.8 KB |
| expo-asset | 218.5 KB |
| expo-screen-orientation | 185.5 KB |
| source-map | 181.3 KB |
| @prometheus-io/client | 181.0 KB |
| react | 174.5 KB |
| express-rate-limit | 156.6 KB |
| expo-localization | 144.0 KB |
| expo-linking | 140.7 KB |
| express-session | 135.5 KB |
| expo-age-range | 125.8 KB |
| expo-constants | 117.7 KB |
| web-push | 113.2 KB |
| helmet | 101.5 KB |
| pg | 100.2 KB |
| expo-apple-authentication | 96.1 KB |
| expo-system-ui | 86.6 KB |
| pino-http | 83.7 KB |
| compression | 76.3 KB |
| express | 74.8 KB |
| @socket.io/redis-streams-adapter | 73.5 KB |
| expo-keep-awake | 67.8 KB |
| react-native-turbo-haptics | 59.4 KB |
| socket.io-adapter | 57.7 KB |
| expo-store-review | 54.8 KB |
| rate-limit-redis | 47.5 KB |
| connect-pg-simple | 23.8 KB |
| @socket.io/component-emitter | 8.8 KB |

## Notes

- `node_modules/` installed size is not the same as what Metro ships to the device, but Metro does not tree-shake assets. A module that is reached at all contributes every asset it requires, so the root module of `@expo/vector-icons` (one `.ttf` per icon family) ships the whole package. It is therefore imported by subpath — `@expo/vector-icons/Ionicons` — which `tests/tooling/assetBarrels.test.ts` pins. The app's own faces are not a package at all: the `SpecialGothic_*.ttf` files under `assets/fonts/` are required one by one (`lib/device/fonts.ts`), no `@expo-google-fonts/*` package is imported — one would load a second family — and the same test pins the faces loaded to exactly the faces styles name.
- `assets/fonts/SpecialGothic.variable.ttf` and its licence are bake inputs, not shipped media: `app.json`'s asset bundle patterns name only the built `SpecialGothic_*.ttf` faces and `*.subset.ttf`, so the source font does not reach a device. `tests/tooling/repoLayout.test.ts` pins that.
- `assets/images/icon.png` is the largest image: the App Store marketing icon is pinned at 1024 px. `assets/images/splash-icon.png` is 512 px, because `expo-splash-screen` draws it at a fixed 100 pt; `tests/tooling/splashIconSize.test.ts` holds it there (issue #31).
- The web first load is the scripts `dist/index.html` names; everything else Metro splits out is fetched on demand. No web file imports `@shopify/react-native-skia`: the table's effects are a 2D canvas there (`components/table/particleLayer.web.tsx`). What nothing on a page draws is answered with a stand-in by `metro.config.js`: expo-router's tabs, and react-native-web's lists, touchables and `Animated`; `tests/tooling/webBundleStubs.test.ts` says when one of them is wanted again. `npm run bundle:budget` holds the first load and the deferred JS to budgets of their own and fails if CanvasKit reaches the first load.
