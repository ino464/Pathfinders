import { beforeEach, describe, expect, test, vi } from "vitest";
import { serializeSession } from "../lib/session-export";
import { parseSessionFile } from "../lib/session-import";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({ client: null }));

vi.mock("../lib/supabase-server", () => ({
  createClient: async () => fake.client
}));

const { importSession } = await import("../lib/graph-data");

// a small database that really stores rows, so a test can export a
// session, import the file and export the result again
// it only does what graph-data asks of it
function memoryClient(userId) {
  const db = {
    sessions: [],
    nodes: [],
    edges: [],
    preferences: []
  };
  let counter = 0;

  function newRow(table, values) {
    counter += 1;
    const createdAt = new Date(
      Date.UTC(2026, 10, 20, 12, 0, counter)
    ).toISOString();
    const defaults = {
      sessions: {
        title: null,
        root_node_id: null,
        deleted_at: null
      },
      nodes: {
        title: null,
        status: "pending",
        position_x: null,
        position_y: null,
        deleted_at: null
      },
      edges: {},
      preferences: {}
    }[table];
    const row = {
      id: `${table}-${counter}`,
      created_at: createdAt,
      ...defaults,
      ...values
    };
    db[table].push(row);
    return row;
  }

  function from(table) {
    const query = { filters: [] };
    const builder = {
      insert(values) {
        query.insert = values;
        return builder;
      },
      update(values) {
        query.update = values;
        return builder;
      },
      eq(column, value) {
        query.filters.push((row) => row[column] === value);
        return builder;
      },
      is(column, value) {
        query.filters.push((row) => row[column] === value);
        return builder;
      },
      select() {
        return builder;
      },
      single() {
        return builder;
      },
      then(resolve) {
        let data;
        if (query.insert) {
          data = newRow(table, query.insert);
        } else {
          const rows = db[table].filter((row) =>
            query.filters.every((matches) => matches(row))
          );
          rows.forEach((row) =>
            Object.assign(row, query.update)
          );
          [data] = rows;
        }
        return Promise.resolve({ data, error: null }).then(
          resolve
        );
      }
    };
    return builder;
  }

  // the add_children_to_parents function
  async function rpc(name, args) {
    if (name !== "add_children_to_parents") {
      throw new Error(`unexpected function ${name}`);
    }
    const nodes = args.p_contents.map((content, index) =>
      newRow("nodes", {
        session_id: args.p_session_id,
        content,
        title: args.p_titles[index]
      })
    );
    const edges = [];
    for (const parentId of new Set(args.p_parent_node_ids)) {
      for (const node of nodes) {
        edges.push(
          newRow("edges", {
            session_id: args.p_session_id,
            parent_node_id: parentId,
            child_node_id: node.id
          })
        );
      }
    }
    return { data: { nodes, edges }, error: null };
  }

  return {
    db,
    from,
    rpc,
    auth: {
      getUser: async () => ({
        data: { user: { id: userId } },
        error: null
      })
    }
  };
}

function node(id, minute, extra = {}) {
  return {
    id,
    title: null,
    content: `idea ${id}`,
    status: "pending",
    created_at: `2026-11-01T10:0${minute}:00+00:00`,
    deleted_at: null,
    ...extra
  };
}

function edge(parent, child) {
  return { parent_node_id: parent, child_node_id: child };
}

// a is the root with children b and c, d merges b and c, e is a
// pruned branch with f below it, and g has the pruned e and a live
// parent b, so it stays with only the edge from b
function sourceSession() {
  return {
    session: { title: "Trip ideas", root_node_id: "a" },
    nodes: [
      node("a", 0),
      node("b", 1, { status: "accepted", title: "Coast" }),
      node("c", 2, { status: "rejected" }),
      node("d", 3),
      node("e", 4, { deleted_at: "2026-11-02T10:00:00+00:00" }),
      node("f", 5, { deleted_at: "2026-11-02T10:00:00+00:00" }),
      node("g", 6, { title: "Cove" })
    ],
    edges: [
      edge("a", "b"),
      edge("a", "c"),
      edge("b", "d"),
      edge("c", "d"),
      edge("a", "e"),
      edge("e", "f"),
      edge("e", "g"),
      edge("b", "g")
    ],
    preferences: [
      {
        id: "p1",
        content: "Under $500",
        created_at: "2026-11-01T09:00:00+00:00"
      },
      {
        id: "p2",
        content: "Near water",
        created_at: "2026-11-01T09:30:00+00:00"
      }
    ]
  };
}

function exportText(change = () => {}) {
  const file = serializeSession(
    sourceSession(),
    "2026-11-11T12:00:00.000Z"
  );
  change(file);
  return JSON.stringify(file);
}

function importFile(text) {
  return importSession(parseSessionFile(text));
}

// the file with the ids swapped for the idea text, so two files
// can be compared when every id is different
function shapeOf(file) {
  const nameOf = new Map(
    file.nodes.map((n) => [n.id, n.content])
  );
  return {
    title: file.session.title,
    root: nameOf.get(file.session.rootNodeId),
    nodes: file.nodes
      .map(({ title, content, status }) => ({
        title,
        content,
        status
      }))
      .sort((a, b) => a.content.localeCompare(b.content)),
    edges: file.edges
      .map((e) => [
        nameOf.get(e.parentId),
        nameOf.get(e.childId)
      ])
      .sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b))
      ),
    preferences: file.preferences.map((p) => p.content)
  };
}

// exports the session a client now holds
function exportImported(client, sessionId) {
  const session = client.db.sessions.find(
    (row) => row.id === sessionId
  );
  return serializeSession(
    {
      session,
      nodes: client.db.nodes.filter(
        (row) => row.session_id === sessionId
      ),
      edges: client.db.edges.filter(
        (row) => row.session_id === sessionId
      ),
      preferences: client.db.preferences.filter(
        (row) => row.session_id === sessionId
      )
    },
    "2026-11-20T12:00:00.000Z"
  );
}

beforeEach(() => {
  fake.client = memoryClient("importer");
});

describe("exporting a session and importing it", () => {
  test("gives back the graph the export wrote", async () => {
    const original = JSON.parse(exportText());

    const session = await importFile(exportText());
    const again = exportImported(fake.client, session.id);

    expect(shapeOf(again)).toEqual(shapeOf(original));
  });

  test("keeps the merged idea and drops the pruned branch", async () => {
    const session = await importFile(exportText());
    const again = exportImported(fake.client, session.id);

    const contents = again.nodes.map((n) => n.content);
    expect(contents).not.toContain("idea e");
    expect(contents).not.toContain("idea f");

    const nameOf = new Map(
      again.nodes.map((n) => [n.id, n.content])
    );
    const parentsOf = (name) =>
      again.edges
        .filter((e) => nameOf.get(e.childId) === name)
        .map((e) => nameOf.get(e.parentId))
        .sort();
    expect(parentsOf("idea d")).toEqual(["idea b", "idea c"]);
    expect(parentsOf("idea g")).toEqual(["idea b"]);
  });

  test("imports a file written before titles", async () => {
    const text = exportText((file) => {
      for (const n of file.nodes) delete n.title;
    });

    const session = await importFile(text);
    const again = exportImported(fake.client, session.id);

    expect(again.nodes).toHaveLength(5);
    expect(again.nodes.every((n) => n.title === null)).toBe(
      true
    );
  });

  test("makes the importer the owner", async () => {
    const session = await importFile(exportText());

    const row = fake.client.db.sessions.find(
      (s) => s.id === session.id
    );
    expect(row.user_id).toBe("importer");
  });

  test("leaves an existing session alone", async () => {
    const first = await importFile(exportText());
    const before = JSON.stringify(
      fake.client.db.nodes.filter(
        (n) => n.session_id === first.id
      )
    );

    const second = await importFile(exportText());

    expect(second.id).not.toBe(first.id);
    expect(fake.client.db.sessions).toHaveLength(2);
    expect(
      JSON.stringify(
        fake.client.db.nodes.filter(
          (n) => n.session_id === first.id
        )
      )
    ).toBe(before);
  });
});
