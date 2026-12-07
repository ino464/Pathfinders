import { describe, expect, test } from "vitest";
import {
  NODE_GAP,
  NODE_WIDTH,
  TOGGLE_HEIGHT,
  estimateHeight,
  layoutGraph,
  nodeHeight,
  nodeLabel,
  roundedPath,
  routePoints
} from "../lib/graph-layout.js";

// Builds a graph in the shape getSessionGraph returns, with every
// stored position at the origin.
function sessionGraph(contents, edgePairs) {
  return {
    nodes: Object.entries(contents).map(([id, content]) => ({
      id,
      position: { x: 0, y: 0 },
      data: { content, status: "pending" }
    })),
    edges: edgePairs.map(([source, target]) => ({
      id: `${source}-${target}`,
      source,
      target
    }))
  };
}

function box(node) {
  return {
    left: node.position.x,
    right: node.position.x + NODE_WIDTH,
    top: node.position.y,
    bottom: node.position.y + nodeHeight(node.data)
  };
}

function overlaps(a, b) {
  return (
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom
  );
}

function byId(result) {
  return Object.fromEntries(
    result.nodes.map((node) => [node.id, node])
  );
}

const long =
  "Create a visual progress board that tracks completed " +
  "topics and upcoming tasks, updating it daily.";

describe("layoutGraph", () => {
  // A twenty-one idea graph (a root, four children, sixteen
  // grandchildren with short titles) fits a 1450x900 canvas at the
  // fit's lowest zoom, 0.7, so its text stays readable (#110).
  test("a twenty-one idea graph fits a desktop canvas at a readable zoom", () => {
    const contents = { root: "Dinner" };
    const pairs = [];
    for (let i = 0; i < 4; i++) {
      contents[`c${i}`] = `Branch idea number ${i}`;
      pairs.push(["root", `c${i}`]);
      for (let j = 0; j < 4; j++) {
        contents[`c${i}${j}`] = `Leaf idea ${i}-${j}`;
        pairs.push([`c${i}`, `c${i}${j}`]);
      }
    }
    const boxes = layoutGraph(
      sessionGraph(contents, pairs)
    ).nodes.map(box);
    const width =
      Math.max(...boxes.map((b) => b.right)) -
      Math.min(...boxes.map((b) => b.left));
    const height =
      Math.max(...boxes.map((b) => b.bottom)) -
      Math.min(...boxes.map((b) => b.top));
    const zoom = Math.min(
      1450 / (width * 1.1),
      900 / (height * 1.1)
    );

    expect(boxes).toHaveLength(21);
    expect(zoom).toBeGreaterThanOrEqual(0.7);
  });

  test("returns an empty graph unchanged", () => {
    expect(layoutGraph({ nodes: [], edges: [] })).toEqual({
      nodes: [],
      edges: []
    });
  });

  test("places no two nodes on top of each other", () => {
    const graph = sessionGraph(
      {
        R: "Root",
        A: long,
        B: "Short",
        C: long,
        A1: long,
        A2: "Short",
        A3: long,
        C1: "Short"
      },
      [
        ["R", "A"],
        ["R", "B"],
        ["R", "C"],
        ["A", "A1"],
        ["A", "A2"],
        ["A", "A3"],
        ["C", "C1"]
      ]
    );

    const nodes = layoutGraph(graph).nodes;

    for (const a of nodes) {
      for (const b of nodes) {
        if (a.id === b.id) continue;
        expect(
          overlaps(box(a), box(b)),
          `${a.id}/${b.id}`
        ).toBe(false);
      }
    }
  });

  test("places each child to the right of its parent", () => {
    const graph = sessionGraph(
      { R: "Root", A: "A", B: "B", A1: "A1" },
      [
        ["R", "A"],
        ["R", "B"],
        ["A", "A1"]
      ]
    );

    const nodes = byId(layoutGraph(graph));

    for (const { source, target } of graph.edges) {
      expect(nodes[target].position.x).toBeGreaterThan(
        nodes[source].position.x + NODE_WIDTH
      );
    }
  });

  test("places a merged node to the right of both parents", () => {
    const graph = sessionGraph(
      { R: "Root", A: "A", B: "B", M: "Merged" },
      [
        ["R", "A"],
        ["R", "B"],
        ["A", "M"],
        ["B", "M"]
      ]
    );

    const nodes = byId(layoutGraph(graph));

    expect(nodes.M.position.x).toBeGreaterThan(
      nodes.A.position.x + NODE_WIDTH
    );
    expect(nodes.M.position.x).toBeGreaterThan(
      nodes.B.position.x + NODE_WIDTH
    );
  });

  test("keeps ids, data and edges, and replaces positions", () => {
    const graph = sessionGraph({ R: "Root", A: "A" }, [
      ["R", "A"]
    ]);

    const result = layoutGraph(graph);

    expect(
      result.edges.map(({ id, source, target }) => ({
        id,
        source,
        target
      }))
    ).toEqual(graph.edges);
    expect(result.nodes.map((n) => n.id)).toEqual(["R", "A"]);
    expect(result.nodes[1].data).toEqual(graph.nodes[1].data);
    expect(result.nodes[1].position).not.toEqual({
      x: 0,
      y: 0
    });
  });
});

describe("nodeLabel", () => {
  test("is the title when the node has one", () => {
    expect(
      nodeLabel({ title: "Short title", content: long })
    ).toBe("Short title");
  });

  test("is the content when the node has no title", () => {
    expect(nodeLabel({ title: null, content: "Root" })).toBe(
      "Root"
    );
    expect(nodeLabel({ content: "Root" })).toBe("Root");
  });

  test("is empty when the node has neither", () => {
    expect(nodeLabel({})).toBe("");
    expect(nodeLabel(undefined)).toBe("");
  });
});

describe("layoutGraph with titles (#90)", () => {
  // Two siblings with long content and a short title. The layout
  // reserves room for the title, which is all the node shows, so
  // their tops are one short node height plus the node gap apart.
  test("sizes a node from its title, not its content", () => {
    const graph = {
      nodes: ["R", "A", "B"].map((id) => ({
        id,
        position: { x: 0, y: 0 },
        data: {
          content: long,
          title: id === "R" ? null : "Short title",
          status: "pending"
        }
      })),
      edges: [
        { id: "R-A", source: "R", target: "A" },
        { id: "R-B", source: "R", target: "B" }
      ]
    };

    const nodes = byId(layoutGraph(graph));
    const gap = Math.abs(
      nodes.A.position.y - nodes.B.position.y
    );

    // a card with a title also has its arrow row
    expect(gap).toBeCloseTo(
      estimateHeight("Short title") + TOGGLE_HEIGHT + NODE_GAP
    );
  });

  test("sizes a node without a title from its content", () => {
    const graph = sessionGraph(
      { R: "Root", A: long, B: long },
      [
        ["R", "A"],
        ["R", "B"]
      ]
    );

    const nodes = byId(layoutGraph(graph));
    const gap = Math.abs(
      nodes.A.position.y - nodes.B.position.y
    );

    expect(gap).toBeCloseTo(estimateHeight(long) + NODE_GAP);
  });
});

describe("estimateHeight", () => {
  test("gives longer text a taller node", () => {
    expect(estimateHeight(long)).toBeGreaterThan(
      estimateHeight("Short")
    );
  });

  test("gives empty or missing text one line", () => {
    expect(estimateHeight("")).toBe(estimateHeight("a"));
    expect(estimateHeight(undefined)).toBe(estimateHeight("a"));
  });
});

// The corners an edge is drawn through, with its ends on the card
// handles: the middle of the parent's right side and of the
// child's left side.
function edgePoints(nodes, edge) {
  const source = box(nodes[edge.source]);
  const target = box(nodes[edge.target]);
  return routePoints(
    edge.data.route,
    source.right,
    (source.top + source.bottom) / 2,
    target.left,
    (target.top + target.bottom) / 2
  );
}

// whether a level or upright run passes through a card's inside
function crosses(a, b, card) {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return (
    left < card.right &&
    right > card.left &&
    top < card.bottom &&
    bottom > card.top
  );
}

function crossedCards(nodes, edge) {
  const points = edgePoints(nodes, edge);
  const hits = [];
  for (const node of Object.values(nodes)) {
    if (node.id === edge.source || node.id === edge.target) {
      continue;
    }
    for (let i = 1; i < points.length; i++) {
      if (crosses(points[i - 1], points[i], box(node))) {
        hits.push(node.id);
        break;
      }
    }
  }
  return hits;
}

// A brainstorm from two ideas on different levels puts the new
// idea one level below the deeper parent, so the edge from the
// other parent skips a level (#105, #94, #110).
describe("edge routes", () => {
  const MERGE = sessionGraph(
    {
      R: "Dinner",
      A: "Tacos",
      B: "Sushi",
      C: "Pizza",
      A1: long,
      A2: "Fish tacos",
      B1: "Sushi rolls",
      B2: long,
      C1: "Deep dish",
      C2: "Thin crust",
      M: "Sushi taco fusion"
    },
    [
      ["R", "A"],
      ["R", "B"],
      ["R", "C"],
      ["A", "A1"],
      ["A", "A2"],
      ["B", "B1"],
      ["B", "B2"],
      ["C", "C1"],
      ["C", "C2"],
      ["R", "M"],
      ["A1", "M"]
    ]
  );

  test("an edge that skips a level passes through no card", () => {
    const result = layoutGraph(MERGE);
    const nodes = byId(result);

    // M sits one level below A1, so R -> M skips the levels of A
    // and A1, and crosses both columns between their cards
    expect(nodes.M.position.x).toBeGreaterThan(
      nodes.A1.position.x + NODE_WIDTH
    );
    expect(
      result.edges.find((edge) => edge.id === "R-M").data.route
        .ys
    ).toHaveLength(2);
    for (const edge of result.edges) {
      expect(edge.data.route, edge.id).toBeTruthy();
      expect(crossedCards(nodes, edge), edge.id).toEqual([]);
    }
  });

  test("two parents reach a shared child on separate lines", () => {
    const result = layoutGraph(MERGE);
    const intoM = result.edges.filter(
      (edge) => edge.target === "M"
    );
    const lastLanes = intoM.map((edge) =>
      edge.data.route.xs.at(-1)
    );

    expect(intoM).toHaveLength(2);
    expect(new Set(lastLanes).size).toBe(2);
  });

  test("a merge of four ideas on three levels passes through no card", () => {
    const result = layoutGraph(
      sessionGraph(
        {
          R: "Root",
          A: long,
          B: "Short",
          A1: "Short",
          A2: long,
          B1: long,
          B2: "Short",
          A11: "Short",
          A12: long,
          M: "Merged"
        },
        [
          ["R", "A"],
          ["R", "B"],
          ["A", "A1"],
          ["A", "A2"],
          ["B", "B1"],
          ["B", "B2"],
          ["A1", "A11"],
          ["A1", "A12"],
          ["B", "M"],
          ["A2", "M"],
          ["B1", "M"],
          ["A11", "M"]
        ]
      )
    );
    const nodes = byId(result);
    const intoM = result.edges.filter(
      (edge) => edge.target === "M"
    );

    for (const edge of result.edges) {
      expect(crossedCards(nodes, edge), edge.id).toEqual([]);
    }
    expect(
      new Set(intoM.map((edge) => edge.data.route.xs.at(-1)))
        .size
    ).toBe(4);
  });

  test("an edge laid out again keeps only its new route", () => {
    const first = layoutGraph(MERGE);
    const second = layoutGraph({
      nodes: first.nodes,
      edges: first.edges
    });

    expect(second.edges.map((edge) => edge.data.route)).toEqual(
      first.edges.map((edge) => edge.data.route)
    );
  });
});

describe("roundedPath", () => {
  test("draws straight runs and rounds each corner", () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
        { x: 40, y: 20 }
      ])
    ).toBe(
      "M 0 0 L 14 0 Q 20 0 20 6 L 20 14 Q 20 20 26 20 L 40 20"
    );
  });

  test("skips repeated points and points on a straight run", () => {
    expect(
      roundedPath([
        { x: 0, y: 5 },
        { x: 10, y: 5 },
        { x: 10, y: 5 },
        { x: 30, y: 5 }
      ])
    ).toBe("M 0 5 L 30 5");
  });
});

// an open card shows its description under the title, so the
// layout reserves room for both
describe("nodeHeight", () => {
  const titled = { title: "Short title", content: long };

  test("is the label and the arrow row for a closed card", () => {
    expect(nodeHeight(titled)).toBe(
      estimateHeight("Short title") + TOGGLE_HEIGHT
    );
  });

  test("adds the description for an open card", () => {
    expect(
      nodeHeight({ ...titled, expanded: true })
    ).toBeGreaterThan(
      estimateHeight("Short title") + estimateHeight(long) / 2
    );
  });

  test("adds nothing for a card without a title", () => {
    const plain = {
      title: null,
      content: long,
      expanded: true
    };
    expect(nodeHeight(plain)).toBe(estimateHeight(long));
  });
});
