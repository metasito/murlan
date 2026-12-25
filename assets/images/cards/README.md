# Card face art

The pictures of the courts, aces (`courts/`) and jokers (`jokers/`), one flat picture a card, drawn
inside the face by `components/CardView.tsx`. `*_blue` and `*_green` are the diamonds and clubs of a
four-colour deck. Ranks, suits and pips are paths, not pictures.

## Origin

Our own: modelled and rendered for this game in Blender, in the same studio as the menu's figures.
Nothing in them is taken from another deck, font or model, so there is no licence to carry.

They are not baked by `scripts/bake-card-art.mjs` and sit in their own folder,
so `tests/tooling/cardArt.test.ts` does not expect them. Without colour vision
the two are told apart by the star under the index: filled for the coloured
joker, open for the black one.

## Large backs (`large/`)

The five backs at 630 × 882, for the one page that shows a back as its subject.
`scripts/bake-card-art.mjs` bakes them with the table's backs, from the logo's
hat in `scripts/art/back_hat_large.webp`. The page requires them itself: they
stay out of `BACK_ART` in `components/CardView.tsx`, which loads with the table.
