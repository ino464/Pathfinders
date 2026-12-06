// puts an imported session's ideas in an order we can write them,
// the database needs a parent to exist before its children, so
// every idea comes after all of its parents

function byCreatedAtThenId(a, b) {
  const diff =
    Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (diff !== 0) return diff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// takes what parseSessionFile gives back
// returns [{ node, parentIds }] without the root, since
// createSession makes that one
// of the ideas that are ready, the oldest goes first, so the
// original creation order is kept as far as it can be
export function orderIdeas({ nodes, edges, rootNodeId }) {
  const parentsOf = new Map();
  for (const { parentId, childId } of edges) {
    const parents = parentsOf.get(childId) ?? [];
    parents.push(parentId);
    parentsOf.set(childId, parents);
  }

  const waiting = nodes
    .filter((node) => node.id !== rootNodeId)
    .sort(byCreatedAtThenId);
  const written = new Set([rootNodeId]);
  const ordered = [];

  while (waiting.length > 0) {
    // parseSessionFile already made sure this finds something
    const next = waiting.findIndex((node) =>
      parentsOf.get(node.id).every((id) => written.has(id))
    );
    const [node] = waiting.splice(next, 1);
    written.add(node.id);
    ordered.push({ node, parentIds: parentsOf.get(node.id) });
  }
  return ordered;
}
