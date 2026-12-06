// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { ChatPanel } from "../app/chat-panel";

afterEach(cleanup);

describe("ChatPanel", () => {
  test("shows turns, pending work, and a request error", () => {
    render(
      <ChatPanel
        turns={[
          { role: "user", content: "What connects these?" },
          { role: "assistant", content: "They share a goal." }
        ]}
        isPending
        error="The model request failed."
      />
    );

    expect(
      screen.getByText("What connects these?")
    ).toBeTruthy();
    expect(screen.getByText("They share a goal.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "Thinking…"
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "The model request failed."
    );
  });

  test("an empty chat says what to do next", () => {
    const { rerender } = render(<ChatPanel turns={[]} />);
    expect(
      screen.getByText(
        /No messages yet\. Ask about the selected/
      )
    ).toBeTruthy();

    rerender(<ChatPanel turns={[]} hasSelection={false} />);
    expect(
      screen.getByText(/No messages yet\. Select an idea/)
    ).toBeTruthy();
  });

  // each turn is styled by who wrote it, and the status line
  // stays in place with or without a status (#110)
  test("marks turns by role and keeps the status line", () => {
    const { container, rerender } = render(
      <ChatPanel
        turns={[
          { role: "user", content: "Why?" },
          { role: "assistant", content: "Because." }
        ]}
      />
    );

    expect(
      [...container.querySelectorAll(".chat-panel__turn")].map(
        (turn) => turn.className
      )
    ).toEqual([
      "chat-panel__turn chat-panel__turn--user",
      "chat-panel__turn chat-panel__turn--assistant"
    ]);
    expect(
      container.querySelector(".chat-panel__status")
    ).toBeTruthy();

    rerender(<ChatPanel turns={[]} isPending />);
    expect(
      container.querySelector(".chat-panel__status").textContent
    ).toBe("Thinking…");
  });
});
