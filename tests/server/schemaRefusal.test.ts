// A schema that names its own refusal is answered with that code, so the player reads which rule
// their input broke; every other failure stays the generic INVALID_PAYLOAD.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { z } from "zod";
import { validate } from "../../server/http/validate.ts";
import {
  AddEmailSchema,
  AddFriendSchema,
  BugReportSchema,
  ChangePasswordSchema,
  LoginSchema,
  PLAYER_REPORT_REASONS,
  PlayerReportSchema,
  RegisterSchema,
  RenameSchema,
  RequestPasswordResetSchema,
  ResetPasswordSchema,
  RoomCodeParam,
  RouteParam,
  UserSearchQuery,
  VerifyEmailSchema,
} from "../../shared/httpSchemas.ts";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../shared/passwordLength.ts";
import { USERNAME_MAX, USERNAME_MIN } from "../../shared/username.ts";
import { GameRejoinSchema } from "../../shared/socketSchemas.ts";

type Sent = { code: string; params: object; fields?: Record<string, { code: string; params: object }> };

/** What `validate(schema)` sent for `body`, or "next" if it let it through. */
function reply(schema: z.ZodType, body: unknown): { status: number; body: Sent } | "next" {
  let sent: { status: number; body: Sent } | undefined;
  let status = 200;
  const res = {
    status(n: number) {
      status = n;
      return res;
    },
    json(b: Sent) {
      sent = { status, body: b };
      return res;
    },
  };
  let passed = false;
  (validate(schema) as unknown as (req: unknown, res: unknown, next: () => void) => void)({ body }, res, () => {
    passed = true;
  });
  return passed ? "next" : sent!;
}

/** The status and code alone. */
function answer(schema: z.ZodType, body: unknown): { status: number; code: string } | "next" {
  const got = reply(schema, body);
  return got === "next" ? got : { status: got.status, code: got.body.code };
}

/** Each refused field's code and params. */
function fieldsOf(schema: z.ZodType, body: unknown) {
  const got = reply(schema, body);
  return got === "next" ? got : Object.fromEntries(Object.entries(got.body.fields ?? {}).map(([k, { code, params }]) => [k, { code, params }]));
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
    answer(ResetPasswordSchema, { email: "a@example.test", code: "123456", newPassword: "12345678" }),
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

test("each rule a form can break has a code of its own, with the bound it names, under its field", () => {
  const cases: [z.ZodType, object, string, string, object][] = [
    [RegisterSchema, { ...register, username: "ab" }, "username", "USERNAME_TOO_SHORT", { min: USERNAME_MIN }],
    [RegisterSchema, { ...register, username: "a".repeat(USERNAME_MAX + 1) }, "username", "USERNAME_TOO_LONG", { max: USERNAME_MAX }],
    [RenameSchema, { username: "ana besi" }, "username", "USERNAME_INVALID_CHARS", {}],
    [RenameSchema, { username: "stronzo" }, "username", "USERNAME_NOT_ALLOWED", {}],
    [RegisterSchema, { ...register, email: "nope" }, "email", "EMAIL_INVALID", {}],
    [RequestPasswordResetSchema, { email: `${"a".repeat(250)}@x.test` }, "email", "EMAIL_INVALID", {}],
    [VerifyEmailSchema, { email: "a@", code: "123456" }, "email", "EMAIL_INVALID", {}],
    [AddEmailSchema, { email: "" }, "email", "EMAIL_INVALID", {}],
    [RegisterSchema, { ...register, password: "abc" }, "password", "PASSWORD_TOO_SHORT", { min: PASSWORD_MIN }],
    [ChangePasswordSchema, { currentPassword: "x", newPassword: "abc" }, "newPassword", "PASSWORD_TOO_SHORT", { min: PASSWORD_MIN }],
    [ResetPasswordSchema, { email: "a@example.test", code: "123456", newPassword: "x".repeat(PASSWORD_MAX + 1) }, "newPassword", "PASSWORD_TOO_LONG", { max: PASSWORD_MAX }],
    [ResetPasswordSchema, { email: "a@example.test", code: "123456", newPassword: "12345678" }, "newPassword", "PASSWORD_TOO_COMMON", {}],
    [RegisterSchema, { ...register, password: "TAVOLINA" }, "password", "PASSWORD_MATCHES_USERNAME", {}],
  ];
  for (const [schema, body, field, code, params] of cases) {
    assert.deepEqual(answer(schema, body), { status: 400, code });
    assert.deepEqual(fieldsOf(schema, body), { [field]: { code, params } });
  }
});

test("every broken field is named at once, each by its first broken rule", () => {
  assert.deepEqual(fieldsOf(RegisterSchema, { username: "a!", email: "x", password: "a!" }), {
    username: { code: "USERNAME_TOO_SHORT", params: { min: USERNAME_MIN } },
    email: { code: "EMAIL_INVALID", params: {} },
    password: { code: "PASSWORD_TOO_SHORT", params: { min: PASSWORD_MIN } },
  });
});

test("a failure no schema named stays the generic refusal, and a login never says which half", () => {
  assert.deepEqual(answer(RegisterSchema, { ...register, username: 7 }), { status: 400, code: "INVALID_PAYLOAD" });
  assert.deepEqual(answer(AddFriendSchema, { username: "" }), { status: 400, code: "INVALID_PAYLOAD" });
  assert.deepEqual(answer(AddFriendSchema, { username: "a".repeat(USERNAME_MAX + 1) }), { status: 400, code: "INVALID_PAYLOAD" });
  assert.equal(answer(AddFriendSchema, { username: "a".repeat(USERNAME_MAX) }), "next", "the longest name registration takes can still be added");
  assert.deepEqual(answer(LoginSchema, { username: "", password: "x" }), { status: 400, code: "INVALID_PAYLOAD" });
  assert.deepEqual(fieldsOf(LoginSchema, { username: "a".repeat(USERNAME_MAX + 1), password: "" }), {});
});
