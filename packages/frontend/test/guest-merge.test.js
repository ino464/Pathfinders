import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from "vitest";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({
  cookies: null,
  client: null,
  admin: null
}));

vi.mock("next/headers", () => ({
  cookies: async () => fake.cookies
}));

vi.mock("../lib/supabase-server", () => ({
  createClient: async () => fake.client
}));

vi.mock("../lib/supabase-admin", () => ({
  createAdminClient: () => fake.admin
}));

const { MERGE_COOKIE, startGuestMerge, finishGuestMerge } =
  await import("../lib/guest-merge");
const { signGuestId } = await import("../lib/merge-cookie");

const startedAt = Date.parse("2026-11-30T12:00:00Z");
const hour = 60 * 60 * 1000;

const guest = { id: "guest-1", is_anonymous: true };
const account = { id: "account-1", is_anonymous: false };

function fakeCookies(initial = {}) {
  const values = new Map(Object.entries(initial));
  const sets = [];
  return {
    values,
    sets,
    get: (name) =>
      values.has(name)
        ? { name, value: values.get(name) }
        : undefined,
    set: (name, value, options) => {
      sets.push({ name, value, options });
      values.set(name, value);
    },
    delete: (name) => values.delete(name)
  };
}

function fakeClient({ user, userError = null }) {
  return {
    auth: {
      getUser: async () => ({
        data: { user },
        error: userError
      })
    }
  };
}

function notFound() {
  return Object.assign(new Error("User not found"), {
    status: 404
  });
}

function fakeAdmin({
  users = {},
  lookupError = null,
  moved = [],
  moveError = null,
  deleteError = null
} = {}) {
  const log = [];
  return {
    log,
    auth: {
      admin: {
        getUserById: async (id) => {
          log.push(["getUserById", id]);
          if (lookupError) {
            return { data: { user: null }, error: lookupError };
          }
          const user = users[id];
          return user
            ? { data: { user }, error: null }
            : { data: { user: null }, error: notFound() };
        },
        deleteUser: async (id) => {
          log.push(["deleteUser", id]);
          return { error: deleteError };
        }
      }
    },
    from: (table) => {
      const ops = [];
      const builder = {
        update: (values) => {
          ops.push(["update", values]);
          return builder;
        },
        eq: (column, value) => {
          ops.push(["eq", column, value]);
          return builder;
        },
        select: async (columns) => {
          ops.push(["select", columns]);
          log.push(["from", table, ops]);
          return {
            data: moveError ? null : moved,
            error: moveError
          };
        }
      };
      return builder;
    }
  };
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(startedAt);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("startGuestMerge", () => {
  beforeEach(() => {
    fake.cookies = fakeCookies();
  });

  test("saves the signed guest id in an httpOnly cookie that lasts a day", async () => {
    fake.client = fakeClient({ user: guest });

    await startGuestMerge();

    expect(fake.cookies.sets).toEqual([
      {
        name: MERGE_COOKIE,
        value: signGuestId("guest-1", startedAt),
        options: {
          httpOnly: true,
          secure: false,
          sameSite: "lax",
          path: "/",
          maxAge: 86400
        }
      }
    ]);
  });

  test("refuses when the signed in user is not a guest", async () => {
    fake.client = fakeClient({ user: account });

    await expect(startGuestMerge()).rejects.toThrow(
      "Only a guest can carry work into an account."
    );
    expect(fake.cookies.sets).toEqual([]);
  });

  test("refuses when nobody is signed in", async () => {
    fake.client = fakeClient({ user: null });

    await expect(startGuestMerge()).rejects.toThrow(
      "Only a guest can carry work into an account."
    );
  });

  test("passes on an error from Supabase", async () => {
    fake.client = fakeClient({
      user: null,
      userError: new Error("Auth session missing")
    });

    await expect(startGuestMerge()).rejects.toThrow(
      "Auth session missing"
    );
  });
});

describe("finishGuestMerge", () => {
  beforeEach(() => {
    fake.cookies = fakeCookies({
      [MERGE_COOKIE]: signGuestId("guest-1", startedAt)
    });
    fake.client = fakeClient({ user: account });
    fake.admin = fakeAdmin({
      users: { "guest-1": guest },
      moved: [{ id: "s1" }, { id: "s2" }]
    });
  });

  test("does nothing when no merge was started", async () => {
    fake.cookies = fakeCookies();

    await expect(finishGuestMerge()).resolves.toEqual({
      merged: false,
      movedSessions: 0
    });
    expect(fake.admin.log).toEqual([]);
  });

  test("moves the guest's sessions to the account, then deletes the guest", async () => {
    await expect(finishGuestMerge()).resolves.toEqual({
      merged: true,
      movedSessions: 2
    });

    expect(fake.admin.log).toEqual([
      ["getUserById", "guest-1"],
      [
        "from",
        "sessions",
        [
          ["update", { user_id: "account-1" }],
          ["eq", "user_id", "guest-1"],
          ["select", "id"]
        ]
      ],
      ["deleteUser", "guest-1"]
    ]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });

  test("still merges more than an hour after the merge started", async () => {
    vi.setSystemTime(startedAt + 3 * hour);

    await expect(finishGuestMerge()).resolves.toEqual({
      merged: true,
      movedSessions: 2
    });
  });

  test("refuses when the signed in user is still a guest and keeps the cookie for a retry", async () => {
    fake.client = fakeClient({ user: guest });

    await expect(finishGuestMerge()).rejects.toThrow(
      "Sign in to an account before merging."
    );
    expect(fake.admin.log).toEqual([]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(true);
  });

  test("rejects a cookie that fails its signature check", async () => {
    fake.cookies = fakeCookies({ [MERGE_COOKIE]: "guest-1" });

    await expect(finishGuestMerge()).rejects.toThrow(
      "The saved guest details could not be verified, so no work was moved."
    );
    expect(fake.admin.log).toEqual([]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });

  test("rejects a cookie older than a day", async () => {
    vi.setSystemTime(startedAt + 25 * hour);

    await expect(finishGuestMerge()).rejects.toThrow(
      "This upgrade started more than a day ago, so the guest work was not moved."
    );
    expect(fake.admin.log).toEqual([]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });

  test("says so when the guest no longer exists", async () => {
    fake.admin = fakeAdmin({ users: {} });

    await expect(finishGuestMerge()).rejects.toThrow(
      "The guest no longer exists, so there was no work to move."
    );
    expect(fake.admin.log).toEqual([
      ["getUserById", "guest-1"]
    ]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });

  test("keeps the cookie for a retry when looking up the guest fails", async () => {
    fake.admin = fakeAdmin({
      lookupError: new Error("network down")
    });

    await expect(finishGuestMerge()).rejects.toThrow(
      "network down"
    );
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(true);
  });

  test("skips when the saved user is not a guest", async () => {
    fake.admin = fakeAdmin({
      users: {
        "guest-1": { id: "guest-1", is_anonymous: false }
      }
    });
    fake.client = fakeClient({ user: account });

    await expect(finishGuestMerge()).resolves.toEqual({
      merged: false,
      movedSessions: 0
    });
    expect(fake.admin.log).toEqual([
      ["getUserById", "guest-1"]
    ]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });

  test("skips when the guest and the account are the same user", async () => {
    fake.client = fakeClient({
      user: { id: "guest-1", is_anonymous: false }
    });

    await expect(finishGuestMerge()).resolves.toEqual({
      merged: false,
      movedSessions: 0
    });
    expect(fake.admin.log).toEqual([
      ["getUserById", "guest-1"]
    ]);
  });

  test("keeps the guest and the cookie for a retry when moving the sessions fails", async () => {
    fake.admin = fakeAdmin({
      users: { "guest-1": guest },
      moveError: new Error("update failed")
    });

    await expect(finishGuestMerge()).rejects.toThrow(
      "update failed"
    );
    expect(fake.admin.log.map(([step]) => step)).toEqual([
      "getUserById",
      "from"
    ]);
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(true);
  });

  test("a retry after a failed move finishes the merge", async () => {
    fake.admin = fakeAdmin({
      users: { "guest-1": guest },
      moveError: new Error("update failed")
    });
    await expect(finishGuestMerge()).rejects.toThrow(
      "update failed"
    );

    fake.admin = fakeAdmin({
      users: { "guest-1": guest },
      moved: [{ id: "s1" }]
    });
    await expect(finishGuestMerge()).resolves.toEqual({
      merged: true,
      movedSessions: 1
    });
    expect(fake.cookies.values.has(MERGE_COOKIE)).toBe(false);
  });
});
