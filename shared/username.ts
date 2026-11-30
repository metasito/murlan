// Read by `shared/httpSchemas.ts` and by the screens, so anything imported here is
// imported into the app bundle: keep it free of zod and drizzle.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;

/** Anchored, and deliberately not global: `.test` on a `/g` regex carries `lastIndex`. */
export const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

export type UsernameProblem = "tooShort" | "tooLong" | "invalidChars" | "notAllowed";

/** Which rule `name` breaks, or `null` if it breaks none. */
export function usernameProblem(name: string): UsernameProblem | null {
  if (name.length < USERNAME_MIN) return "tooShort";
  if (name.length > USERNAME_MAX) return "tooLong";
  if (!USERNAME_PATTERN.test(name)) return "invalidChars";
  if (isOffensiveUsername(name)) return "notAllowed";
  return null;
}

/**
 * Slurs and obscenities in English, Italian and Albanian that no innocent word contains, so they
 * are refused anywhere in a name.
 */
const ANYWHERE = [
  "fuck", "cocksuck", "nigger", "nigga", "faggot", "whore", "bitch", "bullshit", "shithead",
  "asshole", "dickhead", "pussy", "retard", "wanker", "jizz", "dildo", "blowjob", "handjob",
  "hitler", "tranny", "porn", "penis", "vagina", "titties", "boobs", "skank", "molest", "pedophil",
  "cazzo", "minchia", "stronz", "puttan", "fanculo", "coglion", "frocio", "ricchion",
  "mignotta", "zoccola", "pompino", "sborra", "porcodio", "dioporco", "porcamadonna", "bastard",
  "terrone",
  "qifsha", "qifshi", "qirje", "pidh", "bythqir", "pederast",
];

/**
 * Terms that sit inside innocent words (Scunthorpe, Dickens, Matsushita, magnifica, Troia,
 * therapist, Merdan, Kurvelesh, Klavir), so they are refused only as a whole word of the name.
 */
const WHOLE_WORD = new Set([
  "ass", "arse", "anal", "anus", "cunt", "cunts", "dick", "cock", "fag", "fags", "cum", "tits",
  "twat", "shit", "shits", "piss", "wank", "slut", "sluts", "rape", "rapist", "nazi", "kike",
  "spic", "chink", "gook", "coon", "kkk", "fuk", "fck",
  "figa", "fica", "culo", "troia", "negro", "froci", "cazzi", "merda",
  "kar", "qij", "qija", "qire", "mut", "byth", "bytha", "kurva", "kurve", "lavire",
]);

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a" };

function unleet(text: string): string {
  return text.toLowerCase().replace(/[013457@]/g, (c) => LEET[c]!);
}

/** True when `name` carries a slur or obscenity, read through case, separators and leetspeak. */
export function isOffensiveUsername(name: string): boolean {
  const squashed = unleet(name).replace(/_/g, "");
  if (ANYWHERE.some((term) => squashed.includes(term))) return true;
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .split("_")
    .flatMap((word) => [unleet(word), unleet(word.replace(/^\d+|\d+$/g, ""))]);
  return [squashed, ...words].some((word) => WHOLE_WORD.has(word));
}
