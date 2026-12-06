import "server-only";
import { NODE_STATUSES } from "./node-status";
import { orderIdeas } from "./session-import-order";
import { createClient } from "./supabase-server";

// The columns that toFlowNode reads.
const FLOW_NODE_COLUMNS =
  "id, content, title, status, position_x, position_y";

// title is null for the root, manual children, chat and merge
// nodes, and rows from before it existed. The canvas then shows
// the content (#90).
function toFlowNode(node) {
  return {
    id: node.id,
    position: {
      x: Number(node.position_x ?? 0),
      y: Number(node.position_y ?? 0)
    },
    data: {
      content: node.content,
      title: node.title ?? null,
      status: node.status
    }
  };
}

function toFlowEdge(edge) {
  return {
    id: edge.id,
    source: edge.parent_node_id,
    target: edge.child_node_id
  };
}

// Returns the data of a Supabase result, or throws its error.
function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

function addTo(map, key, value) {
  const values = map.get(key) ?? [];
  values.push(value);
  map.set(key, values);
}

// Maps each node id to the ids of its parents and children.
function buildEdgeLookups(edges) {
  const parentsOf = new Map();
  const childrenOf = new Map();
  for (const edge of edges) {
    addTo(parentsOf, edge.child_node_id, edge.parent_node_id);
    addTo(childrenOf, edge.parent_node_id, edge.child_node_id);
  }
  return { parentsOf, childrenOf };
}

// Keeps only the edges whose parent and child are both live.
function edgesBetween(liveIds, edges) {
  return edges.filter(
    (edge) =>
      liveIds.has(edge.parent_node_id) &&
      liveIds.has(edge.child_node_id)
  );
}

export async function createSession(rootContent, title = null) {
  const supabase = await createClient();

  const { user } = unwrap(await supabase.auth.getUser());
  if (!user) throw new Error("Not signed in");

  const session = unwrap(
    await supabase
      .from("sessions")
      .insert({ user_id: user.id, title })
      .select()
      .single()
  );

  const rootNode = unwrap(
    await supabase
      .from("nodes")
      .insert({ session_id: session.id, content: rootContent })
      .select()
      .single()
  );

  const updatedSession = unwrap(
    await supabase
      .from("sessions")
      .update({ root_node_id: rootNode.id })
      .eq("id", session.id)
      .select()
      .single()
  );

  return { session: updatedSession, rootNode };
}

// Returns the most recently updated live session the signed-in
// user can access, or null when they have not started one yet.
export async function getLatestSession() {
  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("sessions")
      .select("id, title, root_node_id")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  );
}

// Returns the signed-in user's live sessions, newest first.
export async function listSessions() {
  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("sessions")
      .select("id, title, root_node_id, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
  );
}
// Returns one live session of the signed-in user, or null.
export async function getSession(sessionId) {
  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("sessions")
      .select("id, title, root_node_id")
      .eq("id", sessionId)
      .is("deleted_at", null)
      .maybeSingle()
  );
}

// Renames a session and returns the updated row. Throws when
// the title is blank or when no session of the user's matches.
export async function renameSession(sessionId, title) {
  if (typeof title !== "string" || title.trim() === "") {
    throw new Error("Title must be a non-empty string");
  }

  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("sessions")
      .update({ title: title.trim() })
      .eq("id", sessionId)
      .select("id, title, root_node_id, created_at")
      .single()
  );
}

export async function getSessionGraph(sessionId) {
  const supabase = await createClient();

  const results = await Promise.all([
    supabase
      .from("nodes")
      .select(FLOW_NODE_COLUMNS)
      .eq("session_id", sessionId)
      .is("deleted_at", null),
    supabase
      .from("edges")
      .select("id, parent_node_id, child_node_id")
      .eq("session_id", sessionId)
  ]);
  const [nodes, edges] = results.map(unwrap);

  const liveIds = new Set(nodes.map((node) => node.id));
  const liveEdges = edgesBetween(liveIds, edges);

  return {
    nodes: nodes.map(toFlowNode),
    edges: liveEdges.map(toFlowEdge)
  };
}

// Soft-deletes a session: the row stays with deleted_at set
// and drops out of listSessions. Returns the session's id.
export async function deleteSession(sessionId) {
  const supabase = await createClient();

  const session = unwrap(
    await supabase
      .from("sessions")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", sessionId)
      .is("deleted_at", null)
      .select("id")
      .single()
  );

  return session.id;
}

// Raw rows for context assembly, which needs created_at and
// deleted_at. Deleted nodes and their edges are included on
// purpose: context assembly decides how to treat them.
// The raw rows of one session, deleted nodes included.
// nodeColumns picks the node columns, so each caller reads only
// what it may use.
async function getSessionRows(sessionId, nodeColumns) {
  const supabase = await createClient();

  const results = await Promise.all([
    supabase
      .from("nodes")
      .select(nodeColumns)
      .eq("session_id", sessionId),
    supabase
      .from("edges")
      .select("parent_node_id, child_node_id")
      .eq("session_id", sessionId),
    supabase
      .from("preferences")
      .select("id, content, created_at")
      .eq("session_id", sessionId)
  ]);
  const [nodes, edges, preferences] = results.map(unwrap);

  return { nodes, edges, preferences };
}

// For context assembly. It leaves out title, so a title cannot
// reach the model (#90).
export async function getExpansionInputs(sessionId) {
  return getSessionRows(
    sessionId,
    "id, content, status, created_at, deleted_at"
  );
}

// For the export file, which keeps each node's title (#120).
export async function getExportInputs(sessionId) {
  return getSessionRows(
    sessionId,
    "id, title, content, status, created_at, deleted_at"
  );
}

// Returns a session's preferences in the order context assembly
// joins them: created_at, then id.
export async function listPreferences(sessionId) {
  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("preferences")
      .select("id, content, created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
  );
}

// Adds a preference to a session and returns the new row.
// Throws when the content is blank.
export async function addPreference(sessionId, content) {
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error("Preference must be a non-empty string");
  }

  const supabase = await createClient();

  return unwrap(
    await supabase
      .from("preferences")
      .insert({
        session_id: sessionId,
        content: content.trim()
      })
      .select("id, content, created_at")
      .single()
  );
}

// Deletes a preference and returns its id. The table has no
// deleted_at column, so the row is removed. Throws when no
// preference of the user's matches.
export async function removePreference(preferenceId) {
  const supabase = await createClient();

  const preference = unwrap(
    await supabase
      .from("preferences")
      .delete()
      .eq("id", preferenceId)
      .select("id")
      .single()
  );

  return preference.id;
}

export async function countChatTurnsSince(since) {
  const supabase = await createClient();

  const { count, error } = await supabase
    .from("chat_turns")
    .select("id", { count: "exact", head: true })
    .gt("created_at", since);
  if (error) throw error;
  return count ?? 0;
}

export async function addChatTurn(sessionId) {
  const supabase = await createClient();

  unwrap(
    await supabase
      .from("chat_turns")
      .insert({ session_id: sessionId })
  );
}

// Writes the children and their edges in one transaction
// through the add_children_to_parents database function, so a
// failure leaves no node without a parent. parentIds is one id,
// or a list of ids when a new idea has several parents (#73).
// titles has one entry for each entry of contents. Without it,
// every child gets a null title (#90).
export async function addChildren(
  sessionId,
  parentIds,
  contents,
  titles = contents.map(() => null)
) {
  const supabase = await createClient();

  const data = unwrap(
    await supabase.rpc("add_children_to_parents", {
      p_session_id: sessionId,
      p_parent_node_ids: Array.isArray(parentIds)
        ? parentIds
        : [parentIds],
      p_contents: contents,
      p_titles: titles
    })
  );

  return {
    nodes: data.nodes.map(toFlowNode),
    edges: data.edges.map(toFlowEdge)
  };
}

// Adds one user-written child through the same atomic function as
// generated expansions.
export async function addManualChild(
  sessionId,
  parentId,
  content
) {
  return addChildren(sessionId, parentId, [content]);
}

export async function addNode(
  sessionId,
  content,
  position = null
) {
  const supabase = await createClient();

  const node = unwrap(
    await supabase
      .from("nodes")
      .insert({
        session_id: sessionId,
        content,
        position_x: position?.x ?? null,
        position_y: position?.y ?? null
      })
      .select(FLOW_NODE_COLUMNS)
      .single()
  );

  return toFlowNode(node);
}

function createsCycle(edges, parentId, childId) {
  const { parentsOf } = buildEdgeLookups(edges);

  const toVisit = [parentId];
  const visited = new Set();
  while (toVisit.length > 0) {
    const id = toVisit.pop();
    if (id === childId) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    toVisit.push(...(parentsOf.get(id) ?? []));
  }
  return false;
}

export async function addEdge(sessionId, parentId, childId) {
  const supabase = await createClient();

  const edges = unwrap(
    await supabase
      .from("edges")
      .select("parent_node_id, child_node_id")
      .eq("session_id", sessionId)
  );

  if (createsCycle(edges, parentId, childId)) {
    throw new Error("This edge would create a loop");
  }

  const edge = unwrap(
    await supabase
      .from("edges")
      .insert({
        session_id: sessionId,
        parent_node_id: parentId,
        child_node_id: childId
      })
      .select("id, parent_node_id, child_node_id")
      .single()
  );

  return toFlowEdge(edge);
}

export async function updateNodeStatus(nodeId, status) {
  if (!NODE_STATUSES.includes(status)) {
    throw new Error(
      `Status must be one of ${NODE_STATUSES.join(", ")}`
    );
  }

  const supabase = await createClient();

  const node = unwrap(
    await supabase
      .from("nodes")
      .update({ status })
      .eq("id", nodeId)
      .select(FLOW_NODE_COLUMNS)
      .single()
  );

  return toFlowNode(node);
}

// Changes a node's visible text and returns the updated canvas node.
// An edit clears the title. The card shows the title, so a kept
// title would hide the new text (#121).
export async function updateNodeContent(nodeId, content) {
  const supabase = await createClient();

  const node = unwrap(
    await supabase
      .from("nodes")
      .update({ content, title: null })
      .eq("id", nodeId)
      .select(FLOW_NODE_COLUMNS)
      .single()
  );

  return toFlowNode(node);
}

function findSubtree(liveIds, edges, nodeId) {
  const { parentsOf, childrenOf } = buildEdgeLookups(
    edgesBetween(liveIds, edges)
  );

  const toDelete = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of toDelete) {
      for (const child of childrenOf.get(id) ?? []) {
        if (toDelete.has(child)) continue;
        const parents = parentsOf.get(child);
        if (parents.every((parent) => toDelete.has(parent))) {
          toDelete.add(child);
          changed = true;
        }
      }
    }
  }
  return [...toDelete];
}

// builds a new session from what parseSessionFile gives back (us-11)
// it always makes a new session for the signed in user and never
// touches one that exists
// this is a lot of separate writes, so if one fails the new session
// is deleted again and nobody is left with half a graph
export async function importSession(parsed) {
  const root = parsed.nodes.find(
    (node) => node.id === parsed.rootNodeId
  );
  const { session, rootNode } = await createSession(
    root.content,
    parsed.title
  );

  try {
    // the ids in the file mean nothing here, this maps each one to
    // the id the database gave the idea
    const newIds = new Map([[root.id, rootNode.id]]);
    if (root.status !== "pending") {
      await updateNodeStatus(rootNode.id, root.status);
    }

    for (const { node, parentIds } of orderIdeas(parsed)) {
      const added = await addChildren(
        session.id,
        parentIds.map((id) => newIds.get(id)),
        [node.content],
        [node.title]
      );
      const newId = added.nodes[0].id;
      newIds.set(node.id, newId);

      // the function can't set a status, so it's patched after
      if (node.status !== "pending") {
        await updateNodeStatus(newId, node.status);
      }
    }

    const preferences = [...parsed.preferences].sort(
      (a, b) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
    for (const preference of preferences) {
      await addPreference(session.id, preference.content);
    }
  } catch (error) {
    // the original error is the useful one, so a failed cleanup
    // doesn't replace it
    await deleteSession(session.id).catch(() => {});
    throw error;
  }

  return session;
}

export async function deleteSubtree(sessionId, nodeId) {
  const supabase = await createClient();

  const results = await Promise.all([
    supabase
      .from("nodes")
      .select("id")
      .eq("session_id", sessionId)
      .is("deleted_at", null),
    supabase
      .from("edges")
      .select("parent_node_id, child_node_id")
      .eq("session_id", sessionId)
  ]);
  const [nodes, edges] = results.map(unwrap);

  const liveIds = new Set(nodes.map((node) => node.id));
  if (!liveIds.has(nodeId)) {
    throw new Error("Node not found in this session");
  }

  const ids = findSubtree(liveIds, edges, nodeId);

  unwrap(
    await supabase
      .from("nodes")
      .update({ deleted_at: new Date().toISOString() })
      .in("id", ids)
  );

  return ids;
}
