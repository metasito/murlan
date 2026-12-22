// Read by `shared/httpSchemas.ts`, which the app bundle imports: keep it free of zod and drizzle.

import { PASSWORD_MAX, PASSWORD_MIN } from "./passwordLength.ts";

/**
 * The most used passwords from the published breach top lists, plus Italian and Albanian ones,
 * lowercase. Only entries at least `PASSWORD_MIN` long: a shorter one is refused before it is
 * looked up.
 */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "password!", "password1!",
  "password01", "password2", "passw0rd", "passw0rd1", "p@ssw0rd", "p@ssw0rd1", "p@ssword", "p4ssword",
  "pa55word", "pass1234", "passpass", "passwort", "motdepasse", "contrasena",
  "12345678", "123456789", "1234567890", "12345678910", "0987654321", "987654321", "9876543210",
  "87654321", "11111111", "22222222", "33333333", "44444444", "55555555", "66666666", "77777777",
  "88888888", "99999999", "00000000", "12341234", "11223344", "12121212", "123123123", "12344321",
  "147258369", "159753456", "123456789a", "a123456789", "a1234567", "a12345678", "aa123456",
  "1234qwer", "qwer1234", "q1w2e3r4", "q1w2e3r4t5", "q1w2e3r4t5y6", "1q2w3e4r", "1q2w3e4r5t",
  "1q2w3e4r5t6y", "1qaz2wsx", "1qazxsw2", "zaq12wsx", "zaq1zaq1", "qazwsxedc", "qazwsx123",
  "qweasdzxc", "123qweasd", "123qwe123", "qwe12345", "qwe123qwe", "qweqweqwe", "asdasdasd",
  "zxczxczxc", "qwertyui", "qwertyuiop", "qwerty12", "qwerty123", "qwerty1234", "qwerty12345",
  "qwerty123456", "123456qwerty", "qwertyqwerty", "qwerty1!", "asdfghjk", "asdfghjkl", "asdfasdf",
  "asdf1234", "zxcvbnm1", "zxcvbnm123", "zxcv1234", "abcd1234", "abc12345", "abc123abc",
  "abcabc123", "1234abcd", "abcdefgh", "abcdefg1", "a1b2c3d4", "1a2b3c4d", "aaaaaaaa", "12qwaszx",
  "iloveyou", "iloveyou1", "iloveyou2", "iloveyou!", "loveyou1", "lovelove", "babygirl",
  "babygirl1", "princess", "princess1", "sunshine", "sunshine1", "football", "football1",
  "football123", "baseball", "baseball1", "basketball", "soccer123", "hockey123", "superman",
  "superman1", "starwars", "starwars1", "whatever", "computer", "internet", "trustno1",
  "letmein1", "letmein123", "welcome1", "welcome01", "welcome123", "admin123", "administrator",
  "changeme", "changeme1", "monkey123", "shadow123", "dragon123", "master123", "michael1",
  "jordan23", "jordan123", "jennifer", "jessica1", "michelle", "charlie1", "anthony1", "elizabeth",
  "samantha", "victoria", "alexander", "christopher", "jonathan", "benjamin", "danielle",
  "patricia", "precious", "butterfly", "chocolate", "sunflower", "princesa", "midnight", "pokemon1",
  "minecraft", "fortnite", "playstation", "nintendo", "test1234", "testtest", "blink182",
  "metallica", "slipknot", "mercedes", "porsche1", "mustang1", "corvette", "yankees1", "cowboys1",
  "steelers", "liverpool", "chelsea1", "arsenal1", "manchester", "barcelona", "realmadrid",
  "1234567a", "asd12345", "1q2w3e4r5", "password3", "zxcvbnm12", "asdfghjkl1", "qwer4321",
  "1qaz2wsx3edc", "qwertyu1", "michael123", "iloveyou123", "princess123", "angel123", "freedom1",
  "matrix123", "hello123", "hello1234", "hellohello", "welcome2", "welcome12", "monkey12",
  "dragon12", "master12", "shadow12", "football12", "soccer12", "baseball12", "summer2024",
  "summer2025", "summer2026", "winter2025", "winter2026", "pokemon123", "naruto123", "jesus123",
  "godisgood", "superstar", "sweetheart",
  "ciaociao", "ciao1234", "ciaobella", "amoremio", "tiamo123", "tiamomolto", "tiamotanto",
  "juventus", "juventus1", "forzajuve", "forzainter", "forzamilan", "forzanapoli", "forzaroma",
  "forzalazio", "internazionale", "napoli123", "roma1927", "lazio1900", "milan1899", "juve1897",
  "italia123", "italia2006", "francesco", "giuseppe", "alessandro", "alessandra", "valentina",
  "federica", "francesca", "giovanni", "cristina", "stefania", "principessa", "fiorellino",
  "cagnolino", "topolino", "paperino", "murlan123", "ciaociao1", "napoli1926", "inter1908",
  "forzaitalia", "italia2026",
  "shqiperia", "shqiperia1", "shqiptar", "shqiptari", "albania1", "albania123", "kosova123",
  "kosovo123", "tirana123", "prishtina", "dashuria", "tedua123", "tedua1234", "zemra123",
  "zemramia", "kuqezi123", "skenderbeu", "skenderbej", "albania2026", "kosova2026", "shqiperi1",
  "murlan2026",
]);

export type PasswordProblem = "tooShort" | "tooLong" | "tooCommon" | "matchesUsername";

/**
 * The first rule `password` breaks, or `null`. `username` is the account's own,
 * compared as usernames are unique: case-insensitively.
 */
export function passwordProblem(password: string, username?: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return "tooShort";
  if (password.length > PASSWORD_MAX) return "tooLong";
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "tooCommon";
  if (username !== undefined && lower === username.toLowerCase()) return "matchesUsername";
  return null;
}

/** For the test that holds the list to its own rules; nothing else reads the list. */
export const COMMON_PASSWORDS: ReadonlySet<string> = COMMON;
