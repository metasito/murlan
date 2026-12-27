import { describe, it, expect } from "@jest/globals";
import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";

import { TeamDot, TeamRing } from "@/components/TeamMark";
import { TeamColor } from "@/lib/theme";
import { en } from "@/locales/en";

describe("a team's mark", () => {
  it("team A is a gold disc and team B a pewter diamond, each saying its team", async () => {
    const view = await render(
      <>
        <TeamDot team="A" size={10} />
        <TeamDot team="B" size={10} />
      </>
    );
    const a = view.getByTestId("team-mark-A");
    const b = view.getByTestId("team-mark-B");
    expect(StyleSheet.flatten(a.props.style)).toMatchObject({
      width: 10,
      borderRadius: 5,
      backgroundColor: TeamColor.A,
    });
    expect(StyleSheet.flatten(a.props.style).transform).toBeUndefined();
    const bStyle = StyleSheet.flatten(b.props.style);
    expect(bStyle.backgroundColor).toBe(TeamColor.B);
    expect(bStyle.transform).toEqual([{ rotate: "45deg" }]);
    expect(a.props.accessibilityLabel).toBe(en["team.label"].replace("{{team}}", "A"));
    expect(b.props.accessibilityLabel).toBe(en["team.label"].replace("{{team}}", "B"));
    await view.unmount();
  });

  it("a ringed figure carries its team's shape at the ring's head", async () => {
    const view = await render(
      <>
        <TeamRing team="A" size={40} stroke={2} />
        <TeamRing team="B" size={40} stroke={2} />
      </>
    );
    expect(view.getByTestId("team-mark-A")).toBeTruthy();
    expect(view.getByTestId("team-mark-B")).toBeTruthy();
    await view.unmount();
  });
});
