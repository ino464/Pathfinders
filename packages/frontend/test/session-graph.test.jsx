// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from "vitest";

const fake = vi.hoisted(() => ({
  requestBrainstorm: null,
  requestChat: null,
  fitView: null,
  flowReady: false
}));

// the canvas gets a flow instance whose fitView the tests watch
vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal();
  const { createElement } = await import("react");
  return {
    ...actual,
    ReactFlow: (props) =>
      createElement(actual.ReactFlow, {
        ...props,
        onInit: (flow) => {
          props.onInit?.({ ...flow, fitView: fake.fitView });
          fake.flowReady = true;
        }
      })
  };
});

vi.mock("../lib/chat-client", () => ({
  requestChat: (...args) => fake.requestChat(...args)
}));

vi.mock("../lib/expand-client", () => ({
  requestBrainstorm: (...args) =>
    fake.requestBrainstorm(...args)
}));

// the server actions reach Supabase; these tests do not call them
vi.mock("../app/sessions/[id]/node-actions", () => ({
  addManualChildAction: vi.fn(),
  editNodeAction: vi.fn(),
  pruneNodeAction: vi.fn(),
  setNodeStatusAction: vi.fn()
}));

const { SessionGraph } = await import("../app/session-graph");
const {
  addManualChildAction,
  editNodeAction,
  setNodeStatusAction
} = await import("../app/sessions/[id]/node-actions");

// React Flow measures the canvas with ResizeObserver, which jsdom
// does not have
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  fake.fitView = vi.fn();
  fake.flowReady = false;
});

// React Flow hands over its instance after the first render
async function renderReadyGraph() {
  renderGraph();
  await waitFor(() => expect(fake.flowReady).toBe(true));
}

afterEach(cleanup);

function node(id, content) {
  return {
    id,
    position: { x: 0, y: 0 },
    data: { content, status: "pending" }
  };
}

function edge(source, target) {
  return { id: `${source}-${target}`, source, target };
}

// root -> left, right, other
const GRAPH = {
  nodes: [
    node("root", "Dinner"),
    node("left", "Tacos"),
    node("right", "Sushi"),
    node("other", "Pizza")
  ],
  edges: [
    edge("root", "left"),
    edge("root", "right"),
    edge("root", "other")
  ]
};

function renderGraph() {
  render(<SessionGraph graph={GRAPH} sessionId="session-1" />);
}

function clickIdea(text, options = {}) {
  fireEvent.click(screen.getByText(text), options);
}

// the heading, then one line per selected idea
function selectionLines() {
  return [
    ...document.querySelectorAll(
      ".session-graph__selected p, .session-graph__selected li"
    )
  ].map((el) => el.textContent);
}

function canvasNode(text) {
  return screen
    .getAllByText(text)
    .map((el) => el.closest(".react-flow__node"))
    .find(Boolean);
}

function selectBrainstormMode() {
  fireEvent.click(
    screen.getByRole("button", { name: "Brainstorm" })
  );
}

describe("SessionGraph selection", () => {
  beforeEach(() => {
    fake.requestBrainstorm = vi.fn(async () => ({
      nodes: [node("new", "Sushi tacos")],
      edges: [edge("left", "new"), edge("right", "new")]
    }));
    fake.requestChat = vi.fn(
      async () => "They are both dinners."
    );
  });

  test("a click selects one idea and enables its actions", () => {
    renderGraph();

    clickIdea("Tacos");

    expect(selectionLines()).toEqual([
      "Selected idea:",
      "Tacos"
    ]);
    expect(
      screen.getByRole("button", { name: "Delete branch" })
        .disabled
    ).toBe(false);
  });

  test("a selection fades the ideas outside its path", () => {
    renderGraph();
    const faded = () =>
      [
        ...document.querySelectorAll(
          ".react-flow__node.is-faded"
        )
      ]
        .map((el) => el.textContent)
        .sort();

    expect(faded()).toEqual([]);

    clickIdea("Tacos");
    expect(faded()).toEqual(["Pizza", "Sushi"]);

    clickIdea("Sushi", { shiftKey: true });
    expect(faded()).toEqual(["Pizza"]);
  });

  test("a Shift-click selects a second idea and enables brainstorm", () => {
    renderGraph();

    clickIdea("Tacos");
    clickIdea("Sushi", { shiftKey: true });
    selectBrainstormMode();

    expect(selectionLines()).toEqual([
      "Selected ideas:",
      "Tacos",
      "Sushi"
    ]);
    expect(
      screen.getByRole("button", { name: "Expand" }).disabled
    ).toBe(false);
    for (const name of [
      "Flag as liked",
      "Flag as disliked",
      "Save text",
      "Add child",
      "Delete branch"
    ]) {
      expect(
        screen.getByRole("button", { name }).disabled
      ).toBe(true);
    }
  });

  // one selected idea and a multi-node selection look different
  // (#110)
  test("a multi-node selection numbers its cards, and a single selection does not", () => {
    renderGraph();

    clickIdea("Tacos");
    expect(canvasNode("Tacos").firstChild.className).toContain(
      "is-selected"
    );
    expect(
      document.querySelector(".session-node__order")
    ).toBeNull();

    clickIdea("Sushi", { shiftKey: true });
    for (const idea of ["Tacos", "Sushi"]) {
      const card = canvasNode(idea).firstChild;
      expect(card.className).toContain("is-multi-selected");
      expect(card.className).not.toContain("is-selected");
    }
    // the card's role makes its badge presentational, so the
    // badge is found by its label
    expect(
      canvasNode("Tacos").querySelector(
        '[aria-label="Selected 1 of 2"]'
      )
    ).toBeTruthy();
    expect(
      canvasNode("Sushi").querySelector(
        '[aria-label="Selected 2 of 2"]'
      )
    ).toBeTruthy();
  });

  // up to four ideas can be combined (#114)
  test("four selected ideas can brainstorm, and a fifth Shift-click replaces them", () => {
    render(
      <SessionGraph
        graph={{
          nodes: [...GRAPH.nodes, node("extra", "Ramen")],
          edges: [...GRAPH.edges, edge("root", "extra")]
        }}
        sessionId="session-1"
      />
    );

    clickIdea("Tacos");
    clickIdea("Sushi", { shiftKey: true });
    clickIdea("Pizza", { shiftKey: true });
    clickIdea("Ramen", { shiftKey: true });
    selectBrainstormMode();

    expect(selectionLines()).toEqual([
      "Selected ideas:",
      "Tacos",
      "Sushi",
      "Pizza",
      "Ramen"
    ]);
    expect(
      screen.getByRole("button", { name: "Expand" }).disabled
    ).toBe(false);

    fireEvent.click(canvasNode("Dinner"), { shiftKey: true });

    expect(selectionLines()).toEqual([
      "Selected idea:",
      "Dinner"
    ]);
  });

  // the markers are coloured dots, not flag symbols
  test("the markers show dots", () => {
    renderGraph();

    for (const name of ["Flag as liked", "Flag as disliked"]) {
      const button = screen.getByRole("button", { name });
      expect(
        button.querySelector(".flag-toggle__dot")
      ).toBeTruthy();
      expect(button.textContent).toBe("");
    }
  });

  test("a liked idea keeps its place on the canvas", async () => {
    // the saved node comes back with the stored position, which
    // is empty
    setNodeStatusAction.mockResolvedValueOnce({
      id: "left",
      position: { x: 0, y: 0 },
      data: { content: "Tacos", status: "accepted" }
    });
    renderGraph();
    clickIdea("Tacos");
    const before = canvasNode("Tacos").style.transform;

    fireEvent.click(
      screen.getByRole("button", { name: "Flag as liked" })
    );

    await waitFor(() =>
      expect(
        canvasNode("Tacos").querySelector(
          ".session-node__flag--accepted"
        )
      ).toBeTruthy()
    );
    expect(canvasNode("Tacos").style.transform).toBe(before);
  });

  test("an edited idea with a title shows the new text on its card", async () => {
    render(
      <SessionGraph
        graph={{
          nodes: [
            node("root", "Dinner"),
            {
              ...node("left", "A long description of tacos"),
              data: {
                content: "A long description of tacos",
                title: "Taco night",
                status: "pending"
              }
            }
          ],
          edges: [edge("root", "left")]
        }}
        sessionId="session-1"
      />
    );
    // the server clears the title on an edit (#121)
    editNodeAction.mockResolvedValueOnce({
      id: "left",
      position: { x: 0, y: 0 },
      data: {
        content: "Fish tacos",
        title: null,
        status: "pending"
      }
    });
    clickIdea("Taco night");
    const before = canvasNode("Taco night").style.transform;

    fireEvent.change(screen.getByLabelText("Edit idea"), {
      target: { value: "Fish tacos" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save text" })
    );

    await waitFor(() =>
      expect(canvasNode("Fish tacos")).toBeTruthy()
    );
    expect(screen.queryByText("Taco night")).toBeNull();
    expect(canvasNode("Fish tacos").style.transform).toBe(
      before
    );
    expect(editNodeAction).toHaveBeenCalledWith(
      "session-1",
      "left",
      "Fish tacos"
    );
  });

  // a longer text makes the middle card taller, so the layout
  // runs again and the other cards move instead of overlapping
  test("an edit that makes a card taller moves the cards below it", async () => {
    const long = "A long taco crawl across town "
      .repeat(8)
      .trim();
    editNodeAction.mockResolvedValueOnce({
      id: "right",
      position: { x: 0, y: 0 },
      data: { content: long, title: null, status: "pending" }
    });
    renderGraph();
    clickIdea("Sushi");
    const others = ["Tacos", "Pizza"].map(
      (text) => canvasNode(text).style.transform
    );

    fireEvent.change(screen.getByLabelText("Edit idea"), {
      target: { value: long }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save text" })
    );

    await waitFor(() => expect(canvasNode(long)).toBeTruthy());
    expect(
      ["Tacos", "Pizza"].map(
        (text) => canvasNode(text).style.transform
      )
    ).not.toEqual(others);
  });

  test("an edit that keeps the card height keeps every card in place", async () => {
    editNodeAction.mockResolvedValueOnce({
      id: "left",
      position: { x: 0, y: 0 },
      data: {
        content: "Tamales",
        title: null,
        status: "pending"
      }
    });
    renderGraph();
    clickIdea("Tacos");
    const before = ["Tacos", "Sushi", "Pizza"].map(
      (text) => canvasNode(text).style.transform
    );

    fireEvent.change(screen.getByLabelText("Edit idea"), {
      target: { value: "Tamales" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save text" })
    );

    await waitFor(() =>
      expect(canvasNode("Tamales")).toBeTruthy()
    );
    expect(
      ["Tamales", "Sushi", "Pizza"].map(
        (text) => canvasNode(text).style.transform
      )
    ).toEqual(before);
  });

  // the hint follows the selection cap (#114)
  test("the hint says how many ideas can be combined", () => {
    renderGraph();

    expect(
      screen.getByText(
        "Select an idea to expand it. Shift-click up to 3 more ideas to combine them."
      )
    ).toBeTruthy();
  });

  // deleting the starting idea would leave a session with no
  // ideas and no way to add one
  test("Delete branch is off for the starting idea", () => {
    renderGraph();
    const deleteBranch = () =>
      screen.getByRole("button", { name: "Delete branch" });

    clickIdea("Dinner");
    expect(deleteBranch().disabled).toBe(true);

    clickIdea("Tacos");
    expect(deleteBranch().disabled).toBe(false);
  });

  test("brainstorming from two ideas sends both and shows the new idea", async () => {
    renderGraph();

    clickIdea("Tacos");
    clickIdea("Sushi", { metaKey: true });
    selectBrainstormMode();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand" })
    );

    expect(await screen.findByText("Sushi tacos")).toBeTruthy();
    expect(fake.requestBrainstorm).toHaveBeenCalledWith(
      "session-1",
      ["left", "right"],
      ""
    );
  });

  // the canvas shows which ideas the model is working from, not
  // only the Expand button (#110)
  test("a running brainstorm marks its ideas on the canvas until it finishes", async () => {
    let finish;
    fake.requestBrainstorm = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    renderGraph();

    clickIdea("Tacos");
    selectBrainstormMode();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand" })
    );

    const card = canvasNode("Tacos").firstChild;
    expect(card.className).toContain("is-pending");
    expect(card.textContent).toContain("Brainstorming…");
    expect(
      canvasNode("Sushi").firstChild.className
    ).not.toContain("is-pending");
    expect(
      document
        .querySelector(".session-graph")
        .getAttribute("aria-busy")
    ).toBe("true");

    finish({ nodes: [], edges: [] });
    await waitFor(() =>
      expect(
        canvasNode("Tacos").firstChild.className
      ).not.toContain("is-pending")
    );
    expect(
      document.querySelector(".session-node__pending")
    ).toBeNull();
  });

  test("a refused brainstorm shows the server message", async () => {
    fake.requestBrainstorm = vi.fn(async () => {
      throw new Error("Node not found in this session.");
    });
    renderGraph();

    clickIdea("Tacos");
    selectBrainstormMode();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand" })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Node not found in this session."
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Expand" }).disabled
      ).toBe(false)
    );
  });

  // the error floats over the canvas and can be dismissed (#110)
  test("a brainstorm error sits on the canvas and can be dismissed", async () => {
    fake.requestBrainstorm = vi.fn(async () => {
      throw new Error("The model request failed.");
    });
    renderGraph();

    clickIdea("Tacos");
    selectBrainstormMode();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand" })
    );

    const alert = await screen.findByRole("alert");
    expect(alert.closest(".session-graph")).toBeTruthy();
    expect(alert.closest(".session-panel")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss error" })
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a chat turn sends the selected node and leaves the canvas unchanged", async () => {
    renderGraph();
    clickIdea("Tacos");
    const nodeCount = document.querySelectorAll(
      ".react-flow__node"
    ).length;

    fireEvent.change(screen.getByLabelText("Chat message"), {
      target: { value: "How does this fit?" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Send" })
    );

    expect(
      await screen.findByText("They are both dinners.")
    ).toBeTruthy();
    expect(fake.requestChat).toHaveBeenCalledWith(
      "session-1",
      ["left"],
      [],
      "How does this fit?"
    );
    expect(
      document.querySelectorAll(".react-flow__node").length
    ).toBe(nodeCount);
  });
});

// new ideas can land outside the view, so the view fits the
// graph after ideas are added, and only then (#124)
// a session with only its starting idea says how to grow it
// (#110)
// A card shows its title. Its arrow opens the full description
// under the title without changing the selection.
describe("SessionGraph card description", () => {
  const description = (text) =>
    `${text}, with a longer description that does not fit on the card`;

  function titled(id, title) {
    return {
      ...node(id, description(title)),
      data: {
        title,
        content: description(title),
        status: "pending"
      }
    };
  }

  function renderTitledGraph() {
    render(
      <SessionGraph
        graph={{
          nodes: [
            node("root", "Dinner"),
            titled("left", "Taco night"),
            titled("right", "Sushi bar"),
            titled("other", "Pizza party")
          ],
          edges: [
            edge("root", "left"),
            edge("root", "right"),
            edge("root", "other")
          ]
        }}
        sessionId="session-1"
      />
    );
  }

  // jsdom has no layout, so React Flow keeps the cards hidden,
  // and a hidden element has no accessible name. The arrow is
  // found by its class, and its label is checked.
  function arrow(title, name = "Show description") {
    const button = canvasNode(title).querySelector(
      ".session-node__toggle"
    );
    expect(button?.getAttribute("aria-label")).toBe(name);
    return button;
  }

  test("a titled card opens and closes its description", () => {
    renderTitledGraph();

    expect(
      canvasNode("Dinner").querySelector(
        ".session-node__toggle"
      )
    ).toBeNull();
    expect(
      arrow("Sushi bar").getAttribute("aria-expanded")
    ).toBe("false");

    fireEvent.click(arrow("Sushi bar"));

    expect(
      within(canvasNode("Sushi bar")).getByText(
        description("Sushi bar")
      )
    ).toBeTruthy();
    expect(
      arrow("Sushi bar", "Hide description").getAttribute(
        "aria-expanded"
      )
    ).toBe("true");
    // the arrow does not select the idea
    expect(selectionLines()).toHaveLength(1);
    expect(selectionLines()[0]).toMatch(/^Select an idea/);

    fireEvent.click(arrow("Sushi bar", "Hide description"));

    expect(
      within(canvasNode("Sushi bar")).queryByText(
        description("Sushi bar")
      )
    ).toBeNull();
  });

  test("an open card moves the other cards instead of covering them", () => {
    renderTitledGraph();
    const before = ["Taco night", "Pizza party"].map(
      (title) => canvasNode(title).style.transform
    );

    fireEvent.click(arrow("Sushi bar"));

    expect(
      ["Taco night", "Pizza party"].map(
        (title) => canvasNode(title).style.transform
      )
    ).not.toEqual(before);
  });

  test("a card stays open after a like", async () => {
    setNodeStatusAction.mockResolvedValueOnce({
      id: "right",
      position: { x: 0, y: 0 },
      data: {
        title: "Sushi bar",
        content: description("Sushi bar"),
        status: "accepted"
      }
    });
    renderTitledGraph();
    fireEvent.click(arrow("Sushi bar"));
    clickIdea("Sushi bar");

    fireEvent.click(
      screen.getByRole("button", { name: "Flag as liked" })
    );

    await waitFor(() =>
      expect(
        canvasNode("Sushi bar").querySelector(
          ".session-node--accepted"
        )
      ).toBeTruthy()
    );
    expect(
      within(canvasNode("Sushi bar")).getByText(
        description("Sushi bar")
      )
    ).toBeTruthy();
  });
});

// the canvas and the side panel sit side by side, and the page's
// own panels go at the bottom of the side panel (#110)
describe("SessionGraph layout", () => {
  test("puts the page's panels under the tools in the side panel", () => {
    render(
      <SessionGraph graph={GRAPH} sessionId="session-1">
        <section aria-label="Preferences">Preferences</section>
      </SessionGraph>
    );

    const panel = document.querySelector(".session-panel");
    expect(
      screen
        .getByRole("region", { name: "Preferences" })
        .closest(".session-panel")
    ).toBe(panel);
    expect(panel.lastElementChild.textContent).toBe(
      "Preferences"
    );
    expect(
      document.querySelector(
        ".session-workspace > .session-graph"
      )
    ).toBeTruthy();
  });
});

describe("SessionGraph empty canvas", () => {
  test("a lone starting idea shows a hint that can select it", () => {
    render(
      <SessionGraph
        graph={{ nodes: [node("root", "Dinner")], edges: [] }}
        sessionId="session-1"
      />
    );

    const hint = screen.getByText(
      "Only the starting idea so far."
    ).parentElement;
    expect(hint.textContent).toContain(
      "Select it, then choose Brainstorm and press Expand"
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Select the starting idea"
      })
    );

    expect(selectionLines()).toEqual([
      "Selected idea:",
      "Dinner"
    ]);
    expect(
      screen.queryByRole("button", {
        name: "Select the starting idea"
      })
    ).toBeNull();
    expect(
      screen.getByText("Only the starting idea so far.")
        .parentElement.textContent
    ).toContain("Choose Brainstorm and press Expand");
  });

  test("a graph with branches shows no hint", () => {
    renderGraph();
    expect(
      screen.queryByText("Only the starting idea so far.")
    ).toBeNull();
  });
});

describe("SessionGraph view", () => {
  beforeEach(() => {
    fake.requestBrainstorm = vi.fn(async () => ({
      nodes: [node("new", "Sushi tacos")],
      edges: [edge("left", "new")]
    }));
  });

  test("fits the view after a brainstorm", async () => {
    await renderReadyGraph();

    clickIdea("Tacos");
    selectBrainstormMode();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand" })
    );

    expect(await screen.findByText("Sushi tacos")).toBeTruthy();
    expect(fake.fitView).toHaveBeenCalledTimes(1);
  });

  test("fits the view after Add child", async () => {
    addManualChildAction.mockResolvedValueOnce({
      nodes: [node("kid", "Fish tacos")],
      edges: [edge("left", "kid")]
    });
    await renderReadyGraph();

    clickIdea("Tacos");
    fireEvent.change(screen.getByLabelText("Add child"), {
      target: { value: "Fish tacos" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Add child" })
    );

    expect(await screen.findByText("Fish tacos")).toBeTruthy();
    expect(fake.fitView).toHaveBeenCalledTimes(1);
  });

  test("does not move the view on a selection or a like", async () => {
    setNodeStatusAction.mockResolvedValueOnce({
      id: "left",
      position: { x: 0, y: 0 },
      data: { content: "Tacos", status: "accepted" }
    });
    await renderReadyGraph();

    clickIdea("Tacos");
    fireEvent.click(
      screen.getByRole("button", { name: "Flag as liked" })
    );

    await waitFor(() =>
      expect(setNodeStatusAction).toHaveBeenCalled()
    );
    expect(fake.fitView).not.toHaveBeenCalled();
  });
});
