import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

const {
  MERGE_COOKIE_MAX_AGE_SECONDS,
  signGuestId,
  readGuestId
} = await import("../lib/merge-cookie");

const issuedAt = Date.parse("2026-11-30T12:00:00Z");

describe("merge cookie", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("lasts a day", () => {
    expect(MERGE_COOKIE_MAX_AGE_SECONDS).toBe(24 * 60 * 60);
  });

  test("reads back the guest id it signed", () => {
    const value = signGuestId("guest-1", issuedAt);

    expect(readGuestId(value, issuedAt + 1000)).toEqual({
      guestId: "guest-1"
    });
  });

  test("still reads the guest id after more than an hour", () => {
    const value = signGuestId("guest-1", issuedAt);

    expect(
      readGuestId(value, issuedAt + 2 * 60 * 60 * 1000)
    ).toEqual({ guestId: "guest-1" });
  });

  test("rejects a value whose guest id was changed", () => {
    const [, time, signature] = signGuestId(
      "guest-1",
      issuedAt
    ).split(".");

    expect(
      readGuestId(`guest-2.${time}.${signature}`, issuedAt)
    ).toEqual({ error: "invalid" });
  });

  test("rejects a value whose time was changed", () => {
    const [id, , signature] = signGuestId(
      "guest-1",
      issuedAt
    ).split(".");

    expect(
      readGuestId(
        `${id}.${issuedAt + 5000}.${signature}`,
        issuedAt
      )
    ).toEqual({ error: "invalid" });
  });

  test("rejects a bare guest id", () => {
    expect(readGuestId("guest-1", issuedAt)).toEqual({
      error: "invalid"
    });
  });

  test("rejects a value signed with another key", () => {
    const value = signGuestId("guest-1", issuedAt);
    vi.stubEnv("SUPABASE_SECRET_KEY", "other-secret");

    expect(readGuestId(value, issuedAt)).toEqual({
      error: "invalid"
    });
  });

  test("rejects a value older than a day", () => {
    const value = signGuestId("guest-1", issuedAt);
    const later =
      issuedAt + MERGE_COOKIE_MAX_AGE_SECONDS * 1000 + 1;

    expect(readGuestId(value, later)).toEqual({
      error: "expired"
    });
  });

  test("rejects a value issued in the future", () => {
    const value = signGuestId("guest-1", issuedAt + 60000);

    expect(readGuestId(value, issuedAt)).toEqual({
      error: "invalid"
    });
  });

  test("refuses to sign without the secret key", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");

    expect(() => signGuestId("guest-1", issuedAt)).toThrow(
      "Missing SUPABASE_SECRET_KEY"
    );
  });
});
