/* global process, Buffer */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const MERGE_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

function signingKey() {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) {
    throw new Error(
      "Missing SUPABASE_SECRET_KEY. Add it to packages/frontend/.env.local."
    );
  }
  return secretKey;
}

function sign(payload) {
  return createHmac("sha256", signingKey())
    .update(`guest-merge:${payload}`)
    .digest("base64url");
}

function sameSignature(given, expected) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signGuestId(guestId, now = Date.now()) {
  const payload = `${guestId}.${now}`;
  return `${payload}.${sign(payload)}`;
}

export function readGuestId(value, now = Date.now()) {
  const parts = value.split(".");
  if (parts.length !== 3) return { error: "invalid" };

  const [guestId, issuedAt, signature] = parts;
  if (
    !sameSignature(signature, sign(`${guestId}.${issuedAt}`))
  ) {
    return { error: "invalid" };
  }

  const age = now - Number(issuedAt);
  if (!Number.isFinite(age) || age < 0) {
    return { error: "invalid" };
  }
  if (age > MERGE_COOKIE_MAX_AGE_SECONDS * 1000) {
    return { error: "expired" };
  }
  return { guestId };
}
