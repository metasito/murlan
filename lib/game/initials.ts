/** A name's monogram, the letter every player disc draws: its first character, as a capital. */
export function nameInitial(name: string): string {
  return [...name.trim()][0]?.toLocaleUpperCase() ?? "";
}
