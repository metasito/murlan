# Court card art

The twelve J/Q/K figures in `courts/`, drawn inside the card face by `components/CardView.tsx`.

## Licence

**Public domain.** From Byron Knoll's *Vector Playing Cards*
(<https://code.google.com/p/vector-playing-cards/>), mirrored at
[hayeah/playing-cards-assets](https://github.com/hayeah/playing-cards-assets),
which records the same provenance. No attribution is required and none is
claimed; the files here are cropped, recoloured and rasterised renderings of those SVGs.

## Regenerating

```bash
node scripts/build-court-art.mjs
```

The script downloads the source SVGs (~7.5 MB, not vendored), renders each in
Chromium and keeps the figure in its own frame. The card's paper and index go,
and so do the two large suit marks in the frame's corners: this app draws those
itself, in the colours of the deck the player chose. The figure is repainted in
the game's inks. `FRAME` in that script is what `COURT_ART_BOX` in
`components/cardFaceModel.ts` has the proportions of.

## Why bitmaps and not the SVGs

The detailed source SVGs are 0.4–1.1 MB each — 7.5 MB for twelve — and each is
thousands of paths, which `react-native-svg` would re-parse for every card on
screen. Rendered 192 px wide they are ~30 KB each and draw as a single texture.

The repository also has `simple/` variants at ~12 KB. They are not used: they
carry no figure at all, only the rank letter and a large suit symbol, and are
byte-identical between jack, queen and king of the same suit.

## Jokers (`jokers/`)

The source deck's joker is four suit symbols, identical in its red and black
variants, so the jokers do not come from it. Their art is the jester hat of the
Murlan Royale logo: the same 3D model as the app icon, rendered upright on a
transparent background at 1306 × 942 and downscaled to 360 × 260. The logo's
render studio lives with the brand sources, outside this repository.

- `joker_colored.webp` is the render as it is: garnet and gold.
- `joker_bw.webp` is the same pixels with luminance mapped from the card ink
  (`#26323C`) to silver — a monochrome print, as the black joker is in a
  printed deck.

They are not baked by `scripts/bake-card-art.mjs` and sit in their own folder,
so `tests/tooling/cardArt.test.ts` does not expect them. Without colour vision
the two are told apart by the star under the index: filled for the coloured
joker, open for the black one.

## Large backs (`large/`)

The five backs at 630 × 882, for the one page that shows a back as its subject.
`scripts/bake-card-art.mjs` bakes them with the table's backs, from the logo's
hat in `scripts/art/back_hat_large.webp`. The page requires them itself: they
stay out of `BACK_ART` in `components/CardView.tsx`, which loads with the table.
