// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen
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
  auth: null,
  replace: vi.fn()
}));

vi.mock("../app/auth-provider", () => ({
  useAuth: () => fake.auth
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: fake.replace })
}));

const { SignIn } = await import("../app/login/sign-in");

function authAs(user, loading = false) {
  fake.auth = { user, loading };
}

beforeEach(() => {
  fake.replace.mockReset();
});

afterEach(cleanup);

describe("SignIn", () => {
  test("offers every way in to a visitor with no session", () => {
    authAs(null);
    render(<SignIn />);

    expect(
      screen.getByRole("heading", { name: "Sign in" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue as guest" })
    ).toBeTruthy();
    expect(fake.replace).not.toHaveBeenCalled();
  });

  test("lets a guest sign in without offering the guest choice again", () => {
    authAs({ id: "guest-1", is_anonymous: true });
    render(<SignIn />);

    expect(
      screen.getByRole("heading", { name: "Sign in" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "Continue as guest"
      })
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Back to your sessions" })
        .getAttribute("href")
    ).toBe("/");
    expect(fake.replace).not.toHaveBeenCalled();
  });

  test("sends someone signed in to an account to the app", () => {
    authAs({ id: "user-1", is_anonymous: false });
    render(<SignIn />);

    expect(fake.replace).toHaveBeenCalledWith("/");
    expect(screen.queryByRole("heading")).toBeNull();
  });

  test("sends a visitor who just continued as a guest to the app", () => {
    authAs(null);
    const { rerender } = render(<SignIn />);

    authAs({ id: "guest-1", is_anonymous: true });
    rerender(<SignIn />);

    expect(fake.replace).toHaveBeenCalledWith("/");
  });

  test("sends a guest who signs in to the app", () => {
    authAs({ id: "guest-1", is_anonymous: true });
    const { rerender } = render(<SignIn />);

    authAs({ id: "user-1", is_anonymous: false });
    rerender(<SignIn />);

    expect(fake.replace).toHaveBeenCalledWith("/");
  });

  test("waits while the session loads", () => {
    authAs(null, true);
    render(<SignIn />);

    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(fake.replace).not.toHaveBeenCalled();
  });
});
