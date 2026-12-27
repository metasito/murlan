import { describe, it, expect, jest, afterEach } from "@jest/globals";
import React from "react";
import { render } from "@testing-library/react-native";
import { PixelRatio, StyleSheet } from "react-native";

import { TableText } from "@/components/table/TableText";
import { GoldText } from "@/components/parts/GoldButton";
import { TABLE_FONT_SCALE_MAX, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { sq } from "@/locales/sq";

describe("capped words shrink rather than split", () => {
  afterEach(() => { jest.restoreAllMocks(); });
  it("a capped table label shrinks to its box", async () => {
    const view = await render(<TableText numberOfLines={1}>{sq["result.nextRound"]}</TableText>);
    const text = view.getByText(sq["result.nextRound"]);
    expect(text.props.adjustsFontSizeToFit).toBe(true);
    expect(text.props.minimumFontScale).toBe(TEXT_FIT_MIN_SCALE);
    await view.unmount();
  });

  it("an uncapped table sentence keeps its size and wraps between words", async () => {
    const view = await render(<TableText>{sq["result.nextRound"]}</TableText>);
    expect(view.getByText(sq["result.nextRound"]).props.adjustsFontSizeToFit).toBe(false);
    await view.unmount();
  });

  it("table words grow by a third, and their line box grows with them", async () => {
    jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(3.1);
    const view = await render(<TableText style={{ fontSize: 16, lineHeight: 20 }}>{"Vazhdo"}</TableText>);
    const text = view.getByText("Vazhdo");
    expect(TABLE_FONT_SCALE_MAX).toBe(1.3);
    expect(text.props.maxFontSizeMultiplier).toBe(1.3);
    expect(StyleSheet.flatten(text.props.style).lineHeight).toBe(26);
    await view.unmount();
  });

  it("at the usual text size the line box is left exactly as drawn", async () => {
    jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(1);
    const view = await render(<TableText style={{ fontSize: 16, lineHeight: 20 }}>{"Vazhdo"}</TableText>);
    expect(StyleSheet.flatten(view.getByText("Vazhdo").props.style).lineHeight).toBe(20);
    await view.unmount();
  });

  it("a gold key's words shrink to the shared floor", async () => {
    const view = await render(<GoldText text={sq["result.nextRound"]} size={19} />);
    const text = view.getByText(sq["result.nextRound"]);
    expect(text.props.numberOfLines).toBe(1);
    expect(text.props.adjustsFontSizeToFit).toBe(true);
    expect(text.props.minimumFontScale).toBe(TEXT_FIT_MIN_SCALE);
    await view.unmount();
  });
});
