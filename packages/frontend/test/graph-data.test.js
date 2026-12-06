import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({ client: null }));

vi.mock("../lib/supabase-server", () => ({
  createClient: async () => fake.client
}));

const {
  createSession,
  listSessions,
  renameSession,
  deleteSession,
  getSession,
  getLatestSession,
  getSessionGraph,
  getExpansionInputs,
  getExportInputs,
  addChildren,
  addManualChild,
  addNode,
  addEdge,
  updateNodeStatus,
  updateNodeContent,
  deleteSubtree,
  importSession,
  listPreferences,
  addPreference,
  removePreference,
  countChatTurnsSince,
  addChatTurn
} = await import("../lib/graph-data");

function fakeClient({
  user = { id: "user-1" },
  results = {}
} = {}) {
  const calls = [];

  function from(table) {
    const call = { table, ops: [] };
    calls.push(call);
    const builder = {};
    for (const op of [
      "select",
      "insert",
      "update",
      "delete",
      "eq",
      "gt",
      "is",
      "in",
      "order",
      "limit",
      "maybeSingle",
      "single"
    ]) {
      builder[op] = (...args) => {
        call.ops.push([op, ...args]);
        return builder;
      };
    }
    builder.then = (resolve, reject) => {
      const queue = results[table] ?? [];
      const next = queue.shift() ?? { data: null, error: null };
      return Promise.resolve(next).then(resolve, reject);
    };
    return builder;
  }

  async function rpc(name, args) {
    calls.push({ rpc: name, args });
    const queue = results.rpc ?? [];
    return queue.shift() ?? { data: null, error: null };
  }

  return {
    calls,
    from,
    rpc,
    auth: {
      getUser: async () => ({ data: { user }, error: null })
    }
  };
}

describe("createSession", () => {
  beforeEach(() => {
    fake.client = fakeClient({
      results: {
        sessions: [
          {
            data: { id: "s1", root_node_id: null },
            error: null
          },
          {
            data: { id: "s1", root_node_id: "n1" },
            error: null
          }
        ],
        nodes: [
          {
            data: {
              id: "n1",
              session_id: "s1",
              content: "Root"
            },
            error: null
          }
        ]
      }
    });
  });

  test("creates the session and links its root node", async () => {
    const { session, rootNode } = await createSession(
      "Root",
      "My session"
    );

    expect(rootNode.id).toBe("n1");
    expect(session.root_node_id).toBe("n1");

    const [sessionInsert, nodeInsert, sessionUpdate] =
      fake.client.calls;
    expect(sessionInsert.ops[0]).toEqual([
      "insert",
      { user_id: "user-1", title: "My session" }
    ]);
    expect(nodeInsert.ops[0]).toEqual([
      "insert",
      { session_id: "s1", content: "Root" }
    ]);
    expect(sessionUpdate.ops.slice(0, 2)).toEqual([
      ["update", { root_node_id: "n1" }],
      ["eq", "id", "s1"]
    ]);
  });

  test("throws when nobody is signed in", async () => {
    fake.client = fakeClient({ user: null });
    await expect(createSession("Root")).rejects.toThrow(
      "Not signed in"
    );
  });

  test("throws the Supabase error when an insert fails", async () => {
    const failure = new Error("insert failed");
    fake.client = fakeClient({
      results: { sessions: [{ data: null, error: failure }] }
    });
    await expect(createSession("Root")).rejects.toBe(failure);
  });
});

describe("getLatestSession", () => {
  test("returns the most recently updated live session", async () => {
    const session = {
      id: "s2",
      title: "Latest ideas",
      root_node_id: "root-2"
    };
    fake.client = fakeClient({
      results: { sessions: [{ data: session, error: null }] }
    });

    await expect(getLatestSession()).resolves.toEqual(session);

    const [call] = fake.client.calls;
    expect(call).toMatchObject({ table: "sessions" });
    expect(call.ops).toEqual([
      ["select", "id, title, root_node_id"],
      ["is", "deleted_at", null],
      ["order", "updated_at", { ascending: false }],
      ["limit", 1],
      ["maybeSingle"]
    ]);
  });

  test("returns null when the user has no sessions", async () => {
    fake.client = fakeClient({
      results: { sessions: [{ data: null, error: null }] }
    });

    await expect(getLatestSession()).resolves.toBeNull();
  });
});

// Checks the query, live sessions only and newest first
describe("listSessions", () => {
  test("returns live sessions, newest first", async () => {
    const sessions = [
      { id: "s2", title: "Newer", root_node_id: "n2" },
      { id: "s1", title: "Older", root_node_id: "n1" }
    ];
    fake.client = fakeClient({
      results: { sessions: [{ data: sessions, error: null }] }
    });

    await expect(listSessions()).resolves.toEqual(sessions);

    const [call] = fake.client.calls;
    expect(call).toMatchObject({ table: "sessions" });
    expect(call.ops).toEqual([
      ["select", "id, title, root_node_id, created_at"],
      ["is", "deleted_at", null],
      ["order", "created_at", { ascending: false }]
    ]);
  });
});

// deleteSession soft-deletes: it stamps deleted_at, never removes
// the row, and only touches a session that is still live.
describe("deleteSession", () => {
  // The row is kept and marked deleted, then its id is returned.
  test("marks the session deleted and returns its id", async () => {
    fake.client = fakeClient({
      results: {
        sessions: [{ data: { id: "s1" }, error: null }]
      }
    });

    await expect(deleteSession("s1")).resolves.toBe("s1");

    expect(fake.client.calls[0].ops.slice(0, 3)).toEqual([
      ["update", { deleted_at: expect.any(String) }],
      ["eq", "id", "s1"],
      ["is", "deleted_at", null]
    ]);
  });

  // A failed update, such as no live match, is rethrown.
  test("throws the Supabase error when the update fails", async () => {
    const failure = new Error("no rows");
    fake.client = fakeClient({
      results: { sessions: [{ data: null, error: failure }] }
    });

    await expect(deleteSession("s1")).rejects.toBe(failure);
  });
});

// getSession loads one live session by id, or null when none
// matches (missing, deleted, or someone else's).
describe("getSession", () => {
  // The query is limited to the id and to live sessions.
  test("returns the session", async () => {
    const session = {
      id: "s1",
      title: "Ideas",
      root_node_id: "n1"
    };
    fake.client = fakeClient({
      results: { sessions: [{ data: session, error: null }] }
    });

    await expect(getSession("s1")).resolves.toEqual(session);

    expect(fake.client.calls[0].ops).toEqual([
      ["select", "id, title, root_node_id"],
      ["eq", "id", "s1"],
      ["is", "deleted_at", null],
      ["maybeSingle"]
    ]);
  });

  // No matching row is not an error: the page shows not-found.
  test("returns null when there is no such session", async () => {
    fake.client = fakeClient({
      results: { sessions: [{ data: null, error: null }] }
    });

    await expect(getSession("s9")).resolves.toBeNull();
  });
});

// renameSession trims the title, refuses blank titles before
// touching the database, and surfaces Supabase errors.
describe("renameSession", () => {
  // The saved title has no leading or trailing spaces.
  test("trims the title and returns the updated session", async () => {
    const updated = {
      id: "s1",
      title: "Study plan",
      root_node_id: "n1",
      created_at: "2026-10-30T00:00:00Z"
    };
    fake.client = fakeClient({
      results: { sessions: [{ data: updated, error: null }] }
    });

    await expect(
      renameSession("s1", "  Study plan  ")
    ).resolves.toEqual(updated);

    expect(fake.client.calls[0].ops.slice(0, 2)).toEqual([
      ["update", { title: "Study plan" }],
      ["eq", "id", "s1"]
    ]);
  });

  // A blank or missing title is rejected with no query made
  test.each(["", "   ", undefined])(
    "rejects the title %j without calling the database",
    async (title) => {
      fake.client = fakeClient();

      await expect(renameSession("s1", title)).rejects.toThrow(
        "Title must be a non-empty string"
      );
      expect(fake.client.calls).toHaveLength(0);
    }
  );

  // A failed update, such as no matching row, is rethrown
  test("throws the Supabase error when the update fails", async () => {
    const failure = new Error("no rows");
    fake.client = fakeClient({
      results: { sessions: [{ data: null, error: failure }] }
    });

    await expect(renameSession("s1", "New")).rejects.toBe(
      failure
    );
  });
});

describe("getSessionGraph", () => {
  test("returns live nodes and edges in React Flow shape", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [
          {
            data: [
              {
                id: "r",
                content: "Root",
                status: "pending",
                position_x: 10,
                position_y: 20
              },
              {
                id: "a",
                content: "Idea A",
                title: "Short title",
                status: "pending",
                position_x: null,
                position_y: null
              }
            ],
            error: null
          }
        ],
        edges: [
          {
            data: [
              {
                id: "e1",
                parent_node_id: "r",
                child_node_id: "a"
              },
              {
                id: "e2",
                parent_node_id: "a",
                child_node_id: "deleted"
              }
            ],
            error: null
          }
        ]
      }
    });

    const graph = await getSessionGraph("s1");

    expect(graph).toEqual({
      nodes: [
        {
          id: "r",
          position: { x: 10, y: 20 },
          data: {
            content: "Root",
            title: null,
            status: "pending"
          }
        },
        {
          id: "a",
          position: { x: 0, y: 0 },
          data: {
            content: "Idea A",
            title: "Short title",
            status: "pending"
          }
        }
      ],
      edges: [{ id: "e1", source: "r", target: "a" }]
    });

    const nodesCall = fake.client.calls.find(
      (call) => call.table === "nodes"
    );
    expect(nodesCall.ops).toContainEqual([
      "eq",
      "session_id",
      "s1"
    ]);
    expect(nodesCall.ops).toContainEqual([
      "is",
      "deleted_at",
      null
    ]);
  });
});

describe("getExpansionInputs", () => {
  test("returns raw rows, deleted nodes included", async () => {
    const nodes = [
      {
        id: "r",
        content: "Root",
        status: "pending",
        created_at: "2026-01-01T00:00:01Z",
        deleted_at: null
      },
      {
        id: "a",
        content: "Idea A",
        status: "pending",
        created_at: "2026-01-01T00:00:02Z",
        deleted_at: "2026-01-02T00:00:00Z"
      }
    ];
    const edges = [{ parent_node_id: "r", child_node_id: "a" }];
    const preferences = [
      {
        id: "p",
        content: "Keep it cheap",
        created_at: "2026-01-01T00:00:03Z"
      }
    ];
    fake.client = fakeClient({
      results: {
        nodes: [{ data: nodes, error: null }],
        edges: [{ data: edges, error: null }],
        preferences: [{ data: preferences, error: null }]
      }
    });

    const inputs = await getExpansionInputs("s1");

    expect(inputs).toEqual({ nodes, edges, preferences });
    for (const call of fake.client.calls) {
      expect(call.ops).toContainEqual([
        "eq",
        "session_id",
        "s1"
      ]);
      expect(call.ops.map(([op]) => op)).not.toContain("is");
    }
  });

  test("does not select the title, so it cannot reach the model (#90)", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [{ data: [], error: null }],
        edges: [{ data: [], error: null }],
        preferences: [{ data: [], error: null }]
      }
    });

    await getExpansionInputs("s1");

    const nodesCall = fake.client.calls.find(
      (call) => call.table === "nodes"
    );
    const select = nodesCall.ops.find(
      ([op]) => op === "select"
    );
    expect(select[1]).toContain("content");
    expect(select[1]).not.toContain("title");
  });

  test("throws the Supabase error when a read fails", async () => {
    const failure = new Error("read failed");
    fake.client = fakeClient({
      results: { preferences: [{ data: null, error: failure }] }
    });
    await expect(getExpansionInputs("s1")).rejects.toBe(
      failure
    );
  });
});

describe("getExportInputs", () => {
  // the export file keeps each node's title (#120)
  test("selects the title with the rest of the session's rows", async () => {
    const nodes = [
      {
        id: "r",
        title: null,
        content: "Root",
        status: "pending",
        created_at: "2026-01-01T00:00:01Z",
        deleted_at: null
      },
      {
        id: "a",
        title: "Idea A",
        content: "A longer description",
        status: "accepted",
        created_at: "2026-01-01T00:00:02Z",
        deleted_at: null
      }
    ];
    fake.client = fakeClient({
      results: {
        nodes: [{ data: nodes, error: null }],
        edges: [{ data: [], error: null }],
        preferences: [{ data: [], error: null }]
      }
    });

    const inputs = await getExportInputs("s1");

    expect(inputs).toEqual({
      nodes,
      edges: [],
      preferences: []
    });
    const nodesCall = fake.client.calls.find(
      (call) => call.table === "nodes"
    );
    const select = nodesCall.ops.find(
      ([op]) => op === "select"
    );
    expect(select[1]).toContain("title");
    expect(nodesCall.ops).toContainEqual([
      "eq",
      "session_id",
      "s1"
    ]);
  });
});

describe("addChildren", () => {
  test("calls add_children_to_parents and returns React Flow shapes", async () => {
    fake.client = fakeClient({
      results: {
        rpc: [
          {
            data: {
              nodes: [
                {
                  id: "c1",
                  content: "Child",
                  title: "Child title",
                  status: "pending",
                  position_x: null,
                  position_y: null
                }
              ],
              edges: [
                {
                  id: "e1",
                  parent_node_id: "p",
                  child_node_id: "c1"
                }
              ]
            },
            error: null
          }
        ]
      }
    });

    const children = await addChildren(
      "s1",
      "p",
      ["Child"],
      ["Child title"]
    );

    expect(children).toEqual({
      nodes: [
        {
          id: "c1",
          position: { x: 0, y: 0 },
          data: {
            content: "Child",
            title: "Child title",
            status: "pending"
          }
        }
      ],
      edges: [{ id: "e1", source: "p", target: "c1" }]
    });
    expect(fake.client.calls).toEqual([
      {
        rpc: "add_children_to_parents",
        args: {
          p_session_id: "s1",
          p_parent_node_ids: ["p"],
          p_contents: ["Child"],
          p_titles: ["Child title"]
        }
      }
    ]);
  });

  test("sends a null title for each child when no titles are given", async () => {
    fake.client = fakeClient({
      results: {
        rpc: [{ data: { nodes: [], edges: [] }, error: null }]
      }
    });

    await addChildren("s1", "p", ["One", "Two"]);

    expect(fake.client.calls[0].args.p_titles).toEqual([
      null,
      null
    ]);
  });

  test("throws the Supabase error when the call fails", async () => {
    const failure = new Error("rpc failed");
    fake.client = fakeClient({
      results: { rpc: [{ data: null, error: failure }] }
    });
    await expect(
      addChildren("s1", "p", ["Child"])
    ).rejects.toBe(failure);
  });

  test("sends several parents and returns an edge for each", async () => {
    fake.client = fakeClient({
      results: {
        rpc: [
          {
            data: {
              nodes: [
                {
                  id: "c1",
                  content: "Child",
                  status: "pending",
                  position_x: null,
                  position_y: null
                }
              ],
              edges: [
                {
                  id: "e1",
                  parent_node_id: "p1",
                  child_node_id: "c1"
                },
                {
                  id: "e2",
                  parent_node_id: "p2",
                  child_node_id: "c1"
                }
              ]
            },
            error: null
          }
        ]
      }
    });

    const children = await addChildren(
      "s1",
      ["p1", "p2"],
      ["Child"]
    );

    expect(children.edges).toEqual([
      { id: "e1", source: "p1", target: "c1" },
      { id: "e2", source: "p2", target: "c1" }
    ]);
    expect(fake.client.calls).toEqual([
      {
        rpc: "add_children_to_parents",
        args: {
          p_session_id: "s1",
          p_parent_node_ids: ["p1", "p2"],
          p_contents: ["Child"],
          p_titles: [null]
        }
      }
    ]);
  });
});

describe("addManualChild", () => {
  test("delegates one child to add_children_to_parents", async () => {
    fake.client = fakeClient({
      results: {
        rpc: [
          {
            data: { nodes: [], edges: [] },
            error: null
          }
        ]
      }
    });

    await addManualChild("s1", "p1", "Written child");

    expect(fake.client.calls).toEqual([
      {
        rpc: "add_children_to_parents",
        args: {
          p_session_id: "s1",
          p_parent_node_ids: ["p1"],
          p_contents: ["Written child"],
          p_titles: [null]
        }
      }
    ]);
  });
});

describe("addNode", () => {
  test("inserts the node and returns it in React Flow shape", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [
          {
            data: {
              id: "n2",
              content: "Idea",
              status: "pending",
              position_x: 5,
              position_y: 15
            },
            error: null
          }
        ]
      }
    });

    const node = await addNode("s1", "Idea", { x: 5, y: 15 });

    expect(node).toEqual({
      id: "n2",
      position: { x: 5, y: 15 },
      data: { content: "Idea", title: null, status: "pending" }
    });
    expect(fake.client.calls[0].ops[0]).toEqual([
      "insert",
      {
        session_id: "s1",
        content: "Idea",
        position_x: 5,
        position_y: 15
      }
    ]);
    expect(fake.client.calls[0].ops.map(([op]) => op)).toEqual([
      "insert",
      "select",
      "single"
    ]);
  });

  test("stores no position when none is given", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [
          {
            data: {
              id: "n3",
              content: "Idea",
              status: "pending",
              position_x: null,
              position_y: null
            },
            error: null
          }
        ]
      }
    });

    await addNode("s1", "Idea");

    expect(fake.client.calls[0].ops[0]).toEqual([
      "insert",
      {
        session_id: "s1",
        content: "Idea",
        position_x: null,
        position_y: null
      }
    ]);
  });

  test("throws the Supabase error when the insert fails", async () => {
    const failure = new Error("insert failed");
    fake.client = fakeClient({
      results: { nodes: [{ data: null, error: failure }] }
    });
    await expect(addNode("s1", "Idea")).rejects.toBe(failure);
  });
});

describe("addEdge", () => {
  test("inserts the edge and returns it in React Flow shape", async () => {
    fake.client = fakeClient({
      results: {
        edges: [
          {
            data: [{ parent_node_id: "r", child_node_id: "a" }],
            error: null
          },
          {
            data: {
              id: "e2",
              parent_node_id: "a",
              child_node_id: "b"
            },
            error: null
          }
        ]
      }
    });

    const edge = await addEdge("s1", "a", "b");

    expect(edge).toEqual({
      id: "e2",
      source: "a",
      target: "b"
    });
    expect(fake.client.calls[1].ops.map(([op]) => op)).toEqual([
      "insert",
      "select",
      "single"
    ]);
    expect(fake.client.calls[1].ops[0]).toEqual([
      "insert",
      {
        session_id: "s1",
        parent_node_id: "a",
        child_node_id: "b"
      }
    ]);
  });

  test("allows a merge where a node gets a second parent", async () => {
    fake.client = fakeClient({
      results: {
        edges: [
          {
            data: [
              { parent_node_id: "r", child_node_id: "a" },
              { parent_node_id: "r", child_node_id: "b" },
              { parent_node_id: "a", child_node_id: "m" }
            ],
            error: null
          },
          {
            data: {
              id: "e4",
              parent_node_id: "b",
              child_node_id: "m"
            },
            error: null
          }
        ]
      }
    });

    const edge = await addEdge("s1", "b", "m");

    expect(edge).toEqual({
      id: "e4",
      source: "b",
      target: "m"
    });
  });

  test("refuses an edge that would create a loop", async () => {
    fake.client = fakeClient({
      results: {
        edges: [
          {
            data: [
              { parent_node_id: "r", child_node_id: "a" },
              { parent_node_id: "a", child_node_id: "b" }
            ],
            error: null
          }
        ]
      }
    });

    await expect(addEdge("s1", "b", "r")).rejects.toThrow(
      "loop"
    );
    expect(fake.client.calls).toHaveLength(1);
  });
});

describe("updateNodeStatus", () => {
  test("updates the status and returns the node", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [
          {
            data: {
              id: "n1",
              content: "Idea",
              status: "accepted",
              position_x: null,
              position_y: null
            },
            error: null
          }
        ]
      }
    });

    const node = await updateNodeStatus("n1", "accepted");

    expect(node.data.status).toBe("accepted");
    expect(fake.client.calls[0].ops.slice(0, 2)).toEqual([
      ["update", { status: "accepted" }],
      ["eq", "id", "n1"]
    ]);
  });

  test("rejects an empty status without calling the database", async () => {
    fake.client = fakeClient();
    await expect(updateNodeStatus("n1", "  ")).rejects.toThrow(
      "Status must be one of pending, accepted, rejected"
    );
    expect(fake.client.calls).toHaveLength(0);
  });

  test.each(["neutral", "ACCEPTED", " accepted", undefined])(
    "rejects the status %j without calling the database",
    async (status) => {
      fake.client = fakeClient();
      await expect(
        updateNodeStatus("n1", status)
      ).rejects.toThrow("Status must be one of");
      expect(fake.client.calls).toHaveLength(0);
    }
  );

  test.each(["pending", "accepted", "rejected"])(
    "accepts the status %s",
    async (status) => {
      fake.client = fakeClient({
        results: {
          nodes: [
            {
              data: {
                id: "n1",
                content: "Idea",
                status,
                position_x: null,
                position_y: null
              },
              error: null
            }
          ]
        }
      });
      const node = await updateNodeStatus("n1", status);
      expect(node.data.status).toBe(status);
    }
  );
});

describe("updateNodeContent", () => {
  // the card shows the title, so an edit clears it and the card
  // shows the new text (#121)
  test("updates the content, clears the title and returns the node", async () => {
    fake.client = fakeClient({
      results: {
        nodes: [
          {
            data: {
              id: "n1",
              content: "Edited idea",
              title: null,
              status: "pending",
              position_x: null,
              position_y: null
            },
            error: null
          }
        ]
      }
    });

    const node = await updateNodeContent("n1", "Edited idea");

    expect(node.data.content).toBe("Edited idea");
    expect(node.data.title).toBeNull();
    expect(fake.client.calls[0].ops.slice(0, 2)).toEqual([
      ["update", { content: "Edited idea", title: null }],
      ["eq", "id", "n1"]
    ]);
  });
});

describe("deleteSubtree", () => {
  function graph(nodeIds, edgePairs) {
    return fakeClient({
      results: {
        nodes: [
          { data: nodeIds.map((id) => ({ id })), error: null },
          { data: null, error: null }
        ],
        edges: [
          {
            data: edgePairs.map(([parent, child]) => ({
              parent_node_id: parent,
              child_node_id: child
            })),
            error: null
          }
        ]
      }
    });
  }

  function deletedIds() {
    const update = fake.client.calls.filter(
      (call) => call.table === "nodes"
    )[1];
    const inOp = update.ops.find(([op]) => op === "in");
    return [...inOp[2]].sort();
  }

  test("deletes the node and everything below it", async () => {
    fake.client = graph(
      ["r", "a", "b", "c"],
      [
        ["r", "a"],
        ["a", "b"],
        ["b", "c"]
      ]
    );

    await deleteSubtree("s1", "a");

    expect(deletedIds()).toEqual(["a", "b", "c"]);
  });

  test("keeps a merged node whose other parent is still alive", async () => {
    fake.client = graph(
      ["r", "a", "b", "m", "c"],
      [
        ["r", "a"],
        ["r", "b"],
        ["a", "m"],
        ["b", "m"],
        ["m", "c"]
      ]
    );

    await deleteSubtree("s1", "a");

    expect(deletedIds()).toEqual(["a"]);
  });

  test("deletes a merged node when both of its parents are deleted", async () => {
    fake.client = graph(
      ["r", "a", "x", "y", "m"],
      [
        ["r", "a"],
        ["a", "x"],
        ["a", "y"],
        ["x", "m"],
        ["y", "m"]
      ]
    );

    await deleteSubtree("s1", "a");

    expect(deletedIds()).toEqual(["a", "m", "x", "y"]);
  });

  test("ignores a parent that was already deleted", async () => {
    fake.client = graph(
      ["r", "a", "m"],
      [
        ["r", "a"],
        ["gone", "m"],
        ["a", "m"]
      ]
    );

    await deleteSubtree("s1", "a");

    expect(deletedIds()).toEqual(["a", "m"]);
  });

  test("throws when the node is not in the session", async () => {
    fake.client = graph(["r"], []);
    await expect(
      deleteSubtree("s1", "missing")
    ).rejects.toThrow("not found");
  });
});

describe("listPreferences", () => {
  test("returns the session's preferences, oldest first", async () => {
    const preferences = [
      {
        id: "p1",
        content: "Keep it cheap",
        created_at: "2026-01-01T00:00:01Z"
      },
      {
        id: "p2",
        content: "No apps",
        created_at: "2026-01-01T00:00:02Z"
      }
    ];
    fake.client = fakeClient({
      results: {
        preferences: [{ data: preferences, error: null }]
      }
    });

    await expect(listPreferences("s1")).resolves.toEqual(
      preferences
    );

    expect(fake.client.calls[0].ops).toEqual([
      ["select", "id, content, created_at"],
      ["eq", "session_id", "s1"],
      ["order", "created_at", { ascending: true }],
      ["order", "id", { ascending: true }]
    ]);
  });

  test("throws the Supabase error when the read fails", async () => {
    const failure = new Error("read failed");
    fake.client = fakeClient({
      results: { preferences: [{ data: null, error: failure }] }
    });

    await expect(listPreferences("s1")).rejects.toBe(failure);
  });
});

describe("addPreference", () => {
  test("trims the content and returns the new preference", async () => {
    const preference = {
      id: "p1",
      content: "Keep it cheap",
      created_at: "2026-01-01T00:00:01Z"
    };
    fake.client = fakeClient({
      results: {
        preferences: [{ data: preference, error: null }]
      }
    });

    await expect(
      addPreference("s1", "  Keep it cheap  ")
    ).resolves.toEqual(preference);

    expect(fake.client.calls[0].ops).toEqual([
      [
        "insert",
        { session_id: "s1", content: "Keep it cheap" }
      ],
      ["select", "id, content, created_at"],
      ["single"]
    ]);
  });

  test.each(["", "   ", undefined])(
    "rejects the content %j without calling the database",
    async (content) => {
      fake.client = fakeClient();

      await expect(
        addPreference("s1", content)
      ).rejects.toThrow(
        "Preference must be a non-empty string"
      );
      expect(fake.client.calls).toHaveLength(0);
    }
  );

  test("throws the Supabase error when the insert fails", async () => {
    const failure = new Error("insert failed");
    fake.client = fakeClient({
      results: { preferences: [{ data: null, error: failure }] }
    });

    await expect(addPreference("s1", "Cheap")).rejects.toBe(
      failure
    );
  });
});

describe("removePreference", () => {
  test("deletes the preference and returns its id", async () => {
    fake.client = fakeClient({
      results: {
        preferences: [{ data: { id: "p1" }, error: null }]
      }
    });

    await expect(removePreference("p1")).resolves.toBe("p1");

    expect(fake.client.calls[0].ops).toEqual([
      ["delete"],
      ["eq", "id", "p1"],
      ["select", "id"],
      ["single"]
    ]);
  });

  // No matching row, such as another user's preference, is an
  // error from single().
  test("throws the Supabase error when no preference matches", async () => {
    const failure = new Error("no rows");
    fake.client = fakeClient({
      results: { preferences: [{ data: null, error: failure }] }
    });

    await expect(removePreference("p9")).rejects.toBe(failure);
  });
});

describe("countChatTurnsSince", () => {
  test("counts the user's chat turns after the given time", async () => {
    fake.client = fakeClient({
      results: { chat_turns: [{ count: 7, error: null }] }
    });

    await expect(
      countChatTurnsSince("2026-11-13T11:00:00.000Z")
    ).resolves.toBe(7);

    expect(fake.client.calls[0].table).toBe("chat_turns");
    expect(fake.client.calls[0].ops).toEqual([
      ["select", "id", { count: "exact", head: true }],
      ["gt", "created_at", "2026-11-13T11:00:00.000Z"]
    ]);
  });

  test("throws the Supabase error", async () => {
    const failure = new Error("select failed");
    fake.client = fakeClient({
      results: { chat_turns: [{ count: null, error: failure }] }
    });

    await expect(
      countChatTurnsSince("2026-11-13T11:00:00.000Z")
    ).rejects.toBe(failure);
  });
});

function idea(id, minute, status = "pending", title = null) {
  return {
    id,
    title,
    content: `idea ${id}`,
    status,
    createdAt: `2026-11-01T10:0${minute}:00+00:00`
  };
}

// what parseSessionFile gives back: a is the root, b and c are its
// children and d merges b and c
function parsedFile() {
  return {
    title: "Trip ideas",
    rootNodeId: "a",
    nodes: [
      idea("d", 3),
      idea("c", 2, "rejected"),
      idea("a", 0),
      idea("b", 1, "accepted", "Coast")
    ],
    edges: [
      { parentId: "a", childId: "b" },
      { parentId: "a", childId: "c" },
      { parentId: "b", childId: "d" },
      { parentId: "c", childId: "d" }
    ],
    preferences: [
      {
        content: "Over $500",
        createdAt: "2026-11-01T09:30:00+00:00"
      },
      {
        content: "Under $500",
        createdAt: "2026-11-01T09:00:00+00:00"
      }
    ]
  };
}

function created(id) {
  return {
    data: {
      nodes: [
        {
          id,
          content: "x",
          title: null,
          status: "pending",
          position_x: null,
          position_y: null
        }
      ],
      edges: []
    },
    error: null
  };
}

function statusRow(id) {
  return {
    data: { id, content: "x", status: "x" },
    error: null
  };
}

describe("importSession", () => {
  function importClient(overrides = {}) {
    return fakeClient({
      results: {
        sessions: [
          {
            data: { id: "s1", root_node_id: null },
            error: null
          },
          {
            data: { id: "s1", root_node_id: "n-a" },
            error: null
          }
        ],
        // the root insert, then one update for each idea that is
        // not pending: b and c
        nodes: [
          { data: { id: "n-a" }, error: null },
          statusRow("n-b"),
          statusRow("n-c")
        ],
        rpc: [created("n-b"), created("n-c"), created("n-d")],
        preferences: [
          { data: { id: "p1" }, error: null },
          { data: { id: "p2" }, error: null }
        ],
        ...overrides
      }
    });
  }

  test("makes a new session for the signed in user", async () => {
    fake.client = importClient();

    const session = await importSession(parsedFile());

    expect(session.id).toBe("s1");
    const [sessionInsert, rootInsert] = fake.client.calls;
    expect(sessionInsert.ops[0]).toEqual([
      "insert",
      { user_id: "user-1", title: "Trip ideas" }
    ]);
    expect(rootInsert.ops[0]).toEqual([
      "insert",
      { session_id: "s1", content: "idea a" }
    ]);
  });

  test("writes each idea after its parents, with the new ids", async () => {
    fake.client = importClient();

    await importSession(parsedFile());

    const rpcCalls = fake.client.calls.filter(
      (call) => call.rpc
    );
    expect(rpcCalls.map((call) => call.args)).toEqual([
      {
        p_session_id: "s1",
        p_parent_node_ids: ["n-a"],
        p_contents: ["idea b"],
        p_titles: ["Coast"]
      },
      {
        p_session_id: "s1",
        p_parent_node_ids: ["n-a"],
        p_contents: ["idea c"],
        p_titles: [null]
      },
      {
        p_session_id: "s1",
        p_parent_node_ids: ["n-b", "n-c"],
        p_contents: ["idea d"],
        p_titles: [null]
      }
    ]);
  });

  test("restores accepted and rejected, and nothing else", async () => {
    fake.client = importClient();

    await importSession(parsedFile());

    const updates = fake.client.calls
      .filter((call) => call.table === "nodes")
      .map((call) => call.ops.slice(0, 2))
      .filter(([[op]]) => op === "update");
    expect(updates).toEqual([
      [
        ["update", { status: "accepted" }],
        ["eq", "id", "n-b"]
      ],
      [
        ["update", { status: "rejected" }],
        ["eq", "id", "n-c"]
      ]
    ]);
  });

  test("adds the preferences oldest first", async () => {
    fake.client = importClient();

    await importSession(parsedFile());

    const inserts = fake.client.calls
      .filter((call) => call.table === "preferences")
      .map((call) => call.ops[0]);
    expect(inserts).toEqual([
      ["insert", { session_id: "s1", content: "Under $500" }],
      ["insert", { session_id: "s1", content: "Over $500" }]
    ]);
  });

  test("handles a file with only a root", async () => {
    fake.client = importClient();

    await importSession({
      title: null,
      rootNodeId: "a",
      nodes: [idea("a", 0)],
      edges: [],
      preferences: []
    });

    expect(fake.client.calls.some((call) => call.rpc)).toBe(
      false
    );
  });

  test("deletes the new session when a write fails", async () => {
    const failure = new Error("write failed");
    fake.client = importClient({
      rpc: [created("n-b"), { data: null, error: failure }],
      sessions: [
        { data: { id: "s1", root_node_id: null }, error: null },
        {
          data: { id: "s1", root_node_id: "n-a" },
          error: null
        },
        { data: { id: "s1" }, error: null }
      ]
    });

    await expect(importSession(parsedFile())).rejects.toBe(
      failure
    );

    const last = fake.client.calls.at(-1);
    expect(last.table).toBe("sessions");
    expect(last.ops[0]).toEqual([
      "update",
      { deleted_at: expect.any(String) }
    ]);
  });

  test("still throws the original error when cleanup fails", async () => {
    const failure = new Error("write failed");
    fake.client = importClient({
      rpc: [{ data: null, error: failure }],
      sessions: [
        { data: { id: "s1", root_node_id: null }, error: null },
        {
          data: { id: "s1", root_node_id: "n-a" },
          error: null
        },
        { data: null, error: new Error("cleanup failed") }
      ]
    });

    await expect(importSession(parsedFile())).rejects.toBe(
      failure
    );
  });

  test("makes nothing when nobody is signed in", async () => {
    fake.client = fakeClient({ user: null });

    await expect(importSession(parsedFile())).rejects.toThrow(
      "Not signed in"
    );
    expect(fake.client.calls).toHaveLength(0);
  });
});

describe("addChatTurn", () => {
  test("inserts a turn with only the session id", async () => {
    fake.client = fakeClient({
      results: { chat_turns: [{ data: null, error: null }] }
    });

    await addChatTurn("s1");

    expect(fake.client.calls[0].ops).toEqual([
      ["insert", { session_id: "s1" }]
    ]);
  });

  test("throws the Supabase error", async () => {
    const failure = new Error("insert failed");
    fake.client = fakeClient({
      results: { chat_turns: [{ data: null, error: failure }] }
    });

    await expect(addChatTurn("s1")).rejects.toBe(failure);
  });
});
