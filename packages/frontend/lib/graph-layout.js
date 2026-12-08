import { graphlib, layout } from "@dagrejs/dagre";

// Matches .session-node in app/globals.css: 200px wide, 0.75rem
// padding, 1px top and bottom border, 0.9375rem (15px) text with
// a 1.3 line height. The wider, larger card keeps titles readable
// at the zoom a twenty-idea graph needs (#110).
export const NODE_WIDTH = 200;
const PADDING_AND_BORDER = 2 * 12 + 2 * 1;
const LINE_HEIGHT = 15 * 1.3;
// Fewer characters than fit, because words wrap early.
const CHARS_PER_LINE = 18;

// The text a node shows on the canvas: its title, or its content
// when it has none (#90). The node and the layout both use this,
// so the space reserved matches what is drawn.
export function nodeLabel(data) {
  return data?.title ?? data?.content ?? "";
}

function lineCount(text) {
  return Math.max(
    1,
    Math.ceil((text ?? "").length / CHARS_PER_LINE)
  );
}

// The browser measures a node only after it renders, so the
// layout estimates the height from the length of the text.
export function estimateHeight(content) {
  return Math.ceil(
    PADDING_AND_BORDER + lineCount(content) * LINE_HEIGHT
  );
}

// A card with a title can open to show its description under
// the title. Matches .session-node__description: the same text
// size and line height, 8px below the title.
const DESCRIPTION_GAP = 8;
// Matches .session-node__toggle: the arrow's own row at the
// bottom of a card with a title, 4px margin and 16px tall, so it
// never covers the text.
export const TOGGLE_HEIGHT = 20;

export function hasDescription(data) {
  return (
    Boolean(data?.title) &&
    Boolean(data?.content) &&
    data.content !== data.title
  );
}

// The height the layout reserves for a card: its label, plus the
// arrow row when it has a description, plus the description when
// the card is open (data.expanded).
export function nodeHeight(data) {
  const height = estimateHeight(nodeLabel(data));
  if (!hasDescription(data)) return height;
  if (!data.expanded) return height + TOGGLE_HEIGHT;
  return Math.ceil(
    height +
      TOGGLE_HEIGHT +
      DESCRIPTION_GAP +
      lineCount(data.content) * LINE_HEIGHT
  );
}

// Space between cards in one column, and between columns. Tight
// enough that a twenty-idea graph fits at a readable zoom, with
// room between columns for the edges to turn (#110).
export const NODE_GAP = 20;
export const RANK_GAP = 80;

// Takes { nodes, edges } in the shape getSessionGraph returns and
// gives each node a position, left to right from the root, and
// each edge a route (see routeEdges). Stored positions are
// ignored: the layout is computed on every load (#70).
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
      height: nodeHeight(node.data)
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
    edges: routeEdges(graph, edges)
  };
}

// Space between two lanes that turn in the same gap between
// columns, and the margin kept clear at each side of the gap.
const LANE_SPACING = 12;
const LANE_MARGIN = 12;

// Gives each edge a route through the laid-out graph (#110). An
// edge leaves its parent to the right, turns in the gap after the
// parent's column, and runs level through every column it skips
// at the height dagre reserved for it there. That slot sits
// between the cards of the skipped column, so the edge never
// passes behind a card. It turns again in each later gap, and
// meets the child from the left.
//
// Every vertical run gets its own lane in its gap. Edges from one
// parent share a lane in the gap after that parent, which reads
// as one trunk fanning out. Every other run, such as the last
// turn of an edge that skipped a level, gets a lane of its own,
// so two parents never share a vertical line into a child.
//
// The route is { xs, ys }: xs is the lane of each gap the edge
// crosses, ys the height at which it crosses each skipped column.
// The edge's ends come from the card handles when it is drawn
// (routePoints). An edge that cannot be routed, such as one that
// does not run left to right, gets no route and is drawn as a
// plain step edge.
export function routeEdges(graph, edges) {
  const columns = [
    ...new Set(graph.nodes().map((id) => graph.node(id).x))
  ].sort((a, b) => a - b);
  const columnOf = (x) =>
    columns.findIndex((column) => Math.abs(column - x) < 1);

  // the runs each edge makes: one per gap it crosses
  const plans = new Map();
  const lanesByGap = new Map();
  for (const edge of edges) {
    const source = graph.node(edge.source);
    const target = graph.node(edge.target);
    const dagreEdge = graph.edge(edge.source, edge.target);
    if (!source || !target || !dagreEdge) continue;
    const from = columnOf(source.x);
    const to = columnOf(target.x);
    if (from < 0 || to <= from) continue;

    const ys = [];
    for (let column = from + 1; column < to; column++) {
      const point = dagreEdge.points.find(
        (p) => Math.abs(p.x - columns[column]) < 1
      );
      if (!point) break;
      ys.push(point.y);
    }
    if (ys.length !== to - from - 1) continue;

    const heights = [source.y, ...ys, target.y];
    const runs = [];
    for (let gap = from; gap < to; gap++) {
      const step = gap - from;
      const key =
        gap === from
          ? `parent:${edge.source}`
          : `edge:${edge.id}`;
      if (!lanesByGap.has(gap)) lanesByGap.set(gap, new Map());
      const lanes = lanesByGap.get(gap);
      if (!lanes.has(key)) lanes.set(key, []);
      lanes.get(key).push(heights[step], heights[step + 1]);
      runs.push({ gap, key });
    }
    plans.set(edge.id, { runs, ys });
  }

  // lanes in a gap are ordered by height, so runs that sit higher
  // turn further left and cross each other less
  const laneX = new Map();
  for (const [gap, lanes] of lanesByGap) {
    const left = columns[gap] + NODE_WIDTH / 2;
    const right = columns[gap + 1] - NODE_WIDTH / 2;
    const centre = (left + right) / 2;
    const room = right - left - 2 * LANE_MARGIN;
    const ordered = [...lanes.entries()]
      .map(([key, heights]) => ({
        key,
        height:
          heights.reduce((sum, h) => sum + h, 0) /
          heights.length
      }))
      .sort((a, b) => a.height - b.height);
    const spacing =
      ordered.length > 1
        ? Math.min(LANE_SPACING, room / (ordered.length - 1))
        : 0;
    ordered.forEach(({ key }, index) => {
      laneX.set(
        `${gap}|${key}`,
        centre + (index - (ordered.length - 1) / 2) * spacing
      );
    });
  }

  return edges.map((edge) => {
    const plan = plans.get(edge.id);
    // an edge laid out again drops a route from an earlier layout
    if (!plan) {
      if (!edge.data?.route) return edge;
      const data = { ...edge.data };
      delete data.route;
      return { ...edge, data };
    }
    return {
      ...edge,
      data: {
        ...edge.data,
        route: {
          xs: plan.runs.map(({ gap, key }) =>
            laneX.get(`${gap}|${key}`)
          ),
          ys: plan.ys
        }
      }
    };
  });
}

// The corners of an edge, from the parent's handle at (sx, sy) to
// the child's handle at (tx, ty), along its route.
export function routePoints(route, sx, sy, tx, ty) {
  const points = [{ x: sx, y: sy }];
  route.xs.forEach((x, index) => {
    const fromY = index === 0 ? sy : route.ys[index - 1];
    const toY =
      index === route.xs.length - 1 ? ty : route.ys[index];
    points.push({ x, y: fromY }, { x, y: toY });
  });
  points.push({ x: tx, y: ty });
  return points;
}

// An SVG path through the points, with each corner rounded by at
// most `radius`, and less where a run is too short for it.
export function roundedPath(points, radius = 6) {
  // a repeated point, or one in the middle of a straight run, is
  // not a corner
  const distinct = points.filter(
    (point, index) =>
      index === 0 ||
      point.x !== points[index - 1].x ||
      point.y !== points[index - 1].y
  );
  const corners = distinct.filter((point, index) => {
    if (index === 0 || index === distinct.length - 1)
      return true;
    const prev = distinct[index - 1];
    const next = distinct[index + 1];
    const level = prev.y === point.y && point.y === next.y;
    const upright = prev.x === point.x && point.x === next.x;
    return !level && !upright;
  });
  let path = `M ${corners[0].x} ${corners[0].y}`;
  for (let i = 1; i < corners.length - 1; i++) {
    const prev = corners[i - 1];
    const corner = corners[i];
    const next = corners[i + 1];
    const r = Math.min(
      radius,
      Math.hypot(corner.x - prev.x, corner.y - prev.y) / 2,
      Math.hypot(next.x - corner.x, next.y - corner.y) / 2
    );
    const before = towards(corner, prev, r);
    const after = towards(corner, next, r);
    path += ` L ${before.x} ${before.y}`;
    path += ` Q ${corner.x} ${corner.y} ${after.x} ${after.y}`;
  }
  const last = corners[corners.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}

function towards(from, to, distance) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length === 0) return from;
  return {
    x: from.x + ((to.x - from.x) / length) * distance,
    y: from.y + ((to.y - from.y) / length) * distance
  };
}
