# Card face art

One flat picture for each of the 54 cards (`assets/images/cards/faces/`), paper, marks and figure in one, drawn by
`FacePicture` in `components/CardView.tsx`. `*_blue` and `*_green` are the diamonds and clubs of a four-colour deck. Each is
416 wide and the only copy, for every size a card is drawn at. Until it has loaded its rank and suit stand flat in its place.

The paper is clean white where the lamp over the table falls on it, and goes off down the card and at its cut edge. The ranks,
suits, pips and figures are enamel set into it: a shade under the rim nearest the lamp, the lamp along the inside of that rim, a
thin bright lip on the far one, and a contact shade on the paper. `scripts/art/cards/inlay.mjs` is that light, the same for all of
them; `components/cardFaceModel.ts` says where the marks stand and what their outlines are; `scripts/bake-card-art.mjs` makes the faces.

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

and for the light over the hand, about ten minutes:

    node lacquer.mjs /tmp/marks.png && python lacquer.py /tmp/marks.png glint.webp

Either way `node scripts/bake-card-art.mjs` then makes the pictures. The marks need no render of their own.

## The light over the hand

As the viewer's lamp comes up it runs once over their hand, and only the enamel's edges mirror it
(`components/table/handGlint.tsx`). `lacquer.py` renders the marks, raised as drops, under a lamp passing on
either side, into `glint.webp`; the bake keeps the crest of each edge, in gold. They are two small sheets in
`assets/images/cards/` (`components/table/glintSheet.ts`): `glint_corners.webp`, every card's rank and suit twice, lit
from its left and from its right, and `glint_edge.webp`, one gilt edge for every card with its bloom on the cloth, which
is what the eye catches on a phone. Pips, figures and jokers have only that edge. Paper stays paper, and no ink is made
paler.

## Backs

The five backs in the table's three densities, and at 770 × 1078 (`large/`) for one drawn past the table's own size: the back
chosen, the one behind a portrait, and the opponents' at the table of a large window. `scripts/bake-card-art.mjs` bakes them
from the logo's hat in `scripts/art/back_hat*.webp`; `lib/sharp.ts` chooses by the size drawn and the screen's density.
