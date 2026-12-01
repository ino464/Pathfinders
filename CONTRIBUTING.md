# Contributing

Thank you for contributing to this project! This file is meant
to describe the structure and the tools used within this
project.

## Project structure

This repository uses an npm workspace monorepo:

- `packages/frontend` contains the Next.js app, including its
  server code

Install all dependencies from the repository root:

```bash
npm install
```

## Environment setup

Copy `packages/frontend/.env.example` to
`packages/frontend/.env.local` and fill in all four variables:

- `NEXT_PUBLIC_SUPABASE_URL`: the project URL, from the Supabase
  Dashboard.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the publishable key,
  from Project Settings, API Keys.
- `SUPABASE_SECRET_KEY`: the secret key, from the same page. The
  server uses it to move a guest's work into an account, and the
  Playwright tests use it to clean up.
- `GROQ_API_KEY`: the Groq key. Brainstorm and chat need it.

Without the last two, guest merge and Brainstorm fail. Do not
commit `.env.local`, and do not use the secret key in a client
component. The README section "Getting Started" has the full
setup, including the optional local Supabase stack.

## Component tests

Tests live in `packages/frontend/test` and run in node. To test
a React component, name the file `*.test.jsx` and put this
comment on its first line, so that only that file gets a DOM:

```js
// @vitest-environment jsdom
```

Render the component with React Testing Library and call
`afterEach(cleanup)`, because vitest globals are off. Assert on
what the user sees, such as a role or a label.
`test/email-form.test.jsx` is an example.

Run all tests from the repository root:

```bash
npm test
```

Run one file from `packages/frontend`:

```bash
npx vitest run test/email-form.test.jsx
```

## Browser tests

The Playwright UI and system tests live in
`packages/frontend/ui-test`. They need Node 22 or newer and the
hosted Supabase values in `.env.local`. Install Chromium once,
then run them from the repository root:

```bash
npx -w frontend playwright install chromium
npm run test:ui -w frontend
```

The README section "Testing" describes what they create and
delete.
