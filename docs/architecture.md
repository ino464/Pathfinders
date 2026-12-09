# Architecture

Last updated: 2026-12-09

This page describes how the repository is organized and which
folder implements each part of the architecture. The server code
is described in more detail in
[backend-architecture.md](backend-architecture.md), and the data
model in [UML.md](UML.md).

## Monorepo structure

The repository is an npm workspaces monorepo. The root
`package.json` lists `packages/*` as workspaces and holds the
scripts that run in every workspace (`lint`, `test`, `format`).

```text
.
├── .github/workflows/ci-testing.yml   # CI: lint, format check, tests, build
├── docs/                              # Design documents (this folder)
├── packages/
│   └── frontend/                      # Workspace "frontend": the Next.js app
├── supabase/
│   ├── config.toml                    # Local Supabase stack settings
│   └── migrations/                    # Database schema, applied in order
├── package.json                       # Workspace root and shared scripts
└── .prettierrc                        # One Prettier style for the whole repo
```

There is one package, `packages/frontend`. The team decided in
#25 that Pathfinders has no separate backend service: the
browser code and the server code are both in the Next.js app,
and Supabase provides the database and authentication. The
workspace layout lets the team add a package later without a
change to the root scripts or to CI.

## Architecture layers and where they live

```text
Browser          app/ client components (React, React Flow)
   │
Server           app/ route handlers and server actions, proxy.js
   │
Domain logic     lib/ context assembly, expansion, chat, import, export
   │
Data access      lib/graph-data.js (the only module that queries the graph)
   │
Database         supabase/migrations (Postgres tables, RLS, functions)
```

| Layer             | Folder or file in `packages/frontend`                                                                                                         | What it does                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Pages and canvas  | `app/page.js`, `app/sessions/[id]/page.js`, `app/session-graph.jsx`, `app/session-composer.jsx`, `app/chat-panel.jsx`                         | Home page with the session list, and the session page with the React Flow canvas, the composer and the chat panel |
| Sign-in pages     | `app/login/`, `app/account/`, `app/set-password/`, `app/auth-provider.js`, `app/auth-choice.js`                                               | Guest, email and Google sign-in, the account page and password reset                                              |
| Route handlers    | `app/api/expand/route.js`, `app/api/chat/route.js`, `app/api/auth/merge/`, `app/auth/callback/route.js`, `app/sessions/[id]/export/route.js`  | HTTP endpoints for brainstorm, chat, the guest merge, the sign-in callback and export                             |
| Server actions    | `app/sessions/actions.js`, `app/sessions/[id]/node-actions.js`                                                                                | Create, rename, delete and import sessions; add, edit, flag and delete ideas; preferences                         |
| Session refresh   | `proxy.js`                                                                                                                                    | Refreshes the Supabase session on each request and sends signed-out visitors to the login page                    |
| Model calls       | `lib/groq.js`, `lib/expand.js`, `lib/chat.js`, `lib/context-assembly.js`                                                                      | Builds the context from the path to the root and the preferences, sends it to Groq, and checks the answer         |
| Canvas helpers    | `lib/graph-layout.js`, `lib/graph-highlight.js`, `lib/node-selection.js`, `lib/node-status.js`                                                | Layout with dagre, highlight of the selected path, the selection limit and the status values                      |
| Import and export | `lib/session-export.js`, `lib/session-import.js`, `lib/session-import-order.js`                                                               | Writes and reads the file format in [session-export-format.md](session-export-format.md)                          |
| Data access       | `lib/graph-data.js`                                                                                                                           | Every read and write of sessions, nodes, edges, preferences and chat turns                                        |
| Supabase clients  | `lib/supabase.js` (browser), `lib/supabase-server.js` (server), `lib/supabase-admin.js` (secret key, guest merge only), `lib/supabase-env.js` | One client for each place that talks to Supabase                                                                  |
| Guest merge       | `lib/guest-merge.js`, `lib/merge-cookie.js`                                                                                                   | Moves a guest's sessions into an account after sign-in                                                            |
| Database          | `supabase/migrations/` (repository root)                                                                                                      | Tables, row-level security policies, and the `add_children_to_parents` function                                   |

Modules that hold the API key or the secret key import
`server-only`, so the build fails if a client component imports
them.

## Tests

| Folder                       | Tool                          | What it covers                                                                                           |
| ---------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| `packages/frontend/test/`    | Vitest, React Testing Library | Unit tests for `lib/`, component tests for the canvas, the composer, the chat panel and the session list |
| `packages/frontend/ui-test/` | Playwright                    | System tests in a real browser: guest flow, sign-in, session lifecycle and the canvas                    |

CI runs the lint, the format check, the Vitest tests and the
build on each pull request and on each push to `main`. The
README section [Testing](../README.md#testing) describes how to
run each suite.
