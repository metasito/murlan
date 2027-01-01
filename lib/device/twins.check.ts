// Metro resolves a `.web.ts` twin on web, but tsc only ever sees the native file: each twin must
// satisfy its native module's type, or a caller compiles against an export web does not have.
import type * as ageSignal from "./ageSignal";
import * as ageSignalWeb from "./ageSignal.web";
import type * as appleSignIn from "./appleSignIn";
import * as appleSignInWeb from "./appleSignIn.web";
import type * as audioEngine from "./audioEngine";
import * as audioEngineWeb from "./audioEngine.web";
import type * as bundleId from "./bundleId";
import * as bundleIdWeb from "./bundleId.web";
import type * as deviceLocale from "./deviceLocale";
import * as deviceLocaleWeb from "./deviceLocale.web";
import type * as fonts from "./fonts";
import * as fontsWeb from "./fonts.web";
import type * as freshReload from "./freshReload";
import * as freshReloadWeb from "./freshReload.web";
import type * as getUpdate from "./getUpdate";
import * as getUpdateWeb from "./getUpdate.web";
import type * as hapticsEngine from "./hapticsEngine";
import * as hapticsEngineWeb from "./hapticsEngine.web";
import type * as inviteTaps from "./inviteTaps";
import * as inviteTapsWeb from "./inviteTaps.web";
import type * as keepAwake from "./keepAwake";
import * as keepAwakeWeb from "./keepAwake.web";
import type * as musicTracks from "./musicTracks";
import * as musicTracksWeb from "./musicTracks.web";
import type * as pushRegistration from "./pushRegistration";
import * as pushRegistrationWeb from "./pushRegistration.web";
import type * as serviceWorker from "./serviceWorker";
import * as serviceWorkerWeb from "./serviceWorker.web";
import type * as storeReview from "./storeReview";
import * as storeReviewWeb from "./storeReview.web";
import type * as webPush from "./webPush";
import * as webPushWeb from "./webPush.web";
import type * as flushSync from "../flushSync";
import * as flushSyncWeb from "../flushSync.web";
import type * as saveAccountExport from "../saveAccountExport";
import * as saveAccountExportWeb from "../saveAccountExport.web";

export const twins: [
  typeof ageSignal,
  typeof appleSignIn,
  typeof audioEngine,
  typeof bundleId,
  typeof deviceLocale,
  typeof fonts,
  typeof freshReload,
  typeof getUpdate,
  typeof hapticsEngine,
  typeof inviteTaps,
  typeof keepAwake,
  typeof musicTracks,
  typeof pushRegistration,
  typeof serviceWorker,
  typeof storeReview,
  typeof flushSync,
  typeof saveAccountExport,
  typeof webPush,
] = [ageSignalWeb, appleSignInWeb, audioEngineWeb, bundleIdWeb, deviceLocaleWeb, fontsWeb, freshReloadWeb, getUpdateWeb, hapticsEngineWeb, inviteTapsWeb, keepAwakeWeb, musicTracksWeb, pushRegistrationWeb, serviceWorkerWeb, storeReviewWeb, flushSyncWeb, saveAccountExportWeb, webPushWeb];
