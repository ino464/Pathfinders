# Session export format

The **Export** link on a session page downloads the session as
one JSON file (US-10, #74). This file is the specification for
that format. Import (US-11) reads files in this format, so build
import from this file and not from the exporter's source.

The exporter is `serializeSession` in
`packages/frontend/lib/session-export.js`. The route is
`GET /sessions/[id]/export`.

Import is `parseSessionFile` in
`packages/frontend/lib/session-import.js`, which checks a file,
and `importSession` in `packages/frontend/lib/graph-data.js`,
which writes it. The **Import a session** form on the home page
runs them.

## Example

A session with a root `a`, two children `b` and `c`, and a
merged idea `d` whose parents are `b` and `c`:

```json
{
  "format": "pathfinders-session",
  "version": 1,
  "exportedAt": "2026-11-11T12:00:00.000Z",
  "session": {
    "title": "Trip ideas",
    "rootNodeId": "0b6c…-a"
  },
  "nodes": [
    {
      "id": "0b6c…-a",
      "title": null,
      "content": "Plan a weekend trip",
      "status": "pending",
      "createdAt": "2026-11-01T10:00:00.123456+00:00"
    },
    {
      "id": "1d2e…-b",
      "title": "Coast",
      "content": "Go to the coast",
      "status": "accepted",
      "createdAt": "2026-11-01T10:01:00.000000+00:00"
    },
    {
      "id": "2f3a…-c",
      "title": "Mountains",
      "content": "Go to the mountains",
      "status": "rejected",
      "createdAt": "2026-11-01T10:01:00.000001+00:00"
    },
    {
      "id": "3a4b…-d",
      "title": "Coastal mountain town",
      "content": "A coastal mountain town",
      "status": "pending",
      "createdAt": "2026-11-01T10:02:00.000000+00:00"
    }
  ],
  "edges": [
    { "parentId": "0b6c…-a", "childId": "1d2e…-b" },
    { "parentId": "0b6c…-a", "childId": "2f3a…-c" },
    { "parentId": "1d2e…-b", "childId": "3a4b…-d" },
    { "parentId": "2f3a…-c", "childId": "3a4b…-d" }
  ],
  "preferences": [
    {
      "content": "Under $500",
      "createdAt": "2026-11-01T09:00:00.000000+00:00"
    }
  ]
}
```

The ids are shortened here. In a real file each id is a full
UUID.

## Top-level fields

| Field         | Type   | Meaning                                                                               |
| ------------- | ------ | ------------------------------------------------------------------------------------- |
| `format`      | string | Always `"pathfinders-session"`. Refuse a file with any other value.                   |
| `version`     | number | The format version. This file describes version `1`.                                  |
| `exportedAt`  | string | The time of the export, ISO 8601 in UTC, such as `2026-11-11T12:00:00.000Z`.          |
| `session`     | object | The session's own fields. See below.                                                  |
| `nodes`       | array  | Every live idea in the session. See below.                                            |
| `edges`       | array  | Every parent-to-child link between two live ideas. See below.                         |
| `preferences` | array  | The session's preferences, which context assembly adds to every expansion. See below. |

## `session`

| Field        | Type           | Meaning                                                                                     |
| ------------ | -------------- | ------------------------------------------------------------------------------------------- |
| `title`      | string or null | The session title. `null` means the session has no title; the app shows "Untitled session". |
| `rootNodeId` | string or null | The `id` of the root idea. `null` when the session has no root or the root was pruned.      |

When `rootNodeId` is not `null`, it is the `id` of one entry in
`nodes`.

## `nodes`

Each entry is one idea.

| Field       | Type           | Meaning                                                                                                                                               |
| ----------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | string         | The idea's UUID in the exporting database. It is unique in the file. Edges and `rootNodeId` refer to it.                                              |
| `title`     | string or null | The short name the canvas shows on the idea's card (#90). `null` for an idea without one, such as the root, an idea added by hand, or an edited idea. |
| `content`   | string         | The idea text. The app does not write empty text, but the database does not enforce it, so import must check it.                                      |
| `status`    | string         | `"pending"`, `"accepted"` or `"rejected"`. The canvas shows `accepted` as a liked flag and `rejected` as a disliked flag (#91).                       |
| `createdAt` | string         | When the idea was created, ISO 8601 with a UTC offset, as the database stores it.                                                                     |

The entries are in order of `createdAt`, then `id`. Context
assembly also orders ideas by creation time, so keep `createdAt`
when you import.

## `edges`

Each entry is one link from a parent idea to a child idea.

| Field      | Type   | Meaning                      |
| ---------- | ------ | ---------------------------- |
| `parentId` | string | The `id` of the parent idea. |
| `childId`  | string | The `id` of the child idea.  |

The entries are in order of `parentId`, then `childId`.

These rules hold for every exported file:

- Both ids of every edge are in `nodes`.
- An idea can have more than one parent. This is a merge: each
  parent has its own edge to the same child, as `d` shows in the
  example.
- The edges contain no loop. The app refuses an edge that would
  make one.

## `preferences`

Each entry is one preference.

| Field       | Type   | Meaning                                                                      |
| ----------- | ------ | ---------------------------------------------------------------------------- |
| `content`   | string | The preference text. As for an idea, import must check that it is not empty. |
| `createdAt` | string | When it was added, ISO 8601 with a UTC offset.                               |

The entries are in order of `createdAt`. The file does not
include preference ids, because nothing refers to a preference.

## What the file leaves out

- **Pruned ideas.** Pruning soft-deletes an idea and the
  descendants that have no other live parent. The file leaves
  out every soft-deleted idea and every edge that touches one,
  as the canvas does. A child that still has a live parent stays
  in the file, with only the edge from that live parent.
- **Positions.** The canvas computes the layout on every load
  (#70), so a stored position has no meaning.
- **Ownership and session ids.** The file holds no user id and
  no session id. Import creates a new session for the importing
  user.

## Notes for import

- The ids in the file are only references inside the file.
  Create new ids when you import, and map each old `id` to its
  new one before you write the edges.
- Check `format` and `version` first. Refuse a version that is
  higher than the one import supports.

## What import does

Import reads a file in this format and makes a new session for
the signed-in user. It never changes an existing session, so
importing the same file twice gives two sessions.

**Accepted version: 1.** Import reads version 1, with or without
`title` on the nodes. A missing `title`, or a blank one, becomes
`null`. A file with a higher version is refused.

Import refuses the whole file, with a message, when any of these
holds:

- The text is not JSON, `format` is not `"pathfinders-session"`,
  or `version` is missing or not a whole number of at least 1.
- `session`, `nodes`, `edges` or `preferences` is missing or has
  the wrong shape.
- A node has no id, repeats an earlier id, has empty text, has a
  `status` other than the three above, or has a `createdAt` that
  is not ISO 8601 with a UTC offset.
- An edge points at an id that is not in `nodes`, links an idea
  to itself, or repeats an earlier edge.
- The edges form a loop.
- `rootNodeId` is `null` or not in `nodes`, or the root has a
  parent.
- Some idea cannot be reached from the root. The app never
  writes one, and context assembly would take it for a second
  root.
- A preference has empty text or a bad `createdAt`.
- The file is larger than 500 KB.

What import keeps and what it does not:

- It keeps the text, title, status and parents of every idea,
  the session title, and the preferences.
- It writes the ideas one at a time, each after all its parents.
  Each idea gets a new `createdAt`. Oldest comes first among the
  ideas that are ready, so the original order holds as far as
  parents allow, but the times themselves do not.
- The database function that adds ideas cannot set a status, so
  import sets accepted and rejected ideas afterwards.
- Import writes in many steps. If one fails, it deletes the new
  session so no half-built session is left.

## Versions

| Version | Change                                                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------- |
| 1       | First version. `title` on each node was added before any import existed (#120), so the version did not change. |

Increase `version` for any change that an older import cannot
read, such as a new required field or a field with a new
meaning. Add each version to this table.
