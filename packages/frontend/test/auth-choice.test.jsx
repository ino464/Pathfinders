// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen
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
