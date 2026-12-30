// The password floor, which three routes share: register, change and reset all
// reuse `RegisterSchema.shape.password`.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ChangePasswordSchema, RegisterSchema, ResetPasswordSchema } from "../../shared/httpSchemas.ts";
import { COMMON_PASSWORDS, passwordProblem } from "../../shared/password.ts";
import { PASSWORD_MIN } from "../../shared/passwordLength.ts";

const ok = { username: "player", email: "player@example.com" };

describe("what a password must be", () => {
  // OWASP ASVS 5.0 V6.2.1.
  test("seven characters is refused, eight is accepted", () => {
    assert.equal(RegisterSchema.safeParse({ ...ok, password: "1234567" }).success, false);
    assert.equal(RegisterSchema.safeParse({ ...ok, password: "tavolin8" }).success, true);
  });

  test("a common password is refused at any case, an uncommon one of the same length is not", () => {
    for (const password of ["password123", "PASSWORD1", "12345678", "Qwertyuiop", "juventus", "shqiperia"]) {
      assert.equal(passwordProblem(password), "tooCommon", password);
      assert.equal(RegisterSchema.safeParse({ ...ok, password }).success, false, password);
    }
    assert.equal(passwordProblem("murlan-test-pw"), null);
    assert.equal(RegisterSchema.safeParse({ ...ok, password: "murlan-test-pw" }).success, true);
  });

  test("a password equal to the username, in any case, is refused", () => {
    assert.equal(passwordProblem("Player_One", "player_one"), "matchesUsername");
    const same = RegisterSchema.safeParse({ ...ok, username: "player_one", password: "PLAYER_ONE" });
    assert.equal(same.success, false);
    assert.deepEqual(same.error?.issues.map((i) => i.path), [["password"]]);
    assert.equal(passwordProblem("player_one2", "player_one"), null);
  });

  test("the list holds only what the length floor lets through, lowercase, and is not empty", () => {
    assert.ok(COMMON_PASSWORDS.size > 250, `${COMMON_PASSWORDS.size} entries: the list is not what it was`);
    for (const entry of COMMON_PASSWORDS) {
      assert.equal(entry, entry.toLowerCase(), `${entry} can never match a lowercased password`);
      assert.ok(entry.length >= PASSWORD_MIN, `${entry} is refused by length before the list is read`);
    }
  });

  test("the ceiling still holds", () => {
    assert.equal(RegisterSchema.safeParse({ ...ok, password: "x".repeat(101) }).success, false);
  });

  test("changing and resetting a password answer to the same floor", () => {
    assert.equal(
      ChangePasswordSchema.safeParse({ currentPassword: "1234567", newPassword: "1234567" }).success,
      false
    );
    assert.equal(
      ResetPasswordSchema.safeParse({ email: "a@example.test", code: "ABCDEFGH", newPassword: "1234567" }).success,
      false
    );
    assert.equal(
      ChangePasswordSchema.safeParse({ currentPassword: "x", newPassword: "iloveyou" }).success,
      false
    );
    assert.equal(
      ResetPasswordSchema.safeParse({ email: "a@example.test", code: "ABCDEFGH", newPassword: "iloveyou" }).success,
      false
    );
  });
});
