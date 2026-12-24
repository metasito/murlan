import React from "react";
import { Track } from "@/components/parts/Track";

interface SegmentedControlProps<K extends string> {
  segments: readonly { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
  testID?: string;
}

/** A row of mutually exclusive views of one screen, exposed as tabs. */
export function SegmentedControl<K extends string>({ segments, selected, onSelect, testID }: SegmentedControlProps<K>) {
  return (
    <Track
      views
      options={segments.map(({ key, label }) => ({ value: key, label, testID: testID && `${testID}-${key}` }))}
      value={selected}
      onChange={onSelect}
      testID={testID}
    />
  );
}
