# Murlan Royale on iPad, Mac, Vision Pro and Apple TV, 2027-01-02

Apple's pages were read that day. "Untested" means nobody has run it. Apple TV is parked (owner, 2027-01-02).

## In short

| Device | How it ships | Work | Advice |
|---|---|---|---|
| iPhone | Already configured | none | Ship |
| iPad | Same build, already native (ADR-0034) | #2522 | Ship |
| Mac (Apple silicon) | Same build, listed automatically | a few settings, one test pass | Ship, once tested on a Mac |
| Vision Pro | Same build, listed automatically | a few settings, one test pass | Ship, once tested in the simulator |
| Apple TV | A second build on a React Native fork, same app record | a project of its own | Later, after launch |
| Apple Watch, CarPlay | Separate apps | not researched | Skip |
| iPhone Duo | Same build | pictures and a simulator pass | Before April 2027 |

**Mac and Vision Pro are opt-out.** A compatible iPhone/iPad app appears there by itself
([Mac](https://developer.apple.com/documentation/apple-silicon/running-your-ios-apps-in-macos),
[Vision Pro](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-of-iphone-and-ipad-apps-on-apple-vision-pro)).
Until each is tested, untick it in App Store Connect, Pricing and Availability.

## iPad

- The app is built with the iOS 27 SDK (`eas.json`), so `requireFullScreen` already no longer stops the window being
  resized ([TN3192](https://developer.apple.com/documentation/technotes/tn3192-migrating-your-app-from-the-deprecated-uirequiresfullscreen-key)).
  A tall window shows "Make the window wider". The chosen fix, drawing the game turned, is #2522. It also bears on Mac.
- The real-iPad pass of ADR-0034 is still owed.
- Store pictures: 13-inch iPad is required, and already planned.

## Mac and Vision Pro: what to change

Made with this report, none tried on a device: buttons and playable cards take the system's hover highlight (iPad
trackpad, eyes on Vision Pro); the app opens full screen on Mac
([Apple](https://developer.apple.com/documentation/apple-silicon/running-your-ios-apps-in-macos)); iPad, Mac and
Vision Pro no longer show the vibration switch. Vision Pro already opens it lying down.

Left out, each until it can be run:

- [`UISupportsTrueScreenSizeOnMac`](https://developer.apple.com/documentation/bundleresources/information-property-list/uisupportstruescreensizeonmac),
  which Apple also advises. It gives the app the Mac's own size instead of a scaled iPad one, and the table has never
  been laid out that large.
- A [minimum window size](https://developer.apple.com/documentation/uikit/uiwindowscene/sizerestrictions). It cannot
  stop a window being taller than wide, and a [developer reports](https://developer.apple.com/forums/thread/819282)
  black areas with one.
- Keyboard shortcuts on Mac, which Apple recommends: new native code.

`requireFullScreen` stays: on iOS 27 it still keeps the supported orientations while resizing in steps
([WWDC26 278](https://developer.apple.com/videos/play/wwdc2026/278/)). Full screen on Mac depends on it too:
`UILaunchToFullScreenByDefaultOnMac` does nothing in an app with resizable iPad windows. Whether the Mac window can be
resized at all is unknown until run on one.

Vision Pro lacks motion data, cameras and most location services
([Apple](https://developer.apple.com/documentation/visionos/making-your-app-compatible-with-visionos)); the game uses
none. Apple asks compatible apps to support all orientations "whenever possible"; we stay landscape.

**Test pass** (a build on each, before leaving the box ticked):

- Launch, full screen, window resized narrow and wide, and back.
- Play a whole round by clicking, then by dragging a card.
- Sound and music, also after switching to another app and back.
- Sign in with Apple, Game Center, a notification, an invite link, the keyboard in every field.
- Vision Pro: every button and card can be picked with the eyes; small ones are the risk.
- Vision Pro and iPad with a trackpad: the highlight fits the shape of each key and card. Keys whose rounded face is
  a view inside the button (`components/parts/Slab.tsx`) will get a square one. The volume sliders and the replay bar
  get none.
- Vision Pro: the first simulator launch crashed asking Apple's age API, which is no longer asked there
  (`lib/device/ageSignal.ts`). Sign in, then leave it running.
- Vision Pro: whether App Store Connect asks for the "Contains High Motion" answer.

A Mac with Apple silicon runs the build through TestFlight. Vision Pro has the "Designed for iPad" run target in
Xcode's simulator; real eye-and-pinch comfort needs the device.

No keyboard play on Mac: the table's key handling is web only. Not needed to be listed.

## Apple TV

Not a setting. It needs `react-native-tvos` in place of `react-native` (Expo's
[TV guide](https://docs.expo.dev/guides/building-for-tv/), `@react-native-tvos/config-tv`), a separate build, and
every screen working with the Siri Remote alone
([guideline 2.4.3](https://developer.apple.com/app-store/review/guidelines/)).

What the installed libraries declare (their podspecs in `node_modules`):

| State | Libraries |
|---|---|
| Declare tvOS | Skia, Reanimated, Worklets, Gesture Handler, SVG, Screens, Safe Area, AsyncStorage, NetInfo, expo-updates |
| Do not | react-native-audio-api (all sound and music), turbo-haptics, expo-notifications, expo-screen-orientation, expo-age-range, expo-store-review, expo-clipboard, expo-apple-authentication, expo-router, all of `modules/` |

For `expo-apple-authentication` and expo-router the installed podspecs name only iOS, while Expo's documentation
lists the first for tvOS and ships a TV template with the second: check with a build.

The work, largest first:

1. Focus: every screen, dialog and the hand of cards reachable and visibly focused (`TVFocusGuideView`).
2. A second audio engine behind `lib/device/audioEngine.ts`.
3. Screens read from a sofa: size, overscan margins.
4. Things a TV lacks: a browser for the legal pages, a clipboard and a share sheet for invites, comfortable typing.
5. A design question: one shared screen cannot keep a hand private, so pass-and-play has to go. Bots and online stay.
6. A layered app icon, Top Shelf picture and TV screenshots (requirements not verified).

Uploads need the tvOS 27 SDK from April 2027 ([Apple](https://developer.apple.com/tvos/submit/)). The same bundle id
makes it one purchase with the iPhone app
([universal purchase](https://developer.apple.com/support/universal-purchase/)).

**Why later:** it is the only one that forks React Native, adds a second layout and input system to every later
change, and risks the iPhone build. Start it with a throwaway spike (one build, menu and one round by remote)
before deciding.

## iPhone Duo

Apple's [screenshot page](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications)
says Duo pictures are required from April 2027 for apps built with the iOS 27.1 SDK or later. Run the table on its
simulator, folded and open, before then. An iPhone window taller than wide is also possible on the iOS 27 SDK, and
the table then says to turn the device, not to widen the window (`components/table/rotateOverlay.tsx`).

## Order

1. Release iPhone and iPad with Mac and Vision Pro unticked (#44).
2. #2522, on a Mac with the iPad simulator.
3. Test Mac and Vision Pro, tick them. Duo pass.
4. Apple TV spike.
