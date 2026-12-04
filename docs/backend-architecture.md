# Backend architecture

This file records the decision made in issue #25: Pathfinders
has no separate backend service. The backend is server-side code
inside the Next.js app in `packages/frontend`, and the database
and authentication are Supabase.

## Decision

Server work runs in three places inside the Next.js app:

- **Route handlers** under `app/api/`, starting with
  `app/api/expand/route.js` (#32), which calls the LLM, and
  `app/api/chat/route.js` (#71), which talks about selected
  nodes and writes nothing to the graph.
- **Server actions** for changes made from the canvas, such as
  pruning a branch or accepting an idea.
- **Server components** for pages that load data before they
  render, such as opening a saved session.

All three read and write graph data only through the data access
layer described below. The browser never queries the graph
tables itself.

## How a request flows

```text
Browser (React Flow canvas)
  │  user action, carrying the session cookie
  ▼
Route handler / server action / server component
  │
  ├── context assembly (#31) ──► Groq   (expand and chat)
  │
  ▼
Data access layer   lib/graph-data.js   (server-only)
  │  createClient() from lib/supabase-server.js
  ▼
Supabase Postgres   RLS checks auth.uid() on every row
```

The proxy in `packages/frontend/proxy.js` refreshes the user's
access token on each request, so server code always sees a valid
session. How visitors get that session in the first place is in
`docs/auth.md`.

## The data access layer

The data access layer is a single module,
`packages/frontend/lib/graph-data.js`, built in issue #30. It is
the only code in the app that reads or writes the `sessions`,
`nodes`, `edges`, `preferences` and `chat_turns` tables, apart
from moving a guest's sessions into an account when they sign in
(`lib/guest-merge.js`, see `docs/auth.md`). It exports these
functions:

- Sessions: `createSession`, `getLatestSession`, `listSessions`,
  `getSession`, `renameSession` and `deleteSession`.
- Graph: `getSessionGraph`, `getExpansionInputs`,
  `getExportInputs`, `addNode`, `addEdge`, `addChildren`,
  `addManualChild`, `updateNodeStatus`, `updateNodeContent` and
  `deleteSubtree`.
- Preferences: `listPreferences`, `addPreference` and
  `removePreference`.
- Chat limit: `countChatTurnsSince` and `addChatTurn` (#71).

Notes on the functions:

- The module imports `server-only`, so importing it from a
  client component fails the build.
- Each function gets its Supabase client from `createClient()`
  in `lib/supabase-server.js`. That client reads the session
  cookie, so every query runs as the signed-in user.
- `getSessionGraph` returns `{ nodes, edges }` in the shape
  React Flow uses, so the canvas does not reshape data. Each
  node's `data` is `{ content, title, status }`, and `title` is
  `null` for a node without one (#90).
- `getExpansionInputs` returns the raw rows that context
  assembly needs: nodes with `created_at` and `deleted_at`,
  edges, and preferences. It includes deleted nodes, because
  context assembly decides how to treat them. It does not select
  `title`, so a title cannot reach the model (#90).
  `getExportInputs` reads the same rows with `title`, for the
  export file (#120).
- `listPreferences` returns a session's preferences in
  `created_at` order, then `id` order. Context assembly joins
  them in the same order, so the preferences panel on the
  session page (#53) shows the order that expansion uses.
- `removePreference` deletes the row. The `preferences` table
  has no `deleted_at` column.
- `addChildren` writes the children of one or more parent nodes
  and an edge from every parent to every child through the
  `add_children_to_parents` database function, in one
  transaction. If any insert fails, nothing is written, so a
  failed expansion cannot leave a node without a parent. The
  function takes `p_contents` and `p_titles`, two lists of the
  same length, and fails when the lengths differ (#90).
  `addChildren(sessionId, parentIds, contents, titles)` sends a
  `null` title for each child when `titles` is left out, which
  is how `addManualChild` writes a node.
- Because everything goes through these functions, the canvas
  (#33) can be built against fixture data, and tests can replace
  the Supabase client with a fake one.

### Deleting a subtree

`deleteSubtree(sessionId, nodeId)` never removes rows. It sets
`deleted_at` on the node and on the nodes below it, and
`getSessionGraph` leaves those nodes and their edges out.

A node below the deleted one is deleted only when every one of
its live parents is being deleted. A merged node that still has
a live parent outside the deleted branch survives, and so does
everything under it. A merged node whose parents are all inside
the deleted branch is deleted with it. Deleting the root deletes
the whole session's graph. The canvas does not offer this:
**Delete branch** is off for the root, because a session with no
live ideas has nothing left to select. Deleting the session from
the home page removes it instead.

The team chose this rule on 2026-10-15, settling the open
question in `docs/UML.md`.

`addEdge` refuses an edge whose child is already an ancestor of
its parent, so the graph never contains a loop.

### Node status

`nodes.status` is `pending`, `accepted` or `rejected`, and a new
node starts as `pending`. A check constraint from the migration
`20261028120000_constrain_node_status.sql` refuses any other
value, and `updateNodeStatus` refuses it before it calls the
database. The list is in `lib/node-status.js`, which does not
import `server-only`, so the canvas can use it too.

The canvas shows the status as a flag (#91). `accepted` is a
green "liked" flag and `rejected` is a red "disliked" flag, and
a flagged node shows a stripe in that colour along its top.
`pending` means no flag. The flag buttons are in the "Markers"
group of the selection panel. Clicking the set flag again saves
`pending`. The status is a label for the user only: context
assembly, expansion, pruning and the layout do not read it.

### Node titles

Each expansion asks the model for a short title (3 to 6 words)
and a description for every idea, in the same Groq request
(#90). The description is stored in `nodes.content`, and the
title in the nullable `nodes.title` column, added by the
migration `20261114120000_add_node_title.sql`. That migration
also replaces `add_children_to_parents` with a version that
takes `p_titles`. `parseIdeas` in `lib/expand.js` refuses an
empty title or one longer than 60 characters, and an invalid
answer is still a `502` with nothing written.

A node on the canvas shows its title, and a node without one
shows its content. The selection panel above the canvas shows
the content, so selecting a node reveals its description.
`nodeLabel` in `lib/graph-layout.js` holds that rule, so the
node and the layout agree on what is shown.

`title` is `null` for the root, for manual children, for rows
that exist from before the migration, and for nodes from chat
(#71) and merge (#73). Editing a node's text sets its title to
`null` (#121, Tyler, 2026-12-01), so the card shows the new
text. This replaces the 2026-11-04 rule that an edit keeps the
title, which left the card unchanged after an edit.

The title is for the canvas only. Context assembly and the
instruction read `content`, never `title`, and tests in
`test/context-assembly.test.js`, `test/graph-data.test.js` and
`test/expand.test.js` check that a title is not in what the
model receives.

### Session graph layout

Node positions are computed each time a graph loads.
`layoutGraph` in `lib/graph-layout.js` uses dagre to place the
nodes from left to right, starting at the root. The browser
measures a node only after it renders, so `layoutGraph`
estimates each node's height from the length of the text the
node shows, which is its title, or its content when it has no
title.

The `position_x` and `position_y` columns exist, but nothing
writes them and the canvas ignores them. They stay for a later
feature where a user drags a node and expects it to stay there.

Tyler settled the status values and the computed layout on
2026-10-28 in #70.

## Who enforces access

Row-level security is the access control. The policies from #29
let a user read and change a session only when
`sessions.user_id` is their own id, and nodes, edges and
preferences resolve ownership through their session. The data
access layer does not check ownership itself, and it never uses
the secret key, which would bypass these policies. The only code
that uses the secret key is the guest merge in
`lib/guest-merge.js`, which needs it to move sessions from one
user to another.

The publishable key and the user's session are in the browser by
design, so someone could call Supabase directly instead of going
through the app. The team accepted this: RLS still limits them
to their own rows, so the most they can do is edit their own
sessions. Blocking direct writes entirely would mean removing
write access from the `authenticated` role and having the server
use the service-role key, which moves every ownership check into
our own code. That was judged not worth the risk.

### What `/api/expand` answers

`POST /api/expand` checks that someone is signed in before it
reads the body. A request with no session gets `401`, so the
route never reaches the database for it (#87). After that, RLS
decides what the user can see. A signed-in user who names
another user's session gets the same `404` as for a node that
does not exist, so the answer does not show that the session
exists.

The body is `{ sessionId, nodeIds, instruction? }`. `nodeIds` is
a list of 1 to 4 distinct UUIDs (`MAX_SELECTED`, #114). With
more than one node, the new ideas combine all the selected
branches and each new node has every selected node as a parent
(#73). The older `nodeId` is still accepted in place of
`nodeIds`, but a body with both is refused.

| Status | When                                                                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `201`  | The children were added. The body is `{ nodes, edges }`.                                                                                                                                        |
| `400`  | The body is not JSON, `sessionId` is not a UUID, `nodeIds` is not 1 to 4 distinct UUIDs (or `nodeId` is not a UUID), both are sent, or `instruction` is not a string of at most 500 characters. |
| `401`  | Nobody is signed in: `Sign in to expand ideas.`                                                                                                                                                 |
| `404`  | A node is not in the session, is deleted, or the session belongs to another user: `Node not found in this session.`                                                                             |
| `429`  | The session hit the expansion limit.                                                                                                                                                            |
| `502`  | The model request failed or its answer was not valid.                                                                                                                                           |
| `504`  | The model did not answer in time.                                                                                                                                                               |
| `500`  | Any other error. The body has no details.                                                                                                                                                       |

### What `/api/chat` answers

`POST /api/chat` takes
`{ sessionId, nodeIds, history, message }` and answers
`200 { reply }`. Like `/api/expand`, it answers `401` before it
reads the body, and RLS makes another user's session a `404`. It
writes one `chat_turns` row per turn and nothing to `nodes` or
`edges`. Each user gets 30 turns in a rolling hour across all
their sessions, then `429`. The message order, the instruction
text, the validation rules and every status code are in
`docs/chat-instruction.md`.
