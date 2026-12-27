import { describe, it, expect } from "@jest/globals";
import React from "react";
import { render } from "@testing-library/react-native";

import { TableText } from "@/components/table/TableText";
import { GoldText } from "@/components/parts/GoldButton";
import { TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { sq } from "@/locales/sq";

describe("capped words shrink rather than split", () => {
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

  it("a gold key's words shrink to the shared floor", async () => {
    const view = await render(<GoldText text={sq["result.nextRound"]} size={19} />);
    const text = view.getByText(sq["result.nextRound"]);
    expect(text.props.numberOfLines).toBe(1);
    expect(text.props.adjustsFontSizeToFit).toBe(true);
    expect(text.props.minimumFontScale).toBe(TEXT_FIT_MIN_SCALE);
    await view.unmount();
  });
});
