// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from "vitest";

const fake = vi.hoisted(() => ({
  router: null,
  supabase: null
}));

vi.mock("next/navigation", () => ({
  useRouter: () => fake.router
}));

vi.mock("../lib/supabase", () => ({
  createClient: () => fake.supabase
}));

const { AuthProvider, useAuth } =
  await import("../app/auth-provider");

const guest = { id: "guest-1", is_anonymous: true };

function fakeSupabase() {
  return {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } }
      }),
      getSession: async () => ({
        data: { session: { user: guest } }
      }),
      refreshSession: async () => ({ error: null }),
      signUp: async () => ({
        data: { session: { user: { id: "account-1" } } },
        error: null
      }),
      signInWithPassword: async () => ({ error: null })
    }
  };
}

function respond(finishOk) {
  return vi.fn(async (path) => {
    if (path === "/api/auth/merge/start") {
      return { ok: true, status: 204 };
    }
    return finishOk
      ? {
          ok: true,
          status: 200,
          json: async () => ({ merged: true, movedSessions: 1 })
        }
      : {
          ok: false,
          status: 400,
          json: async () => ({ error: "update failed" })
        };
  });
}

function Buttons() {
  const { user, mergeError, signUpWithEmail, signInWithEmail } =
    useAuth();
  if (!user) return <p>Loading</p>;
  return (
    <>
      <button
        type="button"
        onClick={() => signUpWithEmail("a@b.c", "secret")}>
        Sign up
      </button>
      <button
        type="button"
        onClick={() => signInWithEmail("a@b.c", "secret")}>
        Sign in
      </button>
      {mergeError && <p role="alert">{mergeError}</p>}
    </>
  );
}

async function renderAsGuest() {
  render(
    <AuthProvider>
      <Buttons />
    </AuthProvider>
  );
  await screen.findByRole("button", { name: "Sign up" });
}

beforeEach(() => {
  fake.router = { refresh: vi.fn() };
  fake.supabase = fakeSupabase();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AuthProvider guest merge", () => {
  test("refreshes the page after a guest creates an account", async () => {
    const fetch = respond(true);
    vi.stubGlobal("fetch", fetch);
    await renderAsGuest();

    fireEvent.click(
      screen.getByRole("button", { name: "Sign up" })
    );

    await waitFor(() =>
      expect(fake.router.refresh).toHaveBeenCalledTimes(1)
    );
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      "/api/auth/merge/start",
      "/api/auth/merge/finish"
    ]);
  });

  test("refreshes the page after a guest signs in to an existing account", async () => {
    vi.stubGlobal("fetch", respond(true));
    await renderAsGuest();

    fireEvent.click(
      screen.getByRole("button", { name: "Sign in" })
    );

    await waitFor(() =>
      expect(fake.router.refresh).toHaveBeenCalledTimes(1)
    );
  });

  test("shows the reason and does not refresh when the merge fails", async () => {
    vi.stubGlobal("fetch", respond(false));
    await renderAsGuest();

    fireEvent.click(
      screen.getByRole("button", { name: "Sign up" })
    );

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "update failed"
    );
    expect(fake.router.refresh).not.toHaveBeenCalled();
  });
});
