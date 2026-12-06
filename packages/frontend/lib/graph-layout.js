import { graphlib, layout } from "@dagrejs/dagre";

// Matches .session-node in app/globals.css: 200px wide, 0.75rem
// padding, 1px top and bottom border, 0.9375rem (15px) text with
// a 1.3 line height. The wider, larger card keeps titles readable
// at the zoom a twenty-idea graph needs (#110).
export const NODE_WIDTH = 200;
const PADDING_AND_BORDER = 2 * 12 + 2 * 1;
const LINE_HEIGHT = 15 * 1.3;
// Fewer characters than fit, because words wrap early.
const CHARS_PER_LINE = 20;

// The text a node shows on the canvas: its title, or its content
// when it has none (#90). The node and the layout both use this,
// so the space reserved matches what is drawn.
export function nodeLabel(data) {
  return data?.title ?? data?.content ?? "";
}

// The browser measures a node only after it renders, so the
// layout estimates the height from the length of the text.
export function estimateHeight(content) {
  const lines = Math.max(
    1,
    Math.ceil((content ?? "").length / CHARS_PER_LINE)
  );
  return Math.ceil(PADDING_AND_BORDER + lines * LINE_HEIGHT);
}

// Takes { nodes, edges } in the shape getSessionGraph returns and
// gives each node a position, left to right from the root.
// Stored positions are ignored: the layout is computed on every
// load (#70).
// Space between cards in one column, and between columns. Tight
// enough that a twenty-idea graph fits at a readable zoom, with
// room between columns for the edges to turn (#110).
export const NODE_GAP = 20;
export const RANK_GAP = 80;

export function layoutGraph({ nodes, edges }) {
  const graph = new graphlib.Graph();
  graph.setGraph({
    rankdir: "LR",
    nodesep: NODE_GAP,
    ranksep: RANK_GAP
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const node of nodes) {
    graph.setNode(node.id, {
      width: NODE_WIDTH,
      height: estimateHeight(nodeLabel(node.data))
    });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }
  layout(graph);

  return {
    nodes: nodes.map((node) => {
      const { x, y, width, height } = graph.node(node.id);
      // dagre gives the centre; React Flow places the top-left
      // corner.
      return {
        ...node,
        position: { x: x - width / 2, y: y - height / 2 }
      };
    }),
    edges
  };
}
