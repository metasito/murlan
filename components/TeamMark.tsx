import { StyleSheet, View } from "react-native";
import { a11yGroup } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { TableLook, TeamColor, type Team } from "@/lib/theme";

/**
 * A team's mark, told apart by shape as well as colour: team A is a disc,
 * team B a diamond, so gold against pewter is never the only word. Static
 * views only — nothing here moves or costs a frame.
 */
export function TeamDot({ team, size }: { team: Team; size: number }) {
  const { t } = useTranslation();
  const side = team === "B" ? size * DIAMOND : size;
  return (
    <View
      testID={`team-mark-${team}`}
      {...a11yGroup(t("lobby.team", { team }))}
      style={{
        width: side,
        height: side,
        borderRadius: team === "B" ? size * CORNER : size / 2,
        backgroundColor: TeamColor[team],
        transform: team === "B" ? [{ rotate: "45deg" }] : undefined,
      }}
    />
  );
}

/** A figure ringed in its team's colour, with the team's shape struck at the ring's head. */
export function TeamRing({ team, size, stroke }: { team: Team; size: number; stroke: number }) {
  const { t } = useTranslation();
  const pip = stroke * PIP;
  const side = team === "B" ? pip * DIAMOND : pip;
  return (
    <View testID={`team-mark-${team}`} {...a11yGroup(t("lobby.team", { team }))} style={StyleSheet.absoluteFill}>
      <View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: size / 2, borderWidth: stroke, borderColor: TeamColor[team] },
        ]}
      />
      <View
        style={{
          position: "absolute",
          left: (size - side) / 2,
          top: -side / 2,
          width: side,
          height: side,
          borderRadius: team === "B" ? pip * CORNER : pip / 2,
          borderWidth: stroke / 2,
          borderColor: TableLook.ink,
          backgroundColor: TeamColor[team],
          transform: team === "B" ? [{ rotate: "45deg" }] : undefined,
        }}
      />
    </View>
  );
}

/** A diamond of this share of the disc's width reads the same size as the disc. */
const DIAMOND = 0.8;
const CORNER = 0.12;
/** The pip's width, in ring strokes. */
const PIP = 3.2;
