import { screen } from '@testing-library/react-native';

/** The viewer's own seconds as the ring round GIOCA draws them, null where it is not drawn. */
export function keyClockSeconds(total: number): number | null {
  const ring = screen.queryByTestId('key-clock-left', { includeHiddenElements: true });
  if (!ring) return null;
  const dash = ring.props.strokeDasharray as (number | string)[] | undefined | null;
  return dash ? Math.round((total * Number(dash[0])) / Number(dash[1])) : total;
}
