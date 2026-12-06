// reads an export file back in (us-11), the format is written up in
// docs/session-export-format.md
// this only parses and checks the file, nothing here touches the db

import {
  EXPORT_FORMAT,
  EXPORT_VERSION
} from "./session-export";
import { NODE_STATUSES } from "./node-status";

// thrown when we turn a file down, the message is written for
// whoever uploaded it so the action can show it as is
export class ImportError extends Error {
  constructor(message) {
    super(message);
    this.name = "ImportError";
  }
}

function refuse(message) {
  throw new ImportError(message);
}

function isObject(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isText(value) {
  return typeof value === "string" && value.trim() !== "";
}

// iso 8601 with an offset or Z, which is what the format doc asks for
const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function readDate(value, where) {
  if (
    typeof value !== "string" ||
    !ISO_DATE.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    refuse(`${where} has no valid creation time.`);
  }
  return value;
}

// a title is text or nothing, a missing key (older files) and a
// blank title both end up as null
function readTitle(value, where) {
  if (value == null) return null;
  if (typeof value !== "string") {
    refuse(`${where} has a title that is not text.`);
  }
  return value.trim() === "" ? null : value.trim();
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return refuse("This file is not valid JSON.");
  }
}

function readHeader(file) {
  if (!isObject(file)) {
    refuse("This is not a Pathfinders session file.");
  }
  if (file.format !== EXPORT_FORMAT) {
    refuse("This is not a Pathfinders session file.");
  }

  const { version } = file;
  if (!Number.isInteger(version) || version < 1) {
    refuse("This file has no valid version number.");
  }
  if (version > EXPORT_VERSION) {
    refuse(
      `This file is version ${version}, but this app reads ` +
        `version ${EXPORT_VERSION} and older.`
    );
  }
}

function readNodes(nodes) {
  if (!Array.isArray(nodes))
    refuse("The file has no list of ideas.");

  const ids = new Set();
  return nodes.map((node, index) => {
    const where = `Idea ${index + 1}`;
    if (!isObject(node)) refuse(`${where} is not an object.`);

    if (!isText(node.id)) refuse(`${where} has no id.`);
    if (ids.has(node.id)) {
      refuse(`${where} repeats the id of an earlier idea.`);
    }
    ids.add(node.id);

    if (!isText(node.content)) refuse(`${where} has no text.`);
    if (!NODE_STATUSES.includes(node.status)) {
      refuse(
        `${where} has an unknown status. It must be one of ` +
          `${NODE_STATUSES.join(", ")}.`
      );
    }

    return {
      id: node.id,
      title: readTitle(node.title, where),
      content: node.content.trim(),
      status: node.status,
      createdAt: readDate(node.createdAt, where)
    };
  });
}

function readEdges(edges, nodeIds) {
  if (!Array.isArray(edges))
    refuse("The file has no list of links.");

  const seen = new Set();
  return edges.map((edge, index) => {
    const where = `Link ${index + 1}`;
    if (!isObject(edge)) refuse(`${where} is not an object.`);

    const { parentId, childId } = edge;
    if (!nodeIds.has(parentId) || !nodeIds.has(childId)) {
      refuse(
        `${where} points at an idea that is not in the file.`
      );
    }
    if (parentId === childId) {
      refuse(`${where} links an idea to itself.`);
    }

    const key = JSON.stringify([parentId, childId]);
    if (seen.has(key))
      refuse(`${where} repeats an earlier link.`);
    seen.add(key);

    return { parentId, childId };
  });
}

// keeps peeling off ideas whose parents are all placed already,
// if any are left over they must be stuck in a loop
function refuseLoops(nodeIds, edges) {
  const parentCount = new Map(
    [...nodeIds].map((id) => [id, 0])
  );
  const childrenOf = new Map(
    [...nodeIds].map((id) => [id, []])
  );
  for (const { parentId, childId } of edges) {
    parentCount.set(childId, parentCount.get(childId) + 1);
    childrenOf.get(parentId).push(childId);
  }

  const ready = [...nodeIds].filter(
    (id) => parentCount.get(id) === 0
  );
  let placed = 0;
  while (ready.length > 0) {
    const id = ready.pop();
    placed += 1;
    for (const child of childrenOf.get(id)) {
      parentCount.set(child, parentCount.get(child) - 1);
      if (parentCount.get(child) === 0) ready.push(child);
    }
  }

  if (placed !== nodeIds.size) {
    refuse("The links in this file form a loop.");
  }
}

// every idea has to be the root or sit somewhere below it, the app
// never writes a parentless idea besides the root and context
// assembly would mistake one for a second root
function refuseUnreachable(nodes, edges, rootNodeId) {
  const childrenOf = new Map();
  for (const { parentId, childId } of edges) {
    const children = childrenOf.get(parentId) ?? [];
    children.push(childId);
    childrenOf.set(parentId, children);
  }

  const reached = new Set([rootNodeId]);
  const toVisit = [rootNodeId];
  while (toVisit.length > 0) {
    for (const child of childrenOf.get(toVisit.pop()) ?? []) {
      if (reached.has(child)) continue;
      reached.add(child);
      toVisit.push(child);
    }
  }

  const index = nodes.findIndex(
    (node) => !reached.has(node.id)
  );
  if (index !== -1) {
    refuse(`Idea ${index + 1} is not connected to the root.`);
  }
}

function readPreferences(preferences) {
  if (!Array.isArray(preferences)) {
    refuse("The file has no list of preferences.");
  }

  return preferences.map((preference, index) => {
    const where = `Preference ${index + 1}`;
    if (!isObject(preference))
      refuse(`${where} is not an object.`);
    if (!isText(preference.content))
      refuse(`${where} has no text.`);

    return {
      content: preference.content.trim(),
      createdAt: readDate(preference.createdAt, where)
    };
  });
}

// takes the text of an export file and gives back the title, the
// root id, and the ideas, links and preferences, or throws an
// ImportError saying why we refused it
// the ids only mean something inside the file, the caller makes
// fresh ones
export function parseSessionFile(text) {
  const file = parseJson(text);
  readHeader(file);

  if (!isObject(file.session)) {
    refuse("The file has no session details.");
  }
  const title = readTitle(file.session.title, "The session");

  const nodes = readNodes(file.nodes);
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = readEdges(file.edges, nodeIds);

  const { rootNodeId } = file.session;
  if (!nodeIds.has(rootNodeId)) {
    refuse(
      "This session has no root idea, so it cannot be imported."
    );
  }
  if (edges.some((edge) => edge.childId === rootNodeId)) {
    refuse(
      "The root idea has a parent, which a session cannot."
    );
  }

  refuseLoops(nodeIds, edges);
  refuseUnreachable(nodes, edges, rootNodeId);

  return {
    title,
    rootNodeId,
    nodes,
    edges,
    preferences: readPreferences(file.preferences)
  };
}
