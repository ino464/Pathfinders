import { beforeEach, describe, expect, test, vi } from "vitest";
import { serializeSession } from "../lib/session-export";

const mocks = vi.hoisted(() => ({
  importSession: vi.fn(),
  redirect: vi.fn((path) => {
    throw new Error(`redirected to ${path}`);
  })
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../lib/graph-data", () => ({
  addPreference: vi.fn(),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  importSession: mocks.importSession,
  removePreference: vi.fn(),
  renameSession: vi.fn()
}));

const { importSessionAction } =
  await import("../app/sessions/actions");

function exportedText(change = () => {}) {
  const file = serializeSession(
    {
      session: { title: "Trip ideas", root_node_id: "a" },
      nodes: [
        {
          id: "a",
          title: null,
          content: "Plan a trip",
          status: "pending",
          created_at: "2026-11-01T10:00:00+00:00",
          deleted_at: null
        }
      ],
      edges: [],
      preferences: []
    },
    "2026-11-11T12:00:00.000Z"
  );
  change(file);
  return JSON.stringify(file);
}

function formWith(file) {
  const formData = new FormData();
  if (file) formData.set("file", file);
  return formData;
}

function textFile(text) {
  return new File([text], "trip.pathfinders.json", {
    type: "application/json"
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.importSession.mockResolvedValue({ id: "new-session" });
});

describe("importSessionAction", () => {
  test("imports a good file and opens the new session", async () => {
    await expect(
      importSessionAction(
        null,
        formWith(textFile(exportedText()))
      )
    ).rejects.toThrow("redirected to /sessions/new-session");

    expect(mocks.importSession).toHaveBeenCalledTimes(1);
    expect(mocks.importSession.mock.calls[0][0].title).toBe(
      "Trip ideas"
    );
  });

  test("asks for a file when none is chosen", async () => {
    const result = await importSessionAction(
      null,
      formWith(null)
    );

    expect(result.error).toContain("Choose a session file");
    expect(mocks.importSession).not.toHaveBeenCalled();
  });

  test("asks for a file when the one chosen is empty", async () => {
    const result = await importSessionAction(
      null,
      formWith(textFile(""))
    );

    expect(result.error).toContain("Choose a session file");
  });

  test("refuses a file that is too big", async () => {
    const result = await importSessionAction(
      null,
      formWith(textFile("x".repeat(500_001)))
    );

    expect(result.error).toContain("too big");
    expect(mocks.importSession).not.toHaveBeenCalled();
  });

  test("shows why a malformed file was refused", async () => {
    const result = await importSessionAction(
      null,
      formWith(textFile("not json"))
    );

    expect(result.error).toBe("This file is not valid JSON.");
    expect(mocks.importSession).not.toHaveBeenCalled();
  });

  test("shows why an unknown version was refused", async () => {
    const text = exportedText((file) => {
      file.version = 9;
    });

    const result = await importSessionAction(
      null,
      formWith(textFile(text))
    );

    expect(result.error).toContain("version 9");
    expect(mocks.importSession).not.toHaveBeenCalled();
  });

  test("doesn't blame the file for a database failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.importSession.mockRejectedValue(new Error("db down"));

    const result = await importSessionAction(
      null,
      formWith(textFile(exportedText()))
    );

    expect(result.error).toBe(
      "Something went wrong. Please try again."
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
