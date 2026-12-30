import { createPrivateKey, type KeyObject } from "node:crypto";
import { createRemoteJWKSet, errors, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import appJson from "../../app.json" with { type: "json" };
import { logger } from "../shared/logger.ts";
import { userStore } from "../store/userStore.ts";
import { OUTBOUND_TIMEOUT_MS } from "./outbound.ts";

const { bundleIdentifier: CLIENT_ID, appleTeamId: TEAM_ID } = appJson.expo.ios;
const APPLE = "https://appleid.apple.com";

const appleKeys = createRemoteJWKSet(new URL(`${APPLE}/auth/keys`));

/** Apple's signing keys could not be read, so nothing is known about the token. */
export class AppleUnavailableError extends Error {}

// Which key to use is read off the token, so these two are the token's fault and not Apple's.
const keyFor: JWTVerifyGetKey = async (header, token) => {
  try {
    return await appleKeys(header, token);
  } catch (cause) {
    if (cause instanceof errors.JWKSNoMatchingKey || cause instanceof errors.JWKSMultipleMatchingKeys) throw cause;
    throw new AppleUnavailableError("Apple's keys could not be read", { cause });
  }
};

export interface AppleIdentity {
  subject: string;
  /** Only an address Apple says it has verified. */
  email?: string;
}

/** The code beside the token lasts five minutes; an account let in on a later one has nothing for its deletion to revoke. */
const PROOF_LIFE = { maxTokenAge: "290s", clockTolerance: "10s" };

/** Null for a token that is not Apple's, not for this app, or older than its code lasts. */
export async function verifyAppleIdentity(identityToken: string): Promise<AppleIdentity | null> {
  try {
    const { payload } = await jwtVerify(identityToken, keyFor, {
      issuer: APPLE,
      audience: CLIENT_ID,
      algorithms: ["RS256"],
      ...PROOF_LIFE,
      requiredClaims: ["sub", "exp"],
    });
    const { sub, email, email_verified: verified } = payload;
    if (!sub) return null;
    // Apple documents the claim as either the string or the boolean.
    const isVerified = verified === true || verified === "true";
    return { subject: sub, email: isVerified && typeof email === "string" && email ? email : undefined };
  } catch (err) {
    if (err instanceof errors.JOSEError) return null;
    throw err;
  }
}

/** Null while the key is unset or unreadable. Read per call, like the mail secrets. */
function signingKey(): { keyId: string; key: KeyObject } | null {
  const { APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: pem } = process.env;
  if (!keyId || !pem) return null;
  try {
    return { keyId, key: createPrivateKey(pem.replaceAll("\\n", "\n")) };
  } catch {
    return null;
  }
}

/** Once, at boot. Not a refusal to boot: signing in works without the key. */
export function checkAppleConfigOnBoot(): void {
  if (signingKey()) return;
  logger.warn(
    "APPLE_KEY_ID and a readable APPLE_PRIVATE_KEY are not both set: Sign in with Apple works, " +
      "but deleting an account will not revoke Apple's authorization"
  );
}

/** Null without the signing key. Throws on anything but a 2xx. */
async function callApple(path: string, fields: Record<string, string>): Promise<Response | null> {
  const signing = signingKey();
  if (!signing) return null;
  const secret = await new SignJWT()
    .setProtectedHeader({ alg: "ES256", kid: signing.keyId })
    .setIssuer(TEAM_ID)
    .setSubject(CLIENT_ID)
    .setAudience(APPLE)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(signing.key);
  const res = await fetch(`${APPLE}${path}`, {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: secret, ...fields }),
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Apple answered ${res.status} to ${path}`);
  return res;
}

/** Best effort: never throws. */
export async function revokeAppleToken(token: string, userId: string): Promise<void> {
  try {
    await callApple("/auth/revoke", { token, token_type_hint: "refresh_token" });
  } catch (err) {
    logger.error({ err, userId }, "Failed to revoke an Apple token");
  }
}

/** Exchanges the single-use code for the refresh token a deletion revokes. Best effort: never throws. */
export async function storeAppleToken(userId: string, subject: string, code: string): Promise<void> {
  try {
    const res = await callApple("/auth/token", { grant_type: "authorization_code", code });
    if (!res) return;
    const { refresh_token: token } = (await res.json()) as { refresh_token?: unknown };
    if (typeof token !== "string") throw new Error("Apple's answer holds no refresh token");
    // The account was deleted while Apple answered, so its deletion had no token to revoke.
    if (!(await userStore.setAppleRefreshToken(userId, subject, token))) await revokeAppleToken(token, userId);
  } catch (err) {
    logger.error({ err, userId }, "Failed to exchange an Apple authorization code");
  }
}
