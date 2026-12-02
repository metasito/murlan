/**
 * True when a table was contested by enough real people to record in stats,
 * history and achievements. About what gets *recorded*, never what is allowed:
 * one human plus bots stays fully playable.
 *
 * The line is bot *majority* — an even split (1v1, 2v2) still counts. Seats
 * vacated mid-match count as bots, so having friends leave is not a route to
 * free points.
 */
export function isContestedTable(humanSeats: number, botSeats: number): boolean {
  return botSeats <= humanSeats;
}
