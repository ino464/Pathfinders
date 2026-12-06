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

const auth = vi.hoisted(() => ({ user: null }));
const data = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("../app/auth-provider", () => ({
  useAuth: () => auth
}));
vi.mock("../lib/graph-data", () => data);

import { SiteHeader } from "../app/site-header";
import SessionHeader from "../app/@header/sessions/[id]/page";

const SESSION_ID = "4f9a1c2e-8b7d-4e6f-9a1b-2c3d4e5f6a7b";

afterEach(cleanup);

beforeEach(() => {
  auth.user = null;
  data.getSession.mockReset();
});

describe("SiteHeader", () => {
  test("links the product name home", () => {
    render(<SiteHeader />);

    expect(
      screen
        .getByRole("link", { name: "Pathfinders" })
        .getAttribute("href")
    ).toBe("/");
  });

  test("hides navigation when nobody is signed in", () => {
    render(<SiteHeader />);

    expect(screen.queryByRole("navigation")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Account" })
    ).toBeNull();
  });

  test("links all sessions and the account page for a signed-in user", () => {
    auth.user = {
      id: "u1",
      email: "a@b.c",
      is_anonymous: false
    };
    render(<SiteHeader />);

    expect(
      screen
        .getByRole("link", { name: "All sessions" })
        .getAttribute("href")
    ).toBe("/");
    expect(
      screen
        .getByRole("link", { name: "Account" })
        .getAttribute("href")
    ).toBe("/account");
    expect(
      screen.queryByRole("link", { name: "Log in" })
    ).toBeNull();
  });

  test("offers Log in instead of Account to a guest", () => {
    auth.user = { id: "u1", is_anonymous: true };
    render(<SiteHeader />);

    expect(
      screen
        .getByRole("link", { name: "All sessions" })
        .getAttribute("href")
    ).toBe("/");
    expect(
      screen
        .getByRole("link", { name: "Log in" })
        .getAttribute("href")
    ).toBe("/login");
    expect(
      screen.queryByRole("link", { name: "Account" })
    ).toBeNull();
  });

  test("shows a title without making it a heading", () => {
    render(<SiteHeader title="Garden ideas" />);

    expect(screen.getByTestId("header-title").textContent).toBe(
      "Garden ideas"
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });
});

describe("SessionHeader", () => {
  async function renderFor(id) {
    render(
      await SessionHeader({ params: Promise.resolve({ id }) })
    );
  }

  test("shows the session title", async () => {
    data.getSession.mockResolvedValue({
      id: SESSION_ID,
      title: "Garden ideas"
    });
    await renderFor(SESSION_ID);

    expect(data.getSession).toHaveBeenCalledWith(SESSION_ID);
    expect(screen.getByTestId("header-title").textContent).toBe(
      "Garden ideas"
    );
  });

  test("names an untitled session", async () => {
    data.getSession.mockResolvedValue({
      id: SESSION_ID,
      title: null
    });
    await renderFor(SESSION_ID);

    expect(screen.getByTestId("header-title").textContent).toBe(
      "Untitled session"
    );
  });

  test("shows no title for a session that is not yours", async () => {
    data.getSession.mockResolvedValue(null);
    await renderFor(SESSION_ID);

    expect(screen.queryByTestId("header-title")).toBeNull();
  });

  test("does not look up an id that is not a uuid", async () => {
    await renderFor("not-a-session");

    expect(data.getSession).not.toHaveBeenCalled();
    expect(screen.queryByTestId("header-title")).toBeNull();
  });
});
