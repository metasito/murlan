/** Resumes the saved match, or drops the save the session could not take, which hides the Resume tile. */
export function resumeOrDiscard(session: { resumeGame: () => boolean; resetGame: () => void }): boolean {
  if (session.resumeGame()) return true;
  session.resetGame();
  return false;
}
