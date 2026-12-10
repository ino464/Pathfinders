<div align="center">

# Pathfinders

### A canvas for branching ideas

A canvas where a single prompt branches into paths you can
follow, merge, and prune, so nothing gets lost in a chat log.

![Project Status](https://img.shields.io/badge/status-in%20development-yellow)
![Next.js](https://img.shields.io/badge/Next.js-black?logo=next.js)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Supabase](https://img.shields.io/badge/Supabase-181818?logo=supabase)
![Vercel](https://img.shields.io/badge/Vercel-black?logo=vercel)
![Course](https://img.shields.io/badge/Cal%20Poly-CSC%203100-154734)

</div>

---

## Quick Links

| Link                    | URL                                                                           |
| ----------------------- | ----------------------------------------------------------------------------- |
| Live app                | https://pathfinders-six.vercel.app                                            |
| Final presentation | https://canva.link/vhejs5upxj2ol6j                                            |
| Figma UI   | https://www.figma.com/design/zgO8ysGMhs7Lumws6jWTlF/Pathfinders-UI-Storyboard |
| Sprint board            | https://github.com/users/ino464/projects/1                                    |

## About Pathfinders

Traditional AI chats organize ideas in one long, linear
conversation. As conversations grow, useful ideas become buried,
abandoned branches are difficult to revisit, and users can lose
track of why they made certain decisions.

Pathfinders replaces the linear chat log with an interactive
visual canvas. A single prompt can branch into multiple
directions, allowing users to explore alternatives without
losing earlier ideas.

The application is useful for anyone, but specifically people
who struggle with brainstorming such as developing the next
Notion to someone choosing a birthday gift.

## Core Features

- Start a session from one opening idea, then brainstorm new
  ideas from any node with an AI model, with an optional
  instruction
- See the ideas as connected nodes on a canvas, each with a
  short title and a full description
- Select up to four nodes and brainstorm ideas that combine all
  of them
- Add your own idea under a node, edit the text of an idea, and
  delete a branch that is no longer useful
- Mark an idea as liked or disliked
- Set preferences, such as "keep it low budget", that every
  brainstorm in the session follows
- Chat with the AI about the selected nodes without changing the
  graph
- Save, reopen, rename and delete sessions
- Export a session as a JSON file, and import that file as a new
  session
- Use the app as a guest, or sign in with email or Google. Your
  guest sessions move into your account when you sign in.

## Example

A user could begin with the following prompt:

```text
An app for my CSC 3100 class
```

Pathfinders might generate several possible directions:

```text
├── Productivity tracker
├── Terminal for developers
├── Beginner-friendly context vault
└── Platform for learning how to code
```

Instead of choosing one direction and losing the others, the
user can select any branch, develop it further, and return to
the original alternatives later.

## Technology Stack

| Technology                           | Purpose                                                     |
| ------------------------------------ | ----------------------------------------------------------- |
| [Next.js](https://nextjs.org/)       | Full-stack application framework                            |
| [React](https://react.dev/)          | Component-based user interface                              |
| [React Flow](https://reactflow.dev/) | Interactive node and branching canvas                       |
| [Supabase](https://supabase.com/)    | PostgreSQL database, authentication, and row-level security |
| [Vercel](https://vercel.com/)        | Application deployment and hosting                          |
| Server-side LLM API                  | AI-powered branch generation                                |

## System Design

```text
Browser
  ├── React Flow canvas
  └── Supabase Auth ─────────► guest, email or Google sign-in, session cookie
        │
        ▼  requests carry the session cookie
Next.js server (route handlers, server actions)
  ├── Context assembly ──────► Groq LLM API
  └── Data access layer (lib/graph-data.js)
        │
        ▼
Supabase PostgreSQL ── RLS checks every row
```

Model requests are sent through the server so that the LLM API
key is never exposed to the browser.

Sign-in, and moving a guest's work into an account, are
described in [docs/auth.md](docs/auth.md).

Context assembly is kept separate from the visual canvas. This
allows the team to test and improve the information sent to the
model without rewriting the user interface.

## Sequence Diagrams

Pathfinders uses Supabase for authentication. These three
diagrams cover signing up, signing in, and making a request
while signed in.

---

#### Sign-up

Sign-up and sign-in are similar, so they are described together.

1. Sign-up by entering an email and password (you can also login
   with google)
2. This would call the signUp function
3. Supabase will then **hash the password**
4. Store the user and hashed password in supabase
5. Supabase generates a **JWT** (to keep you logged in if you
   exit the tab) and returns 200 to the frontend to notify the
   sign up was successful.

<details open>
<summary>Sign-up sequence diagram</summary>
<br>

<img src="docs/images/signup.png" alt="Sign-up sequence diagram" width="600">

</details>

---

#### Sign-in

Sign-in works the same way, except Supabase first looks up the
user and their hashed password in the database.

| Case                              | Supabase returns | JWT created? |
| --------------------------------- | ---------------- | ------------ |
| User found, password matches hash | `200`            | Yes          |
| User not found or wrong password  | `400`            | No           |

<details>
<summary>Sign-in sequence diagram</summary>
<br>

<img src="docs/images/signin.png" alt="Sign-in sequence diagram" width="600">

</details>

---

#### Backend Call

This diagram covers what happens when a signed-in user does
something that needs their data, such as opening a saved
session. This is where the **JWT** from sign-up or sign-in gets
used.

1. User opens a session (old or new)
2. Frontend sends a request to the Next.js server with JWT
   attached
3. Next.js checks if the cookie is valid
4. If not valid, user logs out and have to resign in
5. If its valid, server asks for users data (ie: pre-existing
   chats)
6. returns only the current users data to server
7. server returns 200 (success) and data

<details>
<summary>Backend call sequence diagram</summary>
<br>

<img src="docs/images/backendcall.png" alt="Backend call sequence diagram" width="600">

</details>

## Project Structure

```text
.
├── .github/workflows/        # CI: format, lint, test and build
├── docs/                     # Design notes, SRD, data model, QA pass
├── packages/
│   └── frontend/             # The Next.js app (npm workspace "frontend")
│       ├── app/              # Pages, components, route handlers, server actions
│       ├── lib/              # Data access, Supabase clients, Groq, context assembly
│       ├── test/             # Vitest unit and component tests
│       ├── ui-test/          # Playwright UI and system tests
│       ├── .env.example      # Environment variable names
│       └── package.json      # App dependencies and scripts
├── supabase/
│   ├── config.toml           # Local Supabase stack settings
│   └── migrations/           # Database schema, applied in order
├── CONTRIBUTING.md           # Workspace layout and test conventions
├── package.json              # Workspace root and shared scripts
└── README.md
```

There is no separate backend service. Server code runs inside
the Next.js app. [docs/architecture.md](docs/architecture.md)
describes the monorepo and which folder holds each module.
[docs/backend-architecture.md](docs/backend-architecture.md)
describes the server code in more detail.

## Documentation

The [docs](docs) folder holds the design documents.

| Document                                                    | Contents                                                          |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| [SRD.md](docs/SRD.md)                                       | Requirements: user stories, functional requirements, traceability |
| [architecture.md](docs/architecture.md)                     | Monorepo structure and where each module is implemented           |
| [backend-architecture.md](docs/backend-architecture.md)     | Server code, the data access layer, and the API status codes      |
| [UML.md](docs/UML.md)                                       | Class diagram of the data model, with the design decisions        |
| [auth.md](docs/auth.md)                                     | Guest, email and Google sign-in, and the guest merge              |
| [expansion-instruction.md](docs/expansion-instruction.md)   | The instruction sent to the model for a brainstorm                |
| [chat-instruction.md](docs/chat-instruction.md)             | The instruction sent to the model for chat                        |
| [context-assembly-cases.md](docs/context-assembly-cases.md) | Test cases for the context sent to the model                      |
| [session-export-format.md](docs/session-export-format.md)   | The export and import file format                                 |
| [qa-pass.md](docs/qa-pass.md)                               | Check of each functional requirement against the hosted app       |

The UI prototype and the sprint board are linked in
[Quick Links](#quick-links).

## Getting Started

### Prerequisites

Before running Pathfinders, install:

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 22 or newer
- npm

You will also need access to the team's hosted Supabase project
and LLM API provider. Development runs against the hosted
project, so Docker is not needed.

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/ino464/Pathfinders.git
   ```

2. Enter the project directory:

   ```bash
   cd Pathfinders
   ```

3. Install the dependencies:

   ```bash
   npm install
   ```

4. Create the frontend environment file:

   ```bash
   cp packages/frontend/.env.example packages/frontend/.env.local
   ```

5. Fill in `packages/frontend/.env.local` from the hosted
   project's dashboard. Set `NEXT_PUBLIC_SUPABASE_URL` to
   `https://<project-ref>.supabase.co`, and copy the publishable
   key as `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and the secret
   key as `SUPABASE_SECRET_KEY` from Project Settings, API Keys.
   Only the server uses the secret key, to move a guest's work
   into an account. Add the LLM key as `GROQ_API_KEY`.

6. Start the development server:

   ```bash
   npm run dev -w frontend
   ```

7. Open [http://localhost:3000](http://localhost:3000) in your
   browser. Without a session you are sent to `/login`. Sign in
   with your email and password, create an account, use Continue
   with Google, or continue as a guest, and you land on the home
   page at `/`. Enter an opening idea to start a session, or
   open a saved one.

Everything you create in development is stored in the hosted
database, which you can browse in the dashboard's Table Editor.

### Working with the database

The schema lives in `supabase/migrations` and is never edited
through the dashboard. When `supabase/migrations` changes, apply
the new migrations to the hosted project:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

The project ref is the id in the hosted project's dashboard URL.
You only need `login` and `link` once.

### Optional: local Supabase stack

To test a migration without touching the hosted database, you
can run a local copy of Supabase in
[Docker Desktop](https://www.docker.com/products/docker-desktop/):

1. Start Docker Desktop, then run `npx supabase start`. The
   first run downloads the images and applies every migration.
2. Run `npx supabase status` and put its API URL (such as
   `http://127.0.0.1:54321`), publishable key and secret key in
   `packages/frontend/.env.local` in place of the hosted values.
3. After pulling a change to `supabase/migrations`, run
   `npx supabase db reset`, which deletes local data. After a
   change to `supabase/config.toml`, run `npx supabase stop` and
   then `npx supabase start`.

For Google sign-in on the local stack, put the Google client
secret in `supabase/.env` as
`SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` and restart Supabase. See
[docs/auth.md](docs/auth.md#google). Local Supabase Studio runs
at [http://127.0.0.1:54323](http://127.0.0.1:54323).

Switch `.env.local` back to the hosted values when you are done.

## Environment Configuration

The app reads these variables from
`packages/frontend/.env.local`. `packages/frontend/.env.example`
lists the same names with empty values.

| Variable                               | Used by         | Purpose                                                 |
| -------------------------------------- | --------------- | ------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Browser, server | Supabase project URL                                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser, server | Supabase publishable key                                |
| `SUPABASE_SECRET_KEY`                  | Server only     | Moves a guest's sessions into an account; test teardown |
| `GROQ_API_KEY`                         | Server only     | Brainstorm and chat requests to the model               |

Without `GROQ_API_KEY`, Brainstorm and chat fail. Without
`SUPABASE_SECRET_KEY`, a guest's work does not move into an
account at sign-in, and the Playwright tests cannot run.

Do not commit `packages/frontend/.env.local` or any real API
keys to the repository.

The LLM API key and `SUPABASE_SECRET_KEY` must only be accessed
through server-side code. They should never be included in a
client component or sent to the browser.

## Development Commands

| Command                       | Description                     |
| ----------------------------- | ------------------------------- |
| `npm run dev -w frontend`     | Starts the development server   |
| `npm test`                    | Runs the Vitest suite           |
| `npm run test:ui -w frontend` | Runs the Playwright UI tests    |
| `npm run build -w frontend`   | Creates a production build      |
| `npm run lint`                | Runs ESLint and Prettier checks |
| `npm run format:check`        | Checks code formatting          |
| `npm run format`              | Fixes code formatting           |
| `npx supabase db push`        | Applies migrations to hosted    |
| `npx supabase start`          | Starts the optional local stack |
| `npx supabase stop`           | Stops the optional local stack  |
| `npx supabase db reset`       | Rebuilds the local database     |

## Testing

Run `npm install` at the repository root to install
dependencies. The test levels are:

- **Unit:** Vitest tests individual functions and routes, using
  fakes to isolate dependencies. Tests are in
  `packages/frontend/test/`.
- **Component:** Vitest, React Testing Library and jsdom test
  React components and hooks in `packages/frontend/test/`.
- **System:** Playwright exercises the app across the browser,
  server and hosted Supabase in `packages/frontend/ui-test/`.
  The guest flow creates and reopens a session; the signed-in
  flow creates, renames and deletes one.
- **UI:** Playwright tests browser interactions such as email
  sign-in and error messages in `packages/frontend/ui-test/`.

Run unit and component tests from the repository root:

```bash
npm test
```

The browser tests read these hosted Supabase values from
`packages/frontend/.env.local`:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`

They need Node 22 or newer. Install Chromium once, then run the
UI and system tests:

```bash
npx -w frontend playwright install chromium
npm run test:ui -w frontend
```

Playwright starts the dev server on port 3100 by itself. Setup
creates a throwaway email account with one session, and teardown
deletes it and the guest users recorded by the tests, along with
their sessions. The guest system test also expands an idea when
`GROQ_API_KEY` is set; without it, that step is skipped. Vitest
uses test data and fakes for external services.

Playwright does not run in CI, and Google sign-in is not tested.
Future work includes covering Google sign-in and running the
browser suite in CI against an isolated test project.

### Test-driven development: confirming a session delete

**Requirement (#123).** On the home page, one click on
**Delete** removed a session and all its ideas, with no question
and no undo. The delete must ask first and name the session.
**Cancel** keeps the session, and **OK** deletes it.

The commits on the branch show each step of the cycle:

| Step     | Commit    | What happened                                                                     |
| -------- | --------- | --------------------------------------------------------------------------------- |
| Prepare  | `4df6552` | Move the Delete form into `app/delete-session-form.jsx`. No change in behavior.   |
| Red      | `65232e1` | Add `test/delete-session-form.test.jsx`. Two of its three tests fail.             |
| Green    | `4325d2c` | Add the confirmation. All three tests pass.                                       |
| Refactor | —         | None needed after green. The preparatory move came before the test.               |
| System   | `9b12387` | The session lifecycle test now checks that Cancel keeps and OK deletes a session. |

**Initial failing test.** Against the form without a
confirmation, Vitest reported:

```text
× asks before deleting and names the session
  AssertionError: expected "bound " to be called 1 times, but got 0 times
× Cancel keeps the session
  AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times
✓ OK deletes the session
```

The third test passed from the start. It shows that the test
submits the form the same way the page does.

**Production change.** `DeleteSessionForm` handles the form's
submit event. It calls `window.confirm` with the session title,
and calls `event.preventDefault()` when the answer is Cancel, so
the server action does not run. The home page passes the title
to the form.

### Test-driven development: tracking test guests

Guest users made by browser tests must be recorded for teardown.
We first added a test for a guest notice without a user ID: it
expected `recordGuest` to report an error, but failed because
the function returned successfully. We then changed
`recordGuest` to throw when it cannot find the ID, and the test
passed. The change also removed the conditional around the file
write; no further refactoring was needed. The error alerts us
that the guest may need manual cleanup.

## Continuous Integration

GitHub Actions runs `.github/workflows/ci-testing.yml` on every
pull request and every push to `main`. On Ubuntu with Node 22,
the workflow:

1. Installs the locked dependencies with `npm ci`.
2. Runs `npm run lint`: ESLint, then the Prettier check.
3. Runs `npm test`: the Vitest suite. Supabase and Groq are
   replaced by fakes, so CI needs no database and no API keys.
4. Runs `npm run build`: the production Next.js build.

A failed step fails the check on the pull request. The
Playwright tests need hosted Supabase, so they do not run in CI.

## Continuous Deployment

Vercel hosts the app at
[pathfinders-six.vercel.app](https://pathfinders-six.vercel.app).
The Vercel project is connected to this repository through
Vercel's GitHub integration:

- Every push to `main`, including a merged pull request, deploys
  to production.
- Every pull request gets a preview deployment, and its link
  shows on the pull request.

Vercel runs `npm install` and the frontend build itself. It
reads these environment variables from the Vercel project
settings, not from the repository:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `GROQ_API_KEY`

Database migrations are not part of the deployment. Apply a new
migration to the hosted project with `npx supabase db push`
before or with the merge that needs it (see
[Working with the database](#working-with-the-database)).

## Project Status

Pathfinders is in **Sprint 5**, the last sprint. The app is
deployed at
[pathfinders-six.vercel.app](https://pathfinders-six.vercel.app).

Every feature in [Core Features](#core-features) is built and
deployed. [docs/qa-pass.md](docs/qa-pass.md) records a check of
each functional requirement in the SRD against the hosted app.

The sprint backlog and open defects are in the
[issue tracker](https://github.com/ino464/Pathfinders/issues).

## Risks and Mitigations

| Risk                                                                   | Mitigation                                                                                                  |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Model usage could become expensive or be abused on a public deployment | Set an account spending limit and rate-limit each session                                                   |
| Branch quality depends on the context sent to the model                | Implement context assembly as an independently testable pure function                                       |
| The visual canvas may be difficult to implement                        | Use React Flow, and compute the layout with dagre instead of storing positions                              |
| Other branching chat applications already exist                        | Focus on the graph, branch history, and revisiting decisions rather than recreating a normal chat interface |

## Team

| Team Member    | Role          |
| -------------- | ------------- |
| Cole Edmonston | Lead Engineer |
| Ethan Ikenaga  | Product Owner |
| Jonah Depaz    | Scrum Master  |
| Tyler Kim      | Tester        |

## Contributing

1. Create a branch for your assigned issue.
2. Make and test your changes locally.
3. Run the linting and formatting checks.
4. Push the branch to GitHub.
5. Open a pull request.
6. Request a review from another team member.

Before opening a pull request, make sure:

- The application runs locally
- No API keys or `.env.local` files are included
- ESLint and Prettier checks pass
- The pull request clearly explains the changes

## Academic Context

Pathfinders is being developed for **CSC 3100: Software
Engineering** at California Polytechnic State University, San
Luis Obispo.

---

<div align="center">

Developed by the Pathfinders team.

</div>
