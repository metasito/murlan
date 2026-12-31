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
| home/shadow | 1080x1410 | 1.01 | 1.11 | 1.04 | 1.21 | 1.31 | 1.07 | 1.32 | 2.23 | A blur; size does not show |
| home/room_* (4) | 4096x1893 on the web, 2532x1170 in the app | 0.96 | 1.05 | 2.28 | 1.17 | 1.63 | 2.18 | 1.42 | 2.28 | A plain wall: only the carved suit's edge shows it. Read the columns times 1.62 for the app |
| table/sharp/table_large_* | 3520x2400 | 0.88 | 0.97 | - | 1.09 | 1.01 | - | 1.00 | 1.90 | Short at 2560 only |
| table/light_groove, outline_*, royal suits (derived) | 900x956 | 0.88 | 0.97 | - | 1.09 | 1.01 | - | 1.00 | 1.90 | As the table |
| room/*_wide (4) | 3204x1529 | 0.82 | 0.89 | - | 1.00 | - | - | - | 1.88 | A plain wall; short at 2560 |
| room/depth | 600x840 | 1.03 | 1.13 | 0.92 | 1.23 | 1.18 | 1.00 | 1.17 | 1.63 | A blur; size does not show |
| table/sharp/tall_* | 1760x3520 | - | - | 0.82 | - | 1.62 | 1.22 | - | - | **Phones fixed** (was 1.65, off cloth_*); short on an iPad |
| table/cloth_* | 2000x1760 | - | - | - | - | 1.60 | - | - | - | Only behind the tutorial on an iPad, where no sharper copy reaches the edges |
| table/sharp/head_large_* | 3520x2816 | 0.77 | 0.85 | - | 0.95 | - | - | 0.85 | 1.51 | Short at 2560 only |
| home/object_online | 950x872 | 0.64 | 0.70 | 0.66 | 0.77 | 0.83 | 0.68 | 0.83 | 1.41 | Short at 2560 only |
| home/front_online, front_bots | 1210x1658 | 0.64 | 0.70 | 0.66 | 0.77 | 0.83 | 0.68 | 0.83 | 1.41 | Short at 2560 only |
| public/logo | 780x508 | 0.64 | 0.71 | 0.94 | 0.77 | 0.68 | 0.98 | 0.71 | 1.27 | Short at 2560 only |
| room/person_horns | 800x1080 | 0.80 | 0.87 | 0.71 | 0.96 | 0.92 | 0.78 | 0.90 | 1.26 | Enough but at 2560 |
| room/frame | 840x1152 | 0.80 | 0.87 | 0.71 | 0.95 | 0.92 | 0.78 | 0.90 | 1.25 | Short at 2560 only |
| home/front_friends, front_passAndPlay, wait_friends, wait_passAndPlay | 1210x1658 | 0.56 | 0.62 | 0.62 | 0.68 | 0.73 | 0.65 | 0.73 | 1.25 | Short at 2560 only |
| home/object_bots | 1086x1490 | 0.56 | 0.61 | 0.58 | 0.68 | 0.73 | 0.60 | 0.73 | 1.24 | Short at 2560 only |
| cards/faces | 372x596 | 0.66 | 0.78 | 0.73 | 0.81 | 0.80 | 0.89 | 0.76 | 1.22 | Short at 2560 only |
| table/bust_right | 600x696 | 0.68 | 0.74 | 0.64 | 0.81 | 0.81 | 0.81 | 0.80 | 1.16 | Short at 2560 only |
| home/wait_online, wait_bots | 1210x1658 | 0.50 | 0.55 | 0.59 | 0.60 | 0.65 | 0.61 | 0.65 | 1.10 | Short at 2560 only |
| room/person_crown | 800x1080 | 0.46 | 0.50 | 0.47 | 0.57 | 0.71 | 0.56 | 0.67 | 1.07 | Short at 2560 only |
| room/bot_crown, bot_nightcap, bot_cone | 800x1080 | 0.36 | 0.39 | 0.44 | 0.43 | 0.71 | 0.43 | 0.67 | 1.07 | Short at 2560 only |
| table/bot_cone | 600x696 | 0.68 | 0.74 | - | 0.81 | 0.78 | - | 0.77 | 1.07 | Short at 2560 only |
| table/bomb_*, royal_*, run_* words (derived) | 312 high | 0.66 | 0.71 | - | 0.78 | 0.75 | - | 0.74 | 1.03 | Short at 2560 only, for about a second. A run's bare count is 0.62 of these |
| room/*_tall (4) | 2064x2880, stretched as it is drawn | - | - | 0.64 | - | - | 1.00 | - | - | Enough |
| room/*_mid (4) | 2880x2065 | - | - | - | - | 1.00 | - | 0.96 | - | Enough |
| medals/gold | 320x320 | 0.62 | 0.68 | - | 0.75 | 0.71 | - | 0.70 | 0.99 | Enough |
| cards/large/back_* | 770x1078 | 0.51 | 0.57 | 0.73 | 0.60 | 0.80 | 0.44 | 0.79 | 0.98 | Enough |
| table/sample_* | 630x420 | 0.51 | 0.51 | 0.56 | 0.59 | 0.53 | 0.96 | 0.50 | 0.68 | **Fixed** (480 wide, 1.26 on an iPad upright) |
| cards/large/stock | 704x990 | 0.48 | 0.57 | 0.63 | 0.59 | 0.59 | 0.66 | 0.58 | 0.93 | **Fixed** (512 wide, 1.28 at 2560) |
| room/suit_* | 400x400 | 0.29 | 0.32 | 0.38 | 0.35 | 0.58 | 0.43 | 0.55 | 0.87 | Enough |
| table/won_it | 1166x320 | 0.53 | 0.57 | - | 0.62 | 0.60 | - | 0.59 | 0.82 | Enough; won_en and won_sq are as high |
| table/bust_left | 600x696 | 0.43 | 0.47 | - | 0.52 | 0.49 | - | 0.48 | 0.68 | Enough |
| home/object_bots_head | 662x738 | 0.31 | 0.34 | - | 0.36 | 0.40 | - | 0.40 | 0.68 | Enough |
| room/person_nightcap, person_topper, person_cone | 800x1080 | 0.46 | 0.50 | 0.47 | 0.57 | 0.41 | 0.56 | 0.41 | 0.62 | Enough |
| home/object_passAndPlay | 852x1002 | 0.23 | 0.26 | 0.12 | 0.28 | 0.30 | 0.12 | 0.30 | 0.52 | Enough |
| room/link_* | 600x372 | 0.31 | 0.34 | 0.34 | 0.37 | 0.33 | 0.33 | 0.31 | 0.49 | Enough |
| medals/silver, bronze, last* | 320x320 | 0.30 | 0.33 | - | 0.37 | 0.35 | - | 0.34 | 0.48 | Enough; last* are drawn in the same place |
| home/object_friends | 1100x1192 | 0.21 | 0.23 | 0.10 | 0.26 | 0.28 | 0.10 | 0.28 | 0.47 | Enough |
| table/person_* | 600x696 | 0.23 | 0.23 | 0.19 | 0.28 | 0.23 | 0.23 | 0.22 | 0.32 | Enough |

Icons, by the sizes the systems ask for: icon.png (1024) is what iOS and Android take; the Android layers
(512) are over the 432 of the densest screen; notification-icon.png (96) is exactly that screen's 24 dp;
splash-icon.png (512) is drawn 100 points wide, 400 pixels at most.

## Only while something moves, or for a moment

| Picture | Ships | Pro | Max | Android | iPad | 1440 | 2560 | When |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| home/opening (derived) | 1852x2298, one sheet | 0.73 | 0.81 | 0.88 | 0.82 | 0.85 | 1.52 | The opening builds the logo. The finished logo is a picture of its own |
| reactions/* (derived) | 224x224 | 0.57 | 0.64 | 0.75 | 0.84 | 0.82 | 1.32 | 2 s at a seat; short at 2560 only |
| medals/silver, bronze | 320x320 | 0.36 | 0.38 | 0.44 | 0.41 | 0.40 | 0.56 | The pulse adds 18% for an instant |

## What was made again, and out of what

- **Every drawn picture of the menus, the rooms and the match**, out of their own scenes, which are in `scripts/art/` now
  with a README that gives each one's command, size and output. The larger of a picture's two sizes is the one named above;
  the smaller stays for small screens (`inTwo` and `useSharp`, `lib/sharp.ts`). The look is unchanged.
- **table/sharp/tall_***: a phone held upright drew the table behind Personalise from the 2-pixel copy,
  because the 4-pixel one began below the window's top edge and ended above its foot. Cut anew, 440x880 units, by
  `scripts/art/table/finish.py` out of the shipped `table_large_*`. Nothing was enlarged.
- **table/sample_*, cards/large/stock***: baked again by the repo's own scripts at 630 and 704 across.
- **Selection**: `lib/sharp.ts` kept the soft copy for good where the sharp one came late.

The columns of a picture made again are the first measurement divided by how much it grew, not a new measurement.
`tests/e2e/sharpArrives.spec.ts` measures a 1920x1080 window at 1x, an iPhone 17 Pro and an iPad 13" on every run.

## What is still short, and why

Named in `tools/ci/pictureDebt.json`, which that check reads: no picture may be drawn wider than its entry says.

| Picture | Ships | Wanted on phones, tablets, 1440 | Why not |
| --- | --- | --- | --- |
| home/large/room_*, on a 13" iPad | 4096x1893 | 4467x2064 | 1.09 times. 4096 is the most every GPU takes in one piece, and the home pictures' budget (`scripts/build/asset-budget.mjs`) |
| home/room_*, in the app on an Android phone of 1440 lines | 2880x1331 | 3203x1480 | 1.11 times. An app keeps all four decoded, and every phone would pay for the few that show it |
| room/large/depth | 600x840 | 740x1036 | A blur: more pixels would not show |

**2026-12-31, the walls and the cloths.** What each lacked was less a larger picture than the right piece of it:

- **home/room_*** held the whole wall, and home showed two thirds of it each way. They hold that part alone now, rendered again
  at 6710 for the whole wall: 2880x1331 for a phone, where 4303x1989 was wanted of the whole one, in 15 MB decoded, and 4096x1893 for
  everything larger, the app on a tablet too. A phone's app keeps the small one: an Android phone set to 1440 lines draws it 1.11 times.
- **home/large/shadow** is drawn at 1440x1880 by its own script.
- **table/sharp/head_*** began 4 units below the top of a tablet's window behind Personalise, and **table_*** ended 1.4 above the
  foot of a tablet's browser in the lesson, so both fell back to `tall_*` and `cloth_*`. They begin and end past them now. Nothing
  drew `tall_*` any more, with every page lying down, and it is gone. A 5:4 window at 2x is the one still drawn from `cloth_*`, 1.49 times.

At 2560 at 2x these would want more: `table_large_*` and `head_large_*` 6698x4567 and 5320x4256, `cards/faces` 452x725,
`home/front_*` 1702x2332, `home/object_online` 1337x1227, `home/object_bots` 1349x1851, `room/person_horns` 1011x1364, the
other portraits 857x1157, `room/frame` 1056x1449, `table/bust_*` 692x803, the words 323 high, `room/*_wide` 6037x2880,
`home/opening` 2825x3505, `reactions/*` 295x295, `public/logo` 988x644. All of them have their scene.

The rooms are smooth walls: under quality 80 their slow shades fall into blocks, so they are squeezed no further.
