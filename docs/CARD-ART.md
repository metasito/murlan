# Card face art

One flat picture for each jack, queen, king and ace and for each joker (`faces/`), drawn inside the
face by `FacePicture` in `components/CardView.tsx`. `*_blue` and `*_green` are the diamonds and clubs
of a four-colour deck. Ranks, suits and pips are paths, not pictures.

A king wears a tall closed crown of gold, a queen a low open diadem of silver with pearls, a jack a
cap with a gold feather, each over its enamel suit. An ace is the suit alone. A joker is the star of
its index in the jester's hat. Without colour vision the jokers are told apart by that index star:
filled for the coloured joker, open for the black one.

## Origin

Our own: modelled and rendered for this game in Blender, under the light of the menu's figures.
Nothing in them is taken from another deck, font or model, so there is no licence to carry.

## Rendering them anew

With Python 3.13 and `pip install bpy==5.3.1 pillow shapely numpy`, from `scripts/art/cards/`:

    python crowned.py /tmp/faces [NAME ...]        # one render each, 2 to 3 minutes on two cores
    python finish.py /tmp/faces ../../../assets/images/cards/faces

`studio.py` holds the shapes, the enamel and the light; `crowned.py` the pictures; `finish.py` the
shadow, the size and the quality. Where a face puts its picture is `PICTURE_BOX` in
`components/cardFaceModel.ts`.

## Large sheets (`large/`)

The five backs at 770 × 1078 and the stock at 704 wide, for a card drawn past the table's own
size: the back chosen, the one behind a portrait, and every card at the table of a large window.
`scripts/bake-card-art.mjs` bakes them with the table's, the backs from the logo's hat in
`scripts/art/back_hat_large.webp`; `lib/sharp.ts` chooses by the size drawn and the screen's density.
