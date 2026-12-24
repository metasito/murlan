import React from 'react';
import { OpponentSeat as Seat } from '@/components/table/seats';
import { seatLines, tableLayout } from '@/components/tableLayout';

/** The table a phone lays out, whose seats a test mounts on their own. */
export const LAYOUT = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } });

type SeatProps = React.ComponentProps<typeof Seat>;

/** A seat at the place that table gives it. */
export function OpponentSeat(props: Omit<SeatProps, 'at' | 'nameLine' | 'markLine'>) {
  const lines = seatLines(LAYOUT, props.place, LAYOUT.pill.right - LAYOUT.pill.restW * LAYOUT.pill.scale);
  return <Seat scale={LAYOUT.scale} {...props} at={LAYOUT.seats[props.place]} nameLine={lines.name} markLine={lines.mark} />;
}
