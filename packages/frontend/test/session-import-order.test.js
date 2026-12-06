import { describe, expect, test } from "vitest";
import { orderIdeas } from "../lib/session-import-order";

function idea(id, minute) {
  return {
    id,
    title: null,
    content: `idea ${id}`,
    status: "pending",
    createdAt: `2026-11-01T10:${String(minute).padStart(2, "0")}:00+00:00`
  };
}

function link(parentId, childId) {
  return { parentId, childId };
}

function ids(ordered) {
  return ordered.map((item) => item.node.id);
}

describe("orderIdeas", () => {
  test("leaves the root out", () => {
    const ordered = orderIdeas({
      nodes: [idea("a", 0), idea("b", 1)],
      edges: [link("a", "b")],
      rootNodeId: "a"
    });

    expect(ids(ordered)).toEqual(["b"]);
    expect(ordered[0].parentIds).toEqual(["a"]);
  });

  test("gives a root with no children nothing to write", () => {
    expect(
      orderIdeas({
        nodes: [idea("a", 0)],
        edges: [],
        rootNodeId: "a"
      })
    ).toEqual([]);
  });

  test("puts a parent before its child, whatever the file order", () => {
    const ordered = orderIdeas({
      nodes: [idea("c", 2), idea("a", 0), idea("b", 1)],
      edges: [link("b", "c"), link("a", "b")],
      rootNodeId: "a"
    });

    expect(ids(ordered)).toEqual(["b", "c"]);
  });

  test("writes a merged idea after all of its parents", () => {
    // d is the oldest-looking leftover but needs b and c first
    const ordered = orderIdeas({
      nodes: [
        idea("d", 1),
        idea("c", 4),
        idea("b", 2),
        idea("x", 3),
        idea("a", 0)
      ],
      edges: [
        link("a", "b"),
        link("a", "x"),
        link("x", "c"),
        link("b", "d"),
        link("c", "d")
      ],
      rootNodeId: "a"
    });

    expect(ids(ordered)).toEqual(["b", "x", "c", "d"]);
    expect(ordered[3].parentIds.sort()).toEqual(["b", "c"]);
  });

  test("goes oldest first when several are ready, even across offsets", () => {
    const early = {
      ...idea("z", 0),
      createdAt: "2026-11-01T10:05:00+00:00"
    };
    // 09:30 at -01:00 is 10:30 utc, so it's later than 10:05
    const late = {
      ...idea("b", 0),
      createdAt: "2026-11-01T09:30:00-01:00"
    };
    const ordered = orderIdeas({
      nodes: [idea("a", 0), late, early],
      edges: [link("a", "b"), link("a", "z")],
      rootNodeId: "a"
    });

    expect(ids(ordered)).toEqual(["z", "b"]);
  });

  test("writes every idea once with its parents already written", () => {
    const nodes = [
      idea("a", 0),
      idea("b", 1),
      idea("c", 2),
      idea("d", 3),
      idea("e", 4),
      idea("f", 5)
    ];
    const edges = [
      link("a", "b"),
      link("a", "c"),
      link("b", "d"),
      link("c", "d"),
      link("d", "e"),
      link("c", "f"),
      link("e", "f")
    ];
    const ordered = orderIdeas({
      nodes,
      edges,
      rootNodeId: "a"
    });

    const written = new Set(["a"]);
    for (const { node, parentIds } of ordered) {
      for (const parentId of parentIds) {
        expect(written.has(parentId)).toBe(true);
      }
      expect(written.has(node.id)).toBe(false);
      written.add(node.id);
    }
    expect(written.size).toBe(nodes.length);
  });
});
