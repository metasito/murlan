import { useRef, type RefObject } from "react";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useTranslation } from "@/lib/i18n";
import { byTestId, restoreFocus } from "@/lib/focus";
import { A11yStatus } from "@/lib/a11y";
import { roundNoteShown, roundVoteShown } from "@/lib/timeline/roundEnding";
import { OnwardKey } from "./actions";
import type { CountdownClock } from "./countdown";
import type { RoundVoteNote } from "./notices/netNotes";

const CONTINUE = "round-result-continue";
const FOCUS_SHOWN = [byTestId(CONTINUE)];

/** The one way on from a round: the viewer's own to take where they move the table on, else their vote for the next. */
export function RoundOnward({ vote, clock, onContinue, touchSpent, spoken, ending, ...key }: {
  vote: RoundVoteNote | null;
  /** What is left before the table moves on without the viewer. */
  clock?: CountdownClock;
  onContinue?: () => void;
  /** The touch under way already did something else: it settled the count or closed the panel. */
  touchSpent: RefObject<boolean>;
  /** What the round gave, which a reader who lands on the key hears again. */
  spoken: string;
  ending: SharedValue<number>;
  size: number;
  width: number;
  scale: number;
}) {
  const { t } = useTranslation();
  const spent = useRef(false);
  const voting = vote !== null;
  const style = useAnimatedStyle(() => {
    const shown = voting ? roundVoteShown(ending.value) : roundNoteShown(ending.value);
    return { opacity: shown, display: shown > 0 ? "flex" : "none" };
  });
  useAnimatedReaction(
    () => !voting && roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown && !was) scheduleOnRN(restoreFocus, FOCUS_SHOWN);
    }
  );
  return (
    <Animated.View testID={vote ? "round-vote" : "round-onward"} pointerEvents="box-none" style={style}>
      {vote ? (
        <>
          <A11yStatus label={vote.voted ? t("roundOverOverlay.waitingA11yLabel", { count: vote.votes, total: vote.total }) : ""} />
          <OnwardKey
            {...key}
            testID="btn-next-round"
            ready={vote}
            clock={clock}
            onPress={vote.onPress}
            a11yLabel={vote.voted ? t("roundOverOverlay.waitingA11yLabel", { count: vote.votes, total: vote.total }) : t("roundOverOverlay.nextRoundA11yLabel")}
          />
        </>
      ) : onContinue && (
        <OnwardKey
          {...key}
          testID={CONTINUE}
          clock={clock}
          onTouch={() => {
            spent.current = touchSpent.current;
          }}
          onPress={() => {
            if (!spent.current) onContinue();
            spent.current = false;
          }}
          a11yLabel={[spoken, t("result.nextRound")].filter(Boolean).join(". ")}
        />
      )}
    </Animated.View>
  );
}
