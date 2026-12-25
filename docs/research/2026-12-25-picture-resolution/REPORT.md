# Which pictures are drawn larger than they are

2026-12-25, #2346. Measured on the web export in Chromium at each screen's own size and density, with motion
reduced, by reading every picture's drawn box, its transforms and the page's zoom, and dividing by the
file's pixels. **1.00 is one pixel of the file for each of the screen's; 2.00 is a picture stretched to
twice its size.** Rows marked "derived" are worked out from the layout code instead.

Read it with three limits. No device was measured: phones and tablets are browser windows of their size.
On a wide browser window the menus are enlarged (up to 1.19 times on the iPad's, twice at 2560), which the app does not
do, so the iPad columns are a little high for the menus. And the app is an iPhone app on an iPad
(`supportsTablet: false`), so the iPad columns describe Safari there.

Screens: iPhone 17 Pro 874x402 and Pro Max 956x440 at 3x, Android 915x412 at 3.5x, iPad 13" 1376x1032 at
2x, browser 1440x900 and 2560x1440 at 2x. "Up" is held upright. A dash: not drawn there.

## Drawn at rest, worst first

| Picture (`assets/images/`) | Ships | Pro | Max | Max up | Android | iPad | iPad up | 1440 | 2560 | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| home/shadow | 360x470 | 3.03 | 3.33 | 3.12 | 3.63 | 3.93 | 3.22 | 3.95 | 6.68 | A blur; size does not show |
| room/depth | 150x210 | 4.13 | 4.52 | 3.69 | 4.93 | 4.73 | 4.00 | 4.68 | 6.52 | A blur; size does not show |
| home/room_* (4) | 2532x1170 | 1.55 | 1.70 | 3.68 | 1.90 | 2.65 | 3.53 | 2.31 | 3.69 | Short everywhere, on a plain wall: only the carved suit's edge shows it |
| room/person_horns | 312x421 | 2.05 | 2.24 | 1.83 | 2.45 | 2.35 | 1.99 | 2.32 | 3.24 | Short everywhere (match won) |
| home/object_online | 475x436 | 1.28 | 1.40 | 1.31 | 1.53 | 1.66 | 1.35 | 1.66 | 2.81 | Short everywhere |
| home/front_online, front_bots | 605x829 | 1.28 | 1.40 | 1.31 | 1.53 | 1.66 | 1.35 | 1.66 | 2.81 | Short everywhere |
| room/person_crown | 312x421 | 1.17 | 1.29 | 1.20 | 1.45 | 1.82 | 1.43 | 1.71 | 2.75 | Short everywhere |
| room/bot_crown, bot_nightcap, bot_cone | 312x421 | 0.92 | 1.01 | 1.14 | 1.10 | 1.82 | 1.10 | 1.71 | 2.75 | Short on tablets and computers |
| room/frame | 420x576 | 1.59 | 1.74 | 1.42 | 1.90 | 1.83 | 1.55 | 1.80 | 2.51 | Short everywhere |
| home/front_friends, front_passAndPlay, wait_friends, wait_passAndPlay | 605x829 | 1.13 | 1.24 | 1.25 | 1.35 | 1.47 | 1.29 | 1.47 | 2.49 | Short everywhere |
| home/object_bots | 543x745 | 1.13 | 1.23 | 1.16 | 1.35 | 1.46 | 1.20 | 1.47 | 2.48 | Short everywhere |
| room/*_wide (4) | 2532x1208 | 1.04 | 1.13 | - | 1.27 | - | - | - | 2.38 | A plain wall; short at 2560 |
| table/bust_right | 300x348 | 1.36 | 1.48 | 1.28 | 1.62 | 1.63 | 1.63 | 1.60 | 2.31 | Short everywhere |
| home/wait_online, wait_bots | 605x829 | 1.00 | 1.10 | 1.19 | 1.20 | 1.30 | 1.23 | 1.30 | 2.21 | Short on most |
| table/bot_cone | 300x348 | 1.36 | 1.48 | - | 1.62 | 1.56 | - | 1.54 | 2.15 | Short everywhere (match won) |
| table/bomb_*, royal_*, run_* words (derived) | 156 high | 1.31 | 1.43 | - | 1.56 | 1.50 | - | 1.48 | 2.07 | Short; shown for about a second. A run's bare count is 0.62 of these |
| room/suit_* | 168x168 | 0.70 | 0.77 | 0.91 | 0.83 | 1.38 | 1.02 | 1.30 | 2.07 | Short on tablets and computers |
| table/sharp/table_large_* | 3520x2400 | 0.88 | 0.97 | - | 1.09 | 1.01 | - | 1.00 | 1.90 | Short at 2560 only |
| table/light_groove, outline_*, royal suits (derived) | 900x956 | 0.88 | 0.97 | - | 1.09 | 1.01 | - | 1.00 | 1.90 | As the table |
| medals/gold | 168x168 | 1.18 | 1.29 | - | 1.42 | 1.36 | - | 1.33 | 1.88 | Short where a match is won |
| room/*_tall (4) | 1170x2527 | - | - | 1.13 | - | - | 1.76 | - | - | A plain wall |
| table/won_it | 583x160 | 1.05 | 1.14 | - | 1.25 | 1.20 | - | 1.19 | 1.65 | Short; won_en and won_sq are as high |
| table/sharp/tall_* | 1760x3520 | - | - | 0.82 | - | 1.62 | 1.22 | - | - | **Phones fixed** (was 1.65, off cloth_*); short on an iPad |
| table/cloth_* | 2000x1760 | - | - | - | - | 1.60 | - | - | - | Only behind the tutorial on an iPad, where no sharper copy reaches the edges |
| room/person_nightcap, person_topper, person_cone | 312x421 | 1.17 | 1.29 | 1.20 | 1.45 | 1.05 | 1.43 | 1.04 | 1.59 | Short on phones |
| room/*_mid (4) | 1950x1344 | - | - | - | - | 1.54 | - | 1.48 | - | A plain wall |
| table/sharp/head_large_* | 3520x2816 | 0.77 | 0.85 | - | 0.95 | - | - | 0.85 | 1.51 | Short at 2560 only |
| table/bust_left | 300x348 | 0.86 | 0.94 | - | 1.03 | 0.99 | - | 0.97 | 1.36 | Short at 2560 only |
| home/object_bots_head | 331x369 | 0.62 | 0.67 | - | 0.73 | 0.80 | - | 0.80 | 1.36 | Short at 2560 only |
| public/logo | 780x508 | 0.64 | 0.71 | 0.94 | 0.77 | 0.68 | 0.98 | 0.71 | 1.27 | Short at 2560 only |
| cards/faces | 372x596 | 0.66 | 0.78 | 0.73 | 0.81 | 0.80 | 0.89 | 0.76 | 1.22 | Short at 2560 only |
| room/link_* | 256x158 | 0.73 | 0.80 | 0.80 | 0.87 | 0.77 | 0.77 | 0.73 | 1.16 | Short at 2560 only |
| home/object_passAndPlay | 426x501 | 0.47 | 0.52 | 0.25 | 0.56 | 0.61 | 0.24 | 0.61 | 1.04 | Enough |
| cards/large/stock | 704x990 | 0.48 | 0.57 | 0.63 | 0.59 | 0.59 | 0.66 | 0.58 | 0.93 | **Fixed** (512 wide, 1.28 at 2560) |
| table/sample_* | 630x420 | 0.51 | 0.51 | 0.56 | 0.59 | 0.53 | 0.96 | 0.50 | 0.68 | **Fixed** (480 wide, 1.26 on an iPad upright) |
| cards/large/back_* | 770x1078 | 0.51 | 0.57 | 0.73 | 0.60 | 0.80 | 0.44 | 0.79 | 0.98 | Enough |
| home/object_friends | 550x596 | 0.43 | 0.47 | 0.21 | 0.51 | 0.55 | 0.20 | 0.56 | 0.94 | Enough |
| medals/silver, bronze, last* | 168x168 | 0.58 | 0.62 | - | 0.70 | 0.66 | - | 0.65 | 0.91 | Enough; last* are drawn in the same place |
| table/person_* | 300x348 | 0.47 | 0.47 | 0.38 | 0.55 | 0.45 | 0.45 | 0.44 | 0.63 | Enough |

Icons, by the sizes the systems ask for: icon.png (1024) is what iOS and Android take; the Android layers
(512) are over the 432 of the densest screen; notification-icon.png (96) is exactly that screen's 24 dp;
splash-icon.png (512) is drawn 100 points wide, 400 pixels at most.

## Only while something moves, or for a moment

| Picture | Ships | Pro | Max | Android | iPad | 1440 | 2560 | When |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| home/opening (derived) | 926x1149, one sheet | 1.47 | 1.61 | 1.76 | 1.64 | 1.71 | 3.05 | The opening builds the logo. The finished logo is a picture of its own |
| reactions/* (derived) | 224x224 | 0.57 | 0.64 | 0.75 | 0.84 | 0.82 | 1.32 | 2 s at a seat; short at 2560 only |
| medals/silver, bronze | 168x168 | 0.68 | 0.73 | 0.83 | 0.78 | 0.77 | 1.07 | The pulse adds 18% for an instant |

## What was fixed, and out of what

- **table/sharp/tall_***: a phone held upright drew the table behind Personalise from the 2-pixel copy,
  because the 4-pixel one began below the window's top edge and ended above its foot. Cut anew, 440x880 units, by
  `scripts/art/table/finish.py` out of the shipped `table_large_*`. Nothing was enlarged.
- **table/sample_*, cards/large/stock***: baked again by the repo's own scripts at 630 and 704 across.
- **Selection**: `lib/sharp.ts` kept the soft copy for good where the sharp one came late.

## What can still be made from sources in the repo

Not made: each is a long Blender run, and the machine had no memory free for one. They matter at 2560 at 2x or on an iPad only.

| Picture | Wanted | How |
| --- | --- | --- |
| table_large_*, head_large_* at 2560 | 6698x4567 and 5320x4256; so 8 and 13 pixels to a unit, as copies of their own for the web | `scripts/art/table/cloth.py`, its `PIECES`, then `finish.py`; 12 renders |
| tall_* on an iPad | 6.5 pixels to a unit, 2860x5720 | The same `table` render at 8 |
| cards/faces at 2560 | 452x725 | `PX=725 python scripts/art/cards/crowned.py`; 26 renders |

`room/link_*` has a scene on `main` (`scripts/art/scenes/link.py`), but it draws another link: rounder ends,
another pink. The shipped ones stay until their own scene turns up.

## What needs a new export: no source in the repo, in git history or on GitHub

Every earlier version of these files in git history is as small or smaller, and another drawing. "Phones, tablets,
1440" is the largest any of them needs; the last column serves every screen measured. Keep the framing and the transparent margins.

| Picture | Ships | Phones, tablets, 1440 | Every screen |
| --- | --- | --- | --- |
| room/person_horns | 312x421 | 765x1033 | 1011x1364 |
| room/person_crown, bot_crown, bot_nightcap, bot_cone | 312x421 | 568x766 | 857x1157 |
| room/person_nightcap, person_topper, person_cone (and any other portrait of the set) | 312x421 | 452x610 | 495x668; 1011x1364 to match the set |
| room/frame | 420x576 | 800x1096 | 1056x1449 |
| home/front_online, front_bots | 605x829 | 1006x1378 | 1702x2332 |
| home/front_friends, front_passAndPlay, wait_friends, wait_passAndPlay | 605x829 | 890x1219 | 1507x2064 |
| home/wait_online, wait_bots | 605x829 | 789x1081 | 1337x1831 |
| home/object_online | 475x436 | 789x724 | 1337x1227 |
| home/object_bots; its head | 543x745; 331x369 | 797x1093; enough | 1349x1851; 449x500 |
| table/bust_right, and bust_left and bust_top to match | 300x348 | 489x568 | 692x803 |
| table/bot_cone, and bot_topper to match | 300x348 | 487x565 | 644x747 |
| table/bomb_*, royal_en/it/sq, run_* | 156 high | 244 high | 323 high |
| table/won_* | 160 high | 200 high | 265 high |
| medals/gold, and the others to match | 168x168 | 238x238 | 315x315 |
| room/suit_* | 168x168 | 232x232 | 349x349 |
| reactions/* | 224x224 | enough | 295x295 |
| home/opening | 926x1149 | 1630x2023 | 2825x3505 |
| public/logo | 780x508 | enough | 988x644 |
| home/room_* | 2532x1170 | 6710x3101, and an upright cut of its own: drawn 4303 high on a Pro Max held upright | 9349x4321 |
| room/*_wide; *_mid; *_tall | 2532x1208; 1950x1344; 1170x2527 | 3203x1529; 2995x2064; 2064x4458 | 6037x2880; as before; as before |

The rooms are smooth walls saved at 0.07 to 0.13 bits a pixel, so an export of them wants less compression as much as more pixels.
Two sizes of a picture can ship side by side: `inTwo` and `useSharp` (`lib/sharp.ts`) pick by the screen.
