# The pictures' sources

Every drawn picture under `assets/images/`, as a scene and the step that makes the shipped file of it. Nothing was downloaded
but the two typefaces named under [Licences](#licences). The renders in between are not kept: they come to several hundred
megabytes, and these scenes make them again.

```sh
python3 -m venv /tmp/art && /tmp/art/bin/pip install bpy numpy pillow shapely fonttools brotli
cd scripts/art/menus
/tmp/art/bin/python things.py bots /tmp/renders          # <scene>.py <name> <renders> [px] [samples]
/tmp/art/bin/python finish.py suits /tmp/renders ../../../assets/images
```

A scene without a name lists its names. `THREADS=2` holds Blender to so many. A render needs up to 3 GB, so run one at a time.
Small first: `things.py bots /tmp/renders 200 6` takes seconds and shows whether a change is right.

## Menus, rooms and match

`finish.py` reads every render it needs from one folder; its parts are the last column. In `<mode>`: `online`, `friends`,
`bots`, `pass`.

| Scene, in `menus/` | Names | Rendered at | Shipped as, in `assets/images/` | `finish.py` |
| --- | --- | --- | --- | --- |
| `players.py` | `<bot\|person>_<crown\|horns\|nightcap\|cone\|topper>` | 1040x1360 | `room/large/<name>` 800x1080; `table/large/<name>` and `bust_*` 600x696, `table/` the same 300x348 | `players` |
| | `<name>_left`, `<name>_right`, the same in the light of a lamp on that side | 520x680 | `table/large/lit_<name>`, `table/lit_<name>`; `table/lit_medal`, drawn by `finish.py` | `lit` |
| `things.py` | `<mode>`, `<mode>_inside`, `frame` | 1560x2040 | `home/large/front_*`, `wait_*` 1210x1658; `object_*`; `room/large/frame` 840x1152 | `panes`, then `node homecard.cjs <renders>`, then `cards` |
| | `bots_inside` | | `room/large/depth` 600x840 | `depth` |
| none | | | `home/large/shadow` 1440x1880 | `shadow` |
| `things.py` | `suit_<suit>`, `link_<white\|pink>` | 440, 640 wide | `room/suit_*` 400x400, `room/link_*` 600x372 | `suits` |
| `rooms.py` | `wide`, `mid`, `tall` | 3240, 3000, 2064 wide | `room/large/*_wide` 3204x1529, `*_mid` 2880x2065, `*_tall` 2064x2880 | `insides` |
| `rooms.py` | `wall_<mode>` | 6710 wide | the part of it that home shows: `home/large/room_*` 4096x1893, `home/room_*` 2880x1331 | `walls` |
| `words.py` | `bomb_*`, `royal_*`, `won_*`, `run_*` | 900 to 2621 wide | `table/<name>` 312 high, `won_*` 320, `run_*10` to `run_*13` 192, `run_*7` to `run_*9` 156 | `words` |
| `medals.py` | `gold`, `silver`, `bronze`, `last2` to `last4` | 480 | `medals/<name>` 320x320 | `medals` |
| `reactions.py` | `laugh`, `angry`, `shock`, `joker`, `fire`, `clap`, `bomb`, `crown` | 512 | `reactions/*` 224x224 | `reactions` |
| `opening.py` | `plate`, `letters` | 2000 wide | `home/opening` 1852x2298, cut by `components/openingArt.ts` | `opening` |
| `opening.py` | `logo`, `plate`, `letters` | 2000 wide | `public/logo` 780x508, `public/word` 1000x529 | `logo`, with `public` in place of `assets/images` |
| `opening.py` | `mark` | 1200 wide | the M of the app's icon | none: see below |

`store/art/` holds `bomb`, `crown`, `shock` and `laugh` of `reactions.py`, rendered at 1200 with 40 samples, cut to their edges and made
1000 on the longer side, for the store posters.

A picture in a `large/` folder has a smaller one of the same name above it, for a small screen (`inTwo` in `lib/sharp.ts`). It is
the same picture made smaller.

**The logo and the app's icon are approved as they are.** Their scene is here so that a larger one can be made, not so that they
can change. The icon's own layers were set by hand from `mark`, `hat.webp` and a blue ground, and have no step here.

`scene.py` and `moulded.py` hold what the scenes share. `homecard.cjs` needs the repo's Playwright.

## Tables and cards

| Script | Makes | Command |
| --- | --- | --- |
| `table/cloth.py`, `table/finish.py` | `table/cloth_*`, `table/sharp/*`, `table/lamp_*`, `table/sample_*` | in the head of `table/cloth.py` |
| `table/pieces.py`, `table/finish.py pieces` | `table/pieces` | in the head of `table/pieces.py` |
| `cards/crowned.py`, `cards/finish.py` | `cards/figures/*`: the courts, aces and jokers, set into their faces by `scripts/art/bake-card-art.mjs` | in the head of `cards/crowned.py` |
| `back_hat*.webp` | the hat on the cards' backs | inputs, drawn by hand |

## Licences

| What | Where from | Licence |
| --- | --- | --- |
| `menus/fonts/passion-one-900.woff2`: the logo's and the words' letters | Passion One Black, by Fontstage, from the npm package `@fontsource/passion-one` | SIL Open Font License 1.1, `menus/fonts/PassionOne.OFL.txt` |
| `assets/fonts/SpecialGothic_Title.ttf`: the medals' numerals | already the app's own typeface | SIL Open Font License 1.1, `assets/fonts/SpecialGothic.OFL.txt` |
| `menus/hat.webp`: the logo's hat | this game's earlier logo, recoloured and its edge cleaned | our own |

The OFL lets a commercial product use a typeface and asks that its licence travels with the font file. A rendered word carries none.
