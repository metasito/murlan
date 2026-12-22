// A schema that names its own refusal is answered with that code, so the player reads which rule
// their input broke; every other failure stays the generic INVALID_PAYLOAD.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { z } from "zod";
import { validate } from "../../server/http/validate.ts";
import {
  AddFriendSchema,
  BugReportSchema,
  ChangePasswordSchema,
  LoginSchema,
  PLAYER_REPORT_REASONS,
  PlayerReportSchema,
  RegisterSchema,
  RenameSchema,
  ResetPasswordSchema,
  RoomCodeParam,
  RouteParam,
  UserSearchQuery,
} from "../../shared/httpSchemas.ts";
import { GameRejoinSchema } from "../../shared/socketSchemas.ts";

/** What `validate(schema)` answers for `body`: the status and code it sent, or "next" if it let it through. */
function answer(schema: z.ZodType, body: unknown): { status: number; code: string } | "next" {
  let sent: { status: number; code: string } | undefined;
  let status = 200;
  const res = {
    status(n: number) {
      status = n;
      return res;
    },
    json(b: { code: string }) {
      sent = { status, code: b.code };
      return res;
    },
  };
  let passed = false;
  (validate(schema) as unknown as (req: unknown, res: unknown, next: () => void) => void)({ body }, res, () => {
    passed = true;
  });
  return passed ? "next" : sent!;
}

const register = { username: "tavolina", password: "murlan-test-pw", email: "t@example.test" };

test("register names the rule an offensive username, a common password or a password like the name broke", () => {
  assert.deepEqual(answer(RegisterSchema, { ...register, username: "F4ggot_x" }), { status: 400, code: "USERNAME_NOT_ALLOWED" });
  assert.deepEqual(answer(RegisterSchema, { ...register, password: "Password123" }), { status: 400, code: "PASSWORD_TOO_COMMON" });
  assert.deepEqual(answer(RegisterSchema, { ...register, password: "TAVOLINA" }), { status: 400, code: "PASSWORD_MATCHES_USERNAME" });
  assert.equal(answer(RegisterSchema, register), "next");
});

test("rename, change and reset name the same refusals through the shared fields", () => {
  assert.deepEqual(answer(RenameSchema, { username: "stronzo" }), { status: 400, code: "USERNAME_NOT_ALLOWED" });
  assert.deepEqual(
    answer(ChangePasswordSchema, { currentPassword: "x", newPassword: "qwertyuiop" }),
    { status: 400, code: "PASSWORD_TOO_COMMON" }
  );
  assert.deepEqual(
    answer(ResetPasswordSchema, { token: "t".repeat(32), newPassword: "12345678" }),
    { status: 400, code: "PASSWORD_TOO_COMMON" }
  );
});

test("a NUL, which Postgres refuses in any text, is refused before it can become a 500", () => {
  const refused = { status: 400, code: "INVALID_PAYLOAD" };
  assert.deepEqual(answer(LoginSchema, { username: "a\0b", password: "x" }), refused);
  assert.deepEqual(answer(LoginSchema, { username: "ab", password: "x\0" }), refused);
  assert.deepEqual(answer(AddFriendSchema, { username: "a\0b" }), refused);
  assert.deepEqual(answer(BugReportSchema, { description: "it\0broke" }), refused);
  assert.deepEqual(answer(PlayerReportSchema, { reason: PLAYER_REPORT_REASONS[0], details: "a\0" }), refused);
  assert.deepEqual(answer(UserSearchQuery, { username: "a\0" }), refused);
  assert.deepEqual(answer(RouteParam, "a\0"), refused);
  assert.deepEqual(answer(RoomCodeParam, "ABCDE\0"), refused);
  assert.deepEqual(answer(GameRejoinSchema, { roomId: "a\0" }), refused);
  assert.equal(answer(LoginSchema, { username: "ab", password: "x" }), "next");
});

test("every inbound string is `text()`, except the crash report whose NULs telemetryText strips", () => {
  for (const [file, exempt, floor] of [
    ["httpSchemas.ts", /export const ClientErrorSchema = [\s\S]*?\n\}\);/, 15],
    ["socketSchemas.ts", undefined, 2],
  ] as const) {
    const source = readFileSync(new URL(`../../shared/${file}`, import.meta.url), "utf8");
    if (exempt) assert.match(source, exempt, `${file}: the exempt schema moved`);
    const scanned = exempt ? source.replace(exempt, "") : source;
    assert.ok((scanned.match(/\btext\(\)/g) ?? []).length >= floor, `${file}: too few text() fields — the scan is reading the wrong thing`);
    assert.doesNotMatch(scanned, /\.string\(/, `${file}: a bare string schema lets a NUL reach Postgres`);
  }
});

test("a failure no schema named stays the generic refusal", () => {
  assert.deepEqual(answer(RegisterSchema, { ...register, username: "ab" }), { status: 400, code: "INVALID_PAYLOAD" });
  assert.deepEqual(answer(RenameSchema, { username: "ana besi" }), { status: 400, code: "INVALID_PAYLOAD" });
});
