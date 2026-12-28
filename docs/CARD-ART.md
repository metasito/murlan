# Card face art

One flat picture for each of the 54 cards (`assets/images/cards/faces/`), paper, marks and figure in one, drawn by
`FacePicture` in `components/CardView.tsx`. `*_blue` and `*_green` are the diamonds and clubs of a four-colour deck. Each is
416 wide and the only copy, for every size a card is drawn at. Until it has loaded its rank and suit stand flat in its place.

The ranks, suits and pips are drops of lacquer raised on white paper, the enamel of the figures. Where they stand and what
they look like from above is `components/cardFaceModel.ts`; `scripts/art/cards/lacquer.py` raises and lights each once, on one
sheet; `scripts/bake-card-art.mjs` puts them in place in their suit's colour and lays the figure over them.

A king wears a tall closed crown of gold, a queen a low open diadem of silver with pearls, a jack a
cap with a gold feather, each over its enamel suit. An ace is the suit alone. A joker is the star of
its index in the jester's hat. Without colour vision the jokers are told apart by that index star:
filled for the coloured joker, open for the black one.

## Origin

Our own: modelled and rendered for this game in Blender, under the light of the menu's figures. No texture, model or deck
of anyone else's is in them. The numerals are outlines of the app's font (`components/rankGlyphs.generated.ts`).

## Rendering them anew

With Python 3.13 and `pip install bpy==5.3.1 pillow shapely numpy`, from `scripts/art/cards/`:

    python crowned.py /tmp/faces [NAME ...]        # one render each, 2 to 3 minutes on two cores
    python finish.py /tmp/faces figures

and for the marks, about ten minutes:

    node lacquer.mjs /tmp/marks.png && python lacquer.py /tmp/marks.png lacquer.webp

Either way `node scripts/bake-card-art.mjs` then makes the faces.

## The light over the hand

As the viewer's lamp comes up it runs once over their hand, and only the lacquer's edges mirror it
(`components/table/handGlint.tsx`). `lacquer.py` renders the same marks a second time under a lamp passing on
either side, into `glint.webp`; the bake keeps the crest of each edge, in gold. They are two small sheets in
`assets/images/cards/` (`components/table/glintSheet.ts`): `glint_corners.webp`, every card's rank and suit twice, lit
from its left and from its right, and `glint_edge.webp`, one gilt edge for every card with its bloom on the cloth, which
is what the eye catches on a phone. Pips, figures and jokers have only that edge. Paper stays paper, and no ink is made
paler.

## Backs

The five backs in the table's three densities, and at 770 × 1078 (`large/`) for one drawn past the table's own size: the back
chosen, the one behind a portrait, and the opponents' at the table of a large window. `scripts/bake-card-art.mjs` bakes them
from the logo's hat in `scripts/art/back_hat*.webp`; `lib/sharp.ts` chooses by the size drawn and the screen's density.
