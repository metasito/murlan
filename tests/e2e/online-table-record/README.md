# The online table's record

What `tests/e2e/onlineTableSurvey.spec.ts` measured on the dealt online table at four viewports, and the
picture of each. The spec holds the app to `online-table.txt`, and holds the online table to the offline one
beside it, since both screens render one `<GameTable>`.

Rewrite the rows after a deliberate layout change, one size with `-g <viewport>`:

```sh
AUDIT_UPDATE=1 npx playwright test -c tests/e2e/playwright.config.ts onlineTableSurvey
```

Without `AUDIT_UPDATE=1` the spec only compares, and writes its pictures to the test's output directory. A red
CI run's measurements can be taken instead: `npm run regen -- --from-run <id>`.

## Reading `online-table.txt`

- A row is keyed by mode, viewport and `cards`: the leader of a fresh table is whichever seat was dealt the 3♠,
  and two of the four seats hold 14 cards where the others hold 13, so both counts have a row.
- `y=<top>..<bottom>(<n>%)` is the vertical extent of content: text and controls, never backgrounds.
- `emptyBand` is the gap between the lowest seat and the top of the hand. `tests/ui-rules/tableProportions.test.ts`
  pins it; the two tables could drift together.
- `handSlot` is the box the fan gives one hand card: full height, and only the width the next card leaves uncovered.
- `wide` names anything past the viewport's width, read twice 1.5 s apart so a bomb's flare is not counted.

The hand sits below the bottom edge by design (`HAND_CROP`, `components/seatLayout.ts`).
