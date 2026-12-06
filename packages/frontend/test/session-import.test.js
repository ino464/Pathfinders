import { describe, expect, test } from "vitest";
import { serializeSession } from "../lib/session-export";
import {
  ImportError,
  parseSessionFile
} from "../lib/session-import";

const EXPORTED_AT = "2026-11-11T12:00:00.000Z";

function node(id, minute, status = "pending", title = null) {
  return {
    id,
    title,
    content: `idea ${id}`,
    status,
    created_at: `2026-11-01T10:${String(minute).padStart(2, "0")}:00+00:00`,
    deleted_at: null
  };
}

function edge(parent, child) {
  return { parent_node_id: parent, child_node_id: child };
}

// root a -> b, c and d merges b and c
function exportedFile() {
  return serializeSession(
    {
      session: { title: "Trip ideas", root_node_id: "a" },
      nodes: [
        node("a", 0),
        node("b", 1, "accepted", "Coast"),
        node("c", 2, "rejected"),
        node("d", 3)
      ],
      edges: [
        edge("a", "b"),
        edge("a", "c"),
        edge("b", "d"),
        edge("c", "d")
      ],
      preferences: [
        {
          id: "p1",
          content: "Under $500",
          created_at: "2026-11-01T09:00:00+00:00"
        }
      ]
    },
    EXPORTED_AT
  );
}

// parses a copy of the exported file after changing it
function parseChanged(change) {
  const file = exportedFile();
  change(file);
  return parseSessionFile(JSON.stringify(file));
}

function expectRefused(change, message) {
  expect(() => parseChanged(change)).toThrow(ImportError);
  expect(() => parseChanged(change)).toThrow(message);
}

describe("parseSessionFile", () => {
  test("reads what serializeSession wrote", () => {
    const parsed = parseSessionFile(
      JSON.stringify(exportedFile())
    );

    expect(parsed.title).toBe("Trip ideas");
    expect(parsed.rootNodeId).toBe("a");
    expect(parsed.nodes.map((n) => n.id)).toEqual([
      "a",
      "b",
      "c",
      "d"
    ]);
    expect(parsed.nodes[1]).toEqual({
      id: "b",
      title: "Coast",
      content: "idea b",
      status: "accepted",
      createdAt: "2026-11-01T10:01:00+00:00"
    });
    expect(parsed.edges).toHaveLength(4);
    expect(parsed.edges).toContainEqual({
      parentId: "b",
      childId: "d"
    });
    expect(parsed.edges).toContainEqual({
      parentId: "c",
      childId: "d"
    });
    expect(parsed.preferences).toEqual([
      {
        content: "Under $500",
        createdAt: "2026-11-01T09:00:00+00:00"
      }
    ]);
  });

  test("reads a file written before titles, with no title keys", () => {
    const parsed = parseChanged((file) => {
      for (const n of file.nodes) delete n.title;
    });

    expect(parsed.nodes.every((n) => n.title === null)).toBe(
      true
    );
  });

  test("reads a session with no title", () => {
    const parsed = parseChanged((file) => {
      file.session.title = null;
    });

    expect(parsed.title).toBeNull();
  });

  test("treats blank titles as no title", () => {
    const parsed = parseChanged((file) => {
      file.session.title = "  ";
      file.nodes[1].title = "";
    });

    expect(parsed.title).toBeNull();
    expect(parsed.nodes[1].title).toBeNull();
  });

  test("trims idea and preference text", () => {
    const parsed = parseChanged((file) => {
      file.nodes[1].content = "  Go to the coast ";
      file.preferences[0].content = " Under $500  ";
    });

    expect(parsed.nodes[1].content).toBe("Go to the coast");
    expect(parsed.preferences[0].content).toBe("Under $500");
  });

  test("reads a creation time that ends in Z", () => {
    const parsed = parseChanged((file) => {
      file.nodes[0].createdAt = "2026-11-01T10:00:00.000Z";
    });

    expect(parsed.nodes[0].createdAt).toBe(
      "2026-11-01T10:00:00.000Z"
    );
  });

  test("refuses text that is not JSON", () => {
    expect(() => parseSessionFile("not json")).toThrow(
      "not valid JSON"
    );
  });

  test("refuses JSON that is not an object", () => {
    expect(() => parseSessionFile("[]")).toThrow(
      "not a Pathfinders session file"
    );
    expect(() => parseSessionFile("null")).toThrow(ImportError);
  });

  test("refuses another format", () => {
    expectRefused((file) => {
      file.format = "something-else";
    }, "not a Pathfinders session file");
  });

  test("refuses a version newer than the app reads", () => {
    expectRefused((file) => {
      file.version = 2;
    }, "version 2");
  });

  test.each([undefined, 0, 1.5, "1", null])(
    "refuses the version %s",
    (version) => {
      expectRefused((file) => {
        file.version = version;
      }, "no valid version");
    }
  );

  test("refuses an idea with empty text", () => {
    expectRefused((file) => {
      file.nodes[1].content = "   ";
    }, "Idea 2 has no text");
  });

  test("refuses an unknown status", () => {
    expectRefused((file) => {
      file.nodes[1].status = "done";
    }, "unknown status");
  });

  test("refuses a title that is not text", () => {
    expectRefused((file) => {
      file.nodes[1].title = 5;
    }, "title that is not text");
  });

  test("refuses a repeated idea id", () => {
    expectRefused((file) => {
      file.nodes[1].id = "a";
    }, "repeats the id");
  });

  test("refuses an invalid creation time", () => {
    expectRefused((file) => {
      file.nodes[0].createdAt = "yesterday";
    }, "no valid creation time");
  });

  test.each([
    "Nov 1",
    "2026",
    "2026-11-01",
    "2026-11-01T10:00:00"
  ])("refuses the creation time %s", (createdAt) => {
    expectRefused((file) => {
      file.nodes[0].createdAt = createdAt;
    }, "no valid creation time");
  });

  test("refuses an idea that is not connected to the root", () => {
    expectRefused((file) => {
      file.nodes.push({
        id: "e",
        title: null,
        content: "A stray idea",
        status: "pending",
        createdAt: "2026-11-01T10:09:00+00:00"
      });
    }, "Idea 5 is not connected to the root");
  });

  test("refuses a link to an idea that is not in the file", () => {
    expectRefused((file) => {
      file.edges[0].childId = "missing";
    }, "not in the file");
  });

  test("refuses a link from an idea to itself", () => {
    expectRefused((file) => {
      file.edges.push({ parentId: "b", childId: "b" });
    }, "to itself");
  });

  test("refuses a repeated link", () => {
    expectRefused((file) => {
      file.edges.push({ ...file.edges[0] });
    }, "repeats an earlier link");
  });

  test("refuses links that form a loop", () => {
    expectRefused((file) => {
      file.edges.push({ parentId: "d", childId: "b" });
    }, "form a loop");
  });

  test("refuses a file with no root", () => {
    expectRefused((file) => {
      file.session.rootNodeId = null;
    }, "no root idea");
  });

  test("refuses a root that is not in the file", () => {
    expectRefused((file) => {
      file.session.rootNodeId = "missing";
    }, "no root idea");
  });

  test("refuses a root that has a parent", () => {
    expectRefused((file) => {
      file.edges.push({ parentId: "d", childId: "a" });
    }, "root idea has a parent");
  });

  test("refuses a preference with empty text", () => {
    expectRefused((file) => {
      file.preferences[0].content = "";
    }, "Preference 1 has no text");
  });

  test("refuses a file with a missing list", () => {
    expectRefused((file) => {
      delete file.nodes;
    }, "no list of ideas");
    expectRefused((file) => {
      delete file.edges;
    }, "no list of links");
    expectRefused((file) => {
      delete file.preferences;
    }, "no list of preferences");
  });
});
