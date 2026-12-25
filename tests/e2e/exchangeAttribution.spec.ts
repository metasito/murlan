// tests/e2e/exchangeAttribution.spec.ts — who gave what to whom is read off the pile and the seats, the winner's
// own table (helpers/exchangeFrames).
import { test, expect } from "./fixtures";
import { tap } from "./helpers/press";
import { HAND_CARDS } from "./helpers/selectors";
import { LEG } from "../../lib/timeline/exchangeTimeline";
import { CEREMONY_GONE, checkGlow, checkLeg, FRAME, type Frame, GLOW_GONE, open, run, save, SLACK, table, TO_LOSER, TO_WINNER, X } from "./helpers/exchangeFrames";

test.describe.configure({ timeout: 240_000 });

test("the winner watches the loser's card rest on the pile, then gives its own", async ({ page, baseURL }) => {
  await open(page, baseURL!, save(0, 1, [["2_spades", "5_hearts", "K_spades"], ["J_hearts", "Q_diamonds"], ["7_clubs", "8_clubs"]]));
  await table(page);
  const frames: Frame[] = [];
  await run(page, X.beat + LEG.end + X.highlight + 2 * SLACK, frames, GLOW_GONE);
  const receive = checkLeg(frames, { id: TO_WINNER, giver: "Luan", receiver: "Ana", label: "Luan ti dà 2♠", viewer: "Ana" });

  await tap(page, page.locator(HAND_CARDS).and(page.getByRole("button", { name: "5 di Cuori", exact: true })));
  await tap(page, page.getByTestId("btn-gioca"));
  const at = frames.length;
  await run(page, X.giveWait + LEG.end + 20 * FRAME, frames);
  const give = checkLeg(frames.slice(at - 1), { id: TO_LOSER, giver: "Ana", receiver: "Luan", label: "Dai 5♥ a Luan", viewer: "Ana" });
  const from = frames.slice(at - 1);
  expect(from[give.i0 - 1].hand, "the given card stays in the hand until its leg lifts it").toContain("5 di Cuori");
  expect(from[give.i0].hand, "and leaves it on that leg's first frame").not.toContain("5 di Cuori");
  checkGlow(frames, receive.landed);
});

test("the loser's card lifts out of its hand, and the winner's comes back to it", async ({ page, baseURL }) => {
  await open(page, baseURL!, save(1, 0, [["5_hearts", "K_spades"], ["2_spades", "6_diamonds", "K_diamonds"], ["7_clubs", "8_clubs"]]), true);
  await table(page);
  const frames: Frame[] = [];
  await run(page, X.beat + 2 * (LEG.end + X.read) + X.giveWait + 2 * SLACK, frames, CEREMONY_GONE);
  const receive = checkLeg(frames, { id: TO_WINNER, giver: "Ana", receiver: "Luan", label: "Dai 2♠ a Luan", viewer: "Ana" });
  expect(frames[receive.i0 - 1].hand, "the taken card is still drawn in the loser's hand").toContain("2 di Picche");
  expect(frames[receive.i0].hand, "until its leg's first frame").not.toContain("2 di Picche");
  const give = checkLeg(frames, { id: TO_LOSER, giver: "Luan", receiver: "Ana", label: "Luan ti dà 6♦", viewer: "Ana" });
  expect(frames[give.i0].t - frames[receive.landed].t, "the give waits for the receive's read").toBeGreaterThanOrEqual(X.read);
  checkGlow(frames, give.landed);
});
