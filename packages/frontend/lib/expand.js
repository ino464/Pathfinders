import { assembleContext } from "./context-assembly";
import { addChildren, getExpansionInputs } from "./graph-data";
import { requestCompletion } from "./groq";

export const MODEL = "openai/gpt-oss-120b";
export const CHILD_COUNT = 3;
export const TIMEOUT_MS = 15_000;
export const RATE_LIMIT_EXPANSIONS = 10;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

export const MAX_LISTED_CHILDREN = 20;
export const MAX_IDEA_LENGTH = 300;
export const MAX_TITLE_LENGTH = 60;

// The shared end of Part 1: the shape of each idea and of the
// answer. Only the first sentence depends on how many nodes the
// user selected.
const ANSWER_FORMAT =
  "Each idea has a title of 3 to 6 words and a description of " +
  "one sentence of at most 25 words. " +
  "Make the 3 ideas clearly different from each other and " +
  "from every idea above. Write each title as a short noun " +
  "phrase and each description as a statement. Do not number " +
  "the ideas and do not write questions. Answer with JSON " +
  'only, in the form {"ideas": [{"title": "...", ' +
  '"description": "..."}, ...]}, with exactly 3 objects.';

export const BASE_INSTRUCTION =
  "Suggest 3 new ideas that build on the last message above. " +
  ANSWER_FORMAT;

// Part 1 when the user selected two to four nodes (#73, #114).
// It names every selected idea, because the context above holds
// the selected ideas and their ancestors with nothing to mark
// which ones are selected.
export function multiNodeInstruction(ideas) {
  return [
    `Suggest 3 new ideas that combine all ${ideas.length} of these ideas the user selected above:`,
    ...ideas.map((idea) => `- ${collapseWhitespace(idea)}`),
    ANSWER_FORMAT
  ].join("\n");
}

function collapseWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}

function byCreatedAtThenId(a, b) {
  const time =
    Date.parse(a.created_at) - Date.parse(b.created_at);
  if (time !== 0) return time;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// selected is the rows of the nodes the user selected. With more
// than one, Part 1 is the multi-node text, which names them
// oldest first.
export function buildInstruction(
  children,
  direction,
  preferences = [],
  selected = []
) {
  const parts = [
    selected.length > 1
      ? multiNodeInstruction(
          [...selected]
            .sort(byCreatedAtThenId)
            .map((n) => n.content)
        )
      : BASE_INSTRUCTION
  ];

  const listed = children
    .filter((c) => !c.deleted_at)
    .sort(byCreatedAtThenId)
    .slice(-MAX_LISTED_CHILDREN);
  if (listed.length > 0) {
    parts.push(
      [
        "These ideas already branch from the last message, so do not repeat them:",
        ...listed.map(
          (c) => `- ${collapseWhitespace(c.content)}`
        )
      ].join("\n")
    );
  }

  const steer = collapseWhitespace(direction ?? "");
  if (steer !== "") {
    parts.push(
      `The user wants this direction: ${steer}\n` +
        "Follow it, but keep the answer format above."
    );
  }

  // Part 4 comes last so the model reads the standing
  // constraints after the path and the direction (#102).
  if (preferences.length > 0) {
    parts.push(
      [
        "The user set these preferences for the whole session:",
        ...[...preferences]
          .sort(byCreatedAtThenId)
          .map((p) => `- ${collapseWhitespace(p.content)}`),
        "Every new idea must follow all of them, even where the ideas above do not. Keep the answer format above."
      ].join("\n")
    );
  }

  return parts.join("\n\n");
}

export class ExpandError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Returns the trimmed ideas as { title, description } objects,
// or throws when the model's answer is not exactly CHILD_COUNT
// objects in an "ideas" array. A title is a non-empty string of
// at most MAX_TITLE_LENGTH characters, a description one of at
// most MAX_IDEA_LENGTH. Two descriptions that are equal ignoring
// case also throw. Nothing is written when this throws.
export function parseIdeas(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ExpandError(
      502,
      "The model did not answer with valid JSON."
    );
  }

  const ideas = parsed?.ideas;
  if (!Array.isArray(ideas) || ideas.length !== CHILD_COUNT) {
    throw new ExpandError(
      502,
      `The model did not answer with exactly ${CHILD_COUNT} ideas.`
    );
  }

  // an idea that is not an object has no title or description,
  // so both come out empty and it is refused below
  const trimmed = ideas.map((idea) => ({
    title:
      typeof idea?.title === "string" ? idea.title.trim() : "",
    description:
      typeof idea?.description === "string"
        ? idea.description.trim()
        : ""
  }));
  if (trimmed.some((idea) => idea.description === "")) {
    throw new ExpandError(
      502,
      "The model answered with an empty idea."
    );
  }
  if (trimmed.some((idea) => idea.title === "")) {
    throw new ExpandError(
      502,
      "The model answered with an empty title."
    );
  }
  if (
    trimmed.some(
      (idea) => idea.description.length > MAX_IDEA_LENGTH
    )
  ) {
    throw new ExpandError(
      502,
      "The model answered with an idea that is too long."
    );
  }
  if (
    trimmed.some((idea) => idea.title.length > MAX_TITLE_LENGTH)
  ) {
    throw new ExpandError(
      502,
      "The model answered with a title that is too long."
    );
  }
  const distinct = new Set(
    trimmed.map((idea) => idea.description.toLowerCase())
  );
  if (distinct.size !== trimmed.length) {
    throw new ExpandError(
      502,
      "The model answered with the same idea twice."
    );
  }
  return trimmed;
}

// Each expansion creates CHILD_COUNT children, so the limit
// in nodes is RATE_LIMIT_EXPANSIONS * CHILD_COUNT. Only nodes
// with a parent count, so the root does not use up the limit.
export function isRateLimited(nodes, edges, now) {
  const childIds = new Set(edges.map((e) => e.child_node_id));
  const since = now - RATE_LIMIT_WINDOW_MS;
  const recent = nodes.filter(
    (n) =>
      childIds.has(n.id) && Date.parse(n.created_at) > since
  ).length;
  return (
    recent + CHILD_COUNT > RATE_LIMIT_EXPANSIONS * CHILD_COUNT
  );
}

// nodeIds is one id, or a list of ids when the user selected
// several nodes (#73). The new ideas become children of every
// selected node.
export async function expandNode(
  sessionId,
  nodeIds,
  direction = ""
) {
  // a single id is the same as a list of one
  const targetIds = Array.isArray(nodeIds)
    ? nodeIds
    : [nodeIds];

  const { nodes, edges, preferences } =
    await getExpansionInputs(sessionId);

  // Every target must be a live node of this session. A node
  // from another session is not in `nodes`, so it is refused
  // here the same way as a node that does not exist.
  for (const id of targetIds) {
    const target = nodes.find((n) => n.id === id);
    if (!target || target.deleted_at) {
      throw new ExpandError(
        404,
        "Node not found in this session."
      );
    }
  }
  if (isRateLimited(nodes, edges, Date.now())) {
    throw new ExpandError(
      429,
      "Too many expansions in this session. Try again later."
    );
  }

  const messages = assembleContext(
    nodes,
    edges,
    targetIds,
    preferences
  );
  // the children of any selected node; a child of two selected
  // nodes is in the set once
  const childIds = new Set(
    edges
      .filter((e) => targetIds.includes(e.parent_node_id))
      .map((e) => e.child_node_id)
  );
  const children = nodes.filter((n) => childIds.has(n.id));
  messages.push({
    role: "user",
    content: buildInstruction(
      children,
      direction,
      preferences,
      targetIds.map((id) => nodes.find((n) => n.id === id))
    )
  });

  let text;
  try {
    text = await requestCompletion(messages, {
      model: MODEL,
      timeoutMs: TIMEOUT_MS
    });
  } catch (err) {
    console.error(err);
    if (err.name === "TimeoutError") {
      throw new ExpandError(
        504,
        "The model did not answer in time."
      );
    }
    throw new ExpandError(502, "The model request failed.");
  }

  const ideas = parseIdeas(text);
  return addChildren(
    sessionId,
    targetIds,
    ideas.map((idea) => idea.description),
    ideas.map((idea) => idea.title)
  );
}
