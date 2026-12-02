// The most nodes a user can select and combine (#114). The canvas,
// /api/expand and /api/chat all use this cap, so they cannot
// drift apart. Four is enough for a real "combine these" step and
// keeps the context short.
export const MAX_SELECTED = 4;

// Returns the selected ids after a click on a node (#94). A plain
// click selects only that node. An additive click (Shift, Cmd or
// Ctrl) removes the node when it is selected, starts a new
// selection when MAX_SELECTED nodes are selected, and otherwise
// adds the node.
export function nextSelection(selectedIds, nodeId, additive) {
  if (!additive) return [nodeId];
  if (selectedIds.includes(nodeId)) {
    return selectedIds.filter((id) => id !== nodeId);
  }
  if (selectedIds.length >= MAX_SELECTED) return [nodeId];
  return [...selectedIds, nodeId];
}

export function sameSelection(a, b) {
  return (
    a.length === b.length && a.every((id, i) => id === b[i])
  );
}
