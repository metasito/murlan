# Operating a change

What to do to a screen before calling it done, for whoever changed it and for `ui-review` (rule 55 of
`docs/agents/RULES.md`). Read it when a change moves, opens, closes, waits or takes a press. No scanner stands in for this list.

**Pictures come from `node scripts/shot.mjs <name...> [--phone|--desktop] [--motion]`** (`--list` names the
screens and table states): it exports when the tree has moved and prints the saved paths. For anything
it cannot reach, write a check.

`scripts/dev/play-check.mjs` serves a web export with no Docker, opens a phone-sized page and films real
frames. Write the check in your scratch directory, look at the frames in order, and keep the ones you
hand to the reviewer.

## Do this to it

| To anything that… | Do | It is wrong when |
| --- | --- | --- |
| moves | Press the way back while it is still arriving. Press it again. Press something else. Do it five times fast. | it jumps, starts over, flashes, shows twice, or comes back after it left |
| covers the app at start | Press into it at several moments, not after it has settled (`settle: 0`) | it is seen over the next screen |
| is held | Hold it and compare with the frame before: every option, not the chosen one alone | nothing changed |
| is off or refused | Press it | nothing answers, or the reason is not where the eye is |
| leaves by itself | Open the menu, then the question the menu asks, and wait past its time | it went on behind them |
| waits on time | Look for what tells the player how long | nothing does |
| has a dragged part | Let go halfway; look at the first frame it is drawn in | it snaps, or is first drawn in the wrong place |
| fades or slides | Again with reduced motion | a dark or empty frame shows between two screens |
| has words | 568x320 in `it` and `sq` | a word splits, touches an edge, or is under 12 px |
| takes focus (web) | Tab through it, open it, leave it with Escape | a stop shows no gold ring, nothing is focused on open, or the place is lost on return |
| is spoken | Compare what is said with what is shown, in the empty and first states too | they disagree |

A play lands while another is in the air, a triple press plays once, and an interrupted room returns
from where it stood: these work today and a change to them is checked the same way.

## Numbers

Same scene, three fresh pages, median and spread, one thing changed at a time (rule 51 says at what
speed). A saving on the raster threads that leaves the main thread and the late frames alone is not one a
player sees. A browser without a GPU ranks two builds; it does not say how a phone runs.
