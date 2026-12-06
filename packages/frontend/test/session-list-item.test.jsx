// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SessionListItem } from "../app/session-list-item";

afterEach(cleanup);

function renderItem(renameAction = vi.fn()) {
  render(
    <ul>
      <SessionListItem
        session={{ id: "session-1", title: "Trip ideas" }}
        renameAction={renameAction}
        deleteAction={vi.fn()}
      />
    </ul>
  );
  return renameAction;
}

function clickRename() {
  fireEvent.click(
    screen.getByRole("button", { name: "Rename" })
  );
}

describe("SessionListItem", () => {
  test("shows the name as a link with no text box", () => {
    renderItem();

    expect(
      screen
        .getByRole("link", { name: "Trip ideas" })
        .getAttribute("href")
    ).toBe("/sessions/session-1");
    expect(screen.queryByLabelText("New title")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Delete" })
    ).toBeTruthy();
  });

  test("Rename turns the name into a text box", () => {
    renderItem();

    clickRename();

    const input = screen.getByLabelText("New title");
    expect(input.value).toBe("Trip ideas");
    expect(document.activeElement).toBe(input);
    expect(
      screen.queryByRole("link", { name: "Trip ideas" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Save" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Cancel" })
    ).toBeTruthy();
  });

  test("Cancel puts the name back without renaming", () => {
    const renameAction = renderItem();

    clickRename();
    fireEvent.change(screen.getByLabelText("New title"), {
      target: { value: "Something else" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Cancel" })
    );

    expect(
      screen.getByRole("link", { name: "Trip ideas" })
    ).toBeTruthy();
    expect(screen.queryByLabelText("New title")).toBeNull();
    expect(renameAction).not.toHaveBeenCalled();
  });

  test("Escape puts the name back without renaming", () => {
    const renameAction = renderItem();

    clickRename();
    fireEvent.keyDown(screen.getByLabelText("New title"), {
      key: "Escape"
    });

    expect(
      screen.getByRole("link", { name: "Trip ideas" })
    ).toBeTruthy();
    expect(renameAction).not.toHaveBeenCalled();
  });

  test("Save sends the new name and closes the text box", async () => {
    const renameAction = renderItem(
      vi.fn().mockResolvedValue(undefined)
    );

    clickRename();
    fireEvent.change(screen.getByLabelText("New title"), {
      target: { value: "Weekend trip" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save" })
    );

    await waitFor(() =>
      expect(renameAction).toHaveBeenCalledTimes(1)
    );
    const formData = renameAction.mock.calls[0][0];
    expect(formData.get("id")).toBe("session-1");
    expect(formData.get("title")).toBe("Weekend trip");
    await waitFor(() =>
      expect(screen.queryByLabelText("New title")).toBeNull()
    );
  });

  test("names a session without a title Untitled session", () => {
    render(
      <ul>
        <SessionListItem
          session={{ id: "session-2", title: null }}
          renameAction={vi.fn()}
          deleteAction={vi.fn()}
        />
      </ul>
    );

    expect(
      screen.getByRole("link", { name: "Untitled session" })
    ).toBeTruthy();
  });
});
