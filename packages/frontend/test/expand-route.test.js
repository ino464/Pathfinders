import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from "vitest";

const fake = vi.hoisted(() => {
  class ExpandError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  return { ExpandError, expand: null, user: null };
});

vi.mock("../lib/supabase-server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () =>
        fake.user
          ? { data: { user: fake.user }, error: null }
          : {
              data: { user: null },
              error: new Error("Auth session missing!")
            }
    }
  })
}));

vi.mock("../lib/expand", () => ({
  ExpandError: fake.ExpandError,
  expandNode: (...args) => fake.expand(...args)
}));

const { POST } = await import("../app/api/expand/route");

const SESSION = "11111111-1111-4111-8111-111111111111";
const NODE = "22222222-2222-4222-8222-222222222222";

function post(body) {
  return POST(
    new Request("http://localhost/api/expand", {
      method: "POST",
      body:
        typeof body === "string" ? body : JSON.stringify(body)
    })
  );
}

describe("POST /api/expand", () => {
  beforeEach(() => {
    fake.user = { id: "user-1" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.expand = vi.fn(async () => ({
      nodes: [{ id: "c1" }],
      edges: [{ id: "e1" }]
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("answers 201 with the new children", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeId: NODE
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      nodes: [{ id: "c1" }],
      edges: [{ id: "e1" }]
    });
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE],
      ""
    );
  });

  test("answers 401 without expanding when nobody is signed in", async () => {
    fake.user = null;

    const response = await post({
      sessionId: SESSION,
      nodeId: NODE
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Sign in to expand ideas."
    });
    expect(fake.expand).not.toHaveBeenCalled();
  });

  test("answers 401 before reading an invalid body when nobody is signed in", async () => {
    fake.user = null;

    const response = await post("not json");

    expect(response.status).toBe(401);
    expect(fake.expand).not.toHaveBeenCalled();
  });

  test("answers 400 when the body is not JSON", async () => {
    const response = await post("not json");

    expect(response.status).toBe(400);
    expect(fake.expand).not.toHaveBeenCalled();
  });

  test.each([
    ["a missing nodeId", { sessionId: SESSION }],
    [
      "a session id that is not a UUID",
      { sessionId: "s1", nodeId: NODE }
    ],
    [
      "a node id that is not a string",
      { sessionId: SESSION, nodeId: 7 }
    ]
  ])("answers 400 for %s", async (_, body) => {
    const response = await post(body);

    expect(response.status).toBe(400);
    expect(fake.expand).not.toHaveBeenCalled();
  });

  test("answers with the status and message of an expand error", async () => {
    fake.expand = vi.fn(async () => {
      throw new fake.ExpandError(429, "Too many expansions.");
    });

    const response = await post({
      sessionId: SESSION,
      nodeId: NODE
    });

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: "Too many expansions."
    });
  });

  test("answers 500 without details for any other error", async () => {
    fake.expand = vi.fn(async () => {
      throw new Error("secret detail");
    });

    const response = await post({
      sessionId: SESSION,
      nodeId: NODE
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "The expansion failed."
    });
  });
});

describe("POST /api/expand direction (#52)", () => {
  beforeEach(() => {
    fake.user = { id: "user-1" };
    fake.expand = vi.fn(async () => ({ nodes: [], edges: [] }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    ["a number", 7],
    ["an object", { text: "cheaper options" }],
    ["an array", ["cheaper options"]],
    ["a boolean", true],
    [
      "a string of 501 characters after trimming",
      `  ${"a".repeat(501)}  `
    ]
  ])(
    "case 7: answers 400 for a direction that is %s, without expanding",
    async (_, instruction) => {
      const response = await post({
        sessionId: SESSION,
        nodeId: NODE,
        instruction
      });

      expect(response.status).toBe(400);
      expect(fake.expand).not.toHaveBeenCalled();
    }
  );

  test("rule 8: passes a direction of exactly 500 characters after trimming", async () => {
    const direction = "a".repeat(500);

    const response = await post({
      sessionId: SESSION,
      nodeId: NODE,
      instruction: `   ${direction}   `
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE],
      direction
    );
  });

  test.each([
    ["a missing", {}],
    ["a null", { instruction: null }],
    ["a blank", { instruction: "   " }]
  ])(
    "rule 9: passes an empty direction for %s instruction",
    async (_, extra) => {
      const response = await post({
        sessionId: SESSION,
        nodeId: NODE,
        ...extra
      });

      expect(response.status).toBe(201);
      expect(fake.expand).toHaveBeenCalledWith(
        SESSION,
        [NODE],
        ""
      );
    }
  );

  test("passes the trimmed direction to the expansion", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeId: NODE,
      instruction: "  cheaper options  "
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE],
      "cheaper options"
    );
  });
});

// Issue #73: the body may carry `nodeIds`, one to four UUIDs (#114).
// `nodeId` is still accepted until the client moves over.
describe("POST /api/expand nodeIds (#73)", () => {
  const NODE_2 = "33333333-3333-4333-8333-333333333333";
  const NODE_3 = "44444444-4444-4444-8444-444444444444";
  const NODE_4 = "55555555-5555-4555-8555-555555555555";
  const NODE_5 = "66666666-6666-4666-8666-666666666666";

  beforeEach(() => {
    fake.user = { id: "user-1" };
    fake.expand = vi.fn(async () => ({ nodes: [], edges: [] }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("passes two node ids to the expansion", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeIds: [NODE, NODE_2]
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE, NODE_2],
      ""
    );
  });

  // the cap is MAX_SELECTED, shared with the canvas (#114)
  test.each([
    ["three", [NODE, NODE_2, NODE_3]],
    ["four", [NODE, NODE_2, NODE_3, NODE_4]]
  ])(
    "passes %s node ids to the expansion",
    async (_, nodeIds) => {
      const response = await post({
        sessionId: SESSION,
        nodeIds
      });

      expect(response.status).toBe(201);
      expect(fake.expand).toHaveBeenCalledWith(
        SESSION,
        nodeIds,
        ""
      );
    }
  );

  test("refuses five node ids with the cap in the message", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeIds: [NODE, NODE_2, NODE_3, NODE_4, NODE_5]
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "nodeIds must be a list of 1 to 4 UUIDs."
    });
    expect(fake.expand).not.toHaveBeenCalled();
  });

  test("accepts one id in nodeIds", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeIds: [NODE]
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE],
      ""
    );
  });

  test("still accepts a single nodeId", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeId: NODE
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE],
      ""
    );
  });

  test("passes the trimmed direction with two nodes", async () => {
    const response = await post({
      sessionId: SESSION,
      nodeIds: [NODE, NODE_2],
      instruction: "  cheaper options  "
    });

    expect(response.status).toBe(201);
    expect(fake.expand).toHaveBeenCalledWith(
      SESSION,
      [NODE, NODE_2],
      "cheaper options"
    );
  });

  test.each([
    ["neither nodeId nor nodeIds", {}],
    ["an empty nodeIds", { nodeIds: [] }],
    ["nodeIds that is not an array", { nodeIds: NODE }],
    ["an id that is not a UUID", { nodeIds: [NODE, "n2"] }],
    ["an id that is not a string", { nodeIds: [NODE, 7] }],
    ["the same id twice", { nodeIds: [NODE, NODE] }],
    [
      "the same id twice in different case",
      { nodeIds: [NODE, NODE.toUpperCase()] }
    ],
    [
      "both nodeId and nodeIds",
      { nodeId: NODE, nodeIds: [NODE_2] }
    ]
  ])(
    "answers 400 for %s, without expanding",
    async (_, extra) => {
      const response = await post({
        sessionId: SESSION,
        ...extra
      });

      expect(response.status).toBe(400);
      expect(fake.expand).not.toHaveBeenCalled();
    }
  );
});
