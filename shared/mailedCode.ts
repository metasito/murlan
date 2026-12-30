/** Every code sent by email has this many characters. */
export const MAILED_CODE_LENGTH = 8;

const HALF = MAILED_CODE_LENGTH / 2;

/** As the mail shows it, in two halves. */
export const showMailedCode = (code: string): string => `${code.slice(0, HALF)}-${code.slice(HALF)}`;

/** The code however it was typed or pasted: in either case, with spaces or any dash in it. */
export const normaliseMailedCode = (typed: string): string => typed.replace(/[\s\p{Dash_Punctuation}]/gu, "").toUpperCase();
