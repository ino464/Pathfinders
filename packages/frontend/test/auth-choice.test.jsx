// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const fake = vi.hoisted(() => ({ auth: null }));

vi.mock("../app/auth-provider", () => ({
  useAuth: () => fake.auth
}));

const { AuthChoice } = await import("../app/auth-choice");

afterEach(() => {
  cleanup();
});

function renderChoice(props = {}, auth = {}) {
  fake.auth = {
    user: null,
    signInWithEmail: vi.fn(async () => {}),
    signInWithGoogle: vi.fn(async () => {}),
    continueAsGuest: vi.fn(async () => {}),
    sendPasswordReset: vi.fn(async () => {}),
    signUpWithEmail: vi.fn(async () => ({
      needsConfirmation: false
    })),
    ...auth
  };
  render(<AuthChoice {...props} />);
  return fake.auth;
}

function fillIn(label, value) {
  fireEvent.change(screen.getByLabelText(label), {
    target: { value }
  });
}

async function signUpNeedingConfirmation(user) {
  fake.auth = {
    user,
    signUpWithEmail: vi.fn(async () => ({
      needsConfirmation: true
    }))
  };
  render(<AuthChoice />);
  fireEvent.click(
    screen.getByRole("button", { name: "Create an account" })
  );
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "a@b.c" }
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" }
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create account" })
  );
  return (await screen.findByRole("status")).textContent;
}

describe("AuthChoice sign-in screen", () => {
  test("shows the email form straight away and signs in with it", async () => {
    const auth = renderChoice();

    expect(
      screen.getByRole("heading", { name: "Sign in" })
    ).toBeTruthy();
    fillIn("Email", "a@b.c");
    fillIn("Password", "secret");
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in" })
    );

    await waitFor(() =>
      expect(auth.signInWithEmail).toHaveBeenCalledWith(
        "a@b.c",
        "secret"
      )
    );
  });

  test("Forgot password? opens the reset form and sends the link", async () => {
    const auth = renderChoice();

    fireEvent.click(
      screen.getByRole("button", { name: "Forgot password?" })
    );

    expect(
      screen.getByRole("heading", {
        name: "Reset your password"
      })
    ).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();

    fillIn("Email", "a@b.c");
    fireEvent.click(
      screen.getByRole("button", { name: "Send reset link" })
    );

    expect(
      (await screen.findByRole("status")).textContent
    ).toBe(
      "If a@b.c has an account, a link to choose a new password is on its way."
    );
    expect(auth.sendPasswordReset).toHaveBeenCalledWith(
      "a@b.c"
    );
  });

  test("Back to sign in leaves the reset form", () => {
    renderChoice();

    fireEvent.click(
      screen.getByRole("button", { name: "Forgot password?" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Back to sign in" })
    );

    expect(
      screen.getByRole("heading", { name: "Sign in" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  test("Continue with Google starts the Google sign-in", async () => {
    const auth = renderChoice();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Continue with Google"
      })
    );

    await waitFor(() =>
      expect(auth.signInWithGoogle).toHaveBeenCalledTimes(1)
    );
  });

  test("Continue as guest signs in as a guest", async () => {
    const auth = renderChoice();

    fireEvent.click(
      screen.getByRole("button", { name: "Continue as guest" })
    );

    await waitFor(() =>
      expect(auth.continueAsGuest).toHaveBeenCalledTimes(1)
    );
  });

  test("shows the error when Google sign-in fails", async () => {
    renderChoice(
      {},
      {
        signInWithGoogle: vi.fn(async () => {
          throw new Error("Google is unavailable");
        })
      }
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Continue with Google"
      })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Google is unavailable"
    );
  });

  test("leaves out the guest choice when allowGuest is false", () => {
    renderChoice({ allowGuest: false });

    expect(
      screen.queryByRole("button", {
        name: "Continue as guest"
      })
    ).toBeNull();
  });

  test("a sign-in error does not follow to the create-account form", async () => {
    renderChoice(
      {},
      {
        signInWithEmail: vi.fn(async () => {
          throw new Error("Invalid login credentials");
        })
      }
    );

    fillIn("Email", "a@b.c");
    fillIn("Password", "wrong1");
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in" })
    );
    await screen.findByRole("alert");

    fireEvent.click(
      screen.getByRole("button", { name: "Create an account" })
    );

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("AuthChoice for a guest saving their work", () => {
  test("opens on the create-account form and can switch to sign in", () => {
    renderChoice({ initialMode: "sign-up", allowGuest: false });

    expect(
      screen.getByRole("heading", { name: "Create an account" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Create account" })
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Sign in" })
    );

    expect(
      screen.getByRole("heading", { name: "Sign in" })
    ).toBeTruthy();
  });

  test("Cancel closes the form", () => {
    const onCancel = vi.fn();
    renderChoice({
      initialMode: "sign-up",
      allowGuest: false,
      onCancel
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Cancel" })
    );

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("AuthChoice sign-up confirmation", () => {
  test("tells a guest to open the link in this browser", async () => {
    const message = await signUpNeedingConfirmation({
      id: "guest-1",
      is_anonymous: true
    });

    expect(message).toBe(
      "Check a@b.c for a link to confirm your account. Open it in this browser so your guest work moves over."
    );
  });

  test("keeps the plain message for someone who is not a guest", async () => {
    const message = await signUpNeedingConfirmation(null);

    expect(message).toBe(
      "Check a@b.c for a link to confirm your account."
    );
  });
});
