// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ImportSessionForm } from "../app/import-session-form";

afterEach(cleanup);

function submit() {
  fireEvent.submit(
    screen.getByLabelText("Import a session").closest("form")
  );
}

describe("ImportSessionForm", () => {
  test("shows a file box and an Import button", () => {
    render(<ImportSessionForm action={vi.fn()} />);

    expect(screen.getByLabelText("Import a session").type).toBe(
      "file"
    );
    expect(
      screen.getByRole("button", { name: "Import" })
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("has one button, which opens the file picker", () => {
    render(<ImportSessionForm action={vi.fn()} />);
    const fileInput = screen.getByLabelText("Import a session");
    const openPicker = vi
      .spyOn(fileInput, "click")
      .mockImplementation(() => {});

    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Import" })
    );

    expect(openPicker).toHaveBeenCalledTimes(1);
  });

  test("imports a file as soon as it is chosen", async () => {
    const action = vi.fn().mockResolvedValue(null);
    render(<ImportSessionForm action={action} />);
    const file = new File(["{}"], "session.json", {
      type: "application/json"
    });

    fireEvent.change(
      screen.getByLabelText("Import a session"),
      {
        target: { files: [file] }
      }
    );

    await waitFor(() =>
      expect(action).toHaveBeenCalledTimes(1)
    );
    expect(action.mock.calls[0][1]).toBeInstanceOf(FormData);
  });

  test("does nothing when the picker closes without a file", async () => {
    const action = vi.fn().mockResolvedValue(null);
    render(<ImportSessionForm action={action} />);

    fireEvent.change(
      screen.getByLabelText("Import a session"),
      {
        target: { files: [] }
      }
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(action).not.toHaveBeenCalled();
  });

  test("sends the form to the action", async () => {
    const action = vi.fn().mockResolvedValue(null);
    render(<ImportSessionForm action={action} />);

    submit();

    await waitFor(() =>
      expect(action).toHaveBeenCalledTimes(1)
    );
    // useActionState hands the action the last result, then the form
    expect(action.mock.calls[0][0]).toBeNull();
    expect(action.mock.calls[0][1]).toBeInstanceOf(FormData);
  });

  test("shows the reason a file was refused", async () => {
    const action = vi.fn().mockResolvedValue({
      error: "This file is not valid JSON."
    });
    render(<ImportSessionForm action={action} />);

    submit();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "This file is not valid JSON."
    );
  });
});
