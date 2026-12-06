# Authentication

This file explains how people sign in to Pathfinders: as a
guest, with email and a password, or with Google, and how a
guest's work moves into an account when they sign in.

## The first visit

Sign-in lives on its own page, `/login`
(`packages/frontend/app/login/`). A visitor without a session
cookie who opens any other page is sent there, and sees one
sign-in card (`packages/frontend/app/auth-choice.js`):

- an **Email** and **Password** form with a **Sign in** button
  and a **Forgot password?** link
- **Continue with Google**
- **Continue as guest**
- **Create an account**, which swaps the form for the sign-up
  form. That form links back with **Sign in**.

Once they sign in, they land on the app at `/`.

Returning visitors signed in to an account skip the choice:
opening `/login` sends them straight to `/`. A guest can still
open `/login`, from the **Log in** link the header shows them in
place of **Account**. The card then leaves out "Continue as
guest" and links back to their sessions. `@supabase/ssr` keeps
the session in a cookie, and `packages/frontend/proxy.js` checks
it on every page request with `getClaims()`, which verifies the
token and refreshes it when it expires. The proxy makes both
redirects and leaves `/auth/callback` and `/api/*` alone.
Signing out also returns the person to `/login`.
`packages/frontend/app/auth-provider.js` holds the signed-in
user and exposes every sign-in action to the rest of the app
through `useAuth()`.

## Guests

"Continue as guest" calls `signInAnonymously()`. Supabase
creates a real row in `auth.users` with `is_anonymous` set to
true, and the guest gets the `authenticated` role, so the
row-level security policies treat them like any other user: they
can only reach their own sessions and the nodes, edges and
preferences inside them.

Supabase limits anonymous sign-ins per IP address, which is why
the call happens in the browser rather than on the server, where
every visitor would share a single IP. Anonymous sign-ins are
enabled in `supabase/config.toml` for the local stack and under
Authentication, Sign In / Providers in the hosted dashboard.

A guest has no email or password, so if they lose their cookie
they cannot get back in. For that reason guests get no sign out
button. They get "Save your work to an account" on `/` and on
`/account` instead. It opens the create-account form, which also
offers Google and a link to sign in to an existing account.

## Email and password

- **Create an account** calls `signUp`. With email confirmation
  off, as it is on the hosted project and in the local stack
  (`enable_confirmations = false`), the person is signed in
  straight away. With it on, Supabase emails a link and the
  person is signed in when they open it.
- **Sign in** calls `signInWithPassword`.

## Forgot password

"Forgot password?" under the password field calls
`resetPasswordForEmail`. Supabase emails a link that goes
through `/auth/callback` to `/set-password`
(`packages/frontend/app/set-password/`), where the person
chooses a new password with `updateUser({ password })`. Against
the hosted project the email goes to the real inbox. With the
optional local stack it can be read at http://127.0.0.1:54324.

The link only works in the browser that asked for it, because
`@supabase/ssr` keeps a PKCE code verifier in that browser's
cookies. Opened anywhere else, the page says the link has
expired and offers a new one. A guest who resets the password of
an existing account gets the same merge as signing in.

## Google

**Continue with Google** calls `signInWithOAuth`. The browser
goes to Google, then to Supabase, then back to
`packages/frontend/app/auth/callback/route.js`, which exchanges
the code for a session cookie and sends the person to `/`. If
sign-in fails, it sends them back to `/login` with the error.
The same route handles links from Supabase emails.

Setting it up:

1. In Google Cloud Console, create an OAuth client of type "Web
   application" and add these authorized redirect URIs:
   - `http://127.0.0.1:54321/auth/v1/callback` for the local
     stack
   - `https://<project-ref>.supabase.co/auth/v1/callback` for
     the hosted project
2. **Local stack:** the client id is in `[auth.external.google]`
   in `supabase/config.toml`. Put the client secret in
   `supabase/.env` as `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`.
   That file is gitignored. Then run `npx supabase stop` and
   `npx supabase start`.
3. **Hosted:** enable Google under Authentication, Sign In /
   Providers with the same client id and secret.

Supabase only redirects to addresses on its allow list. Locally
that's `additional_redirect_urls` in `config.toml`, which covers
`http://localhost:3000/**` and `http://127.0.0.1:3000/**`. For
the hosted project, add the same addresses and the deployed site
under Authentication, URL Configuration.

## The account page

`/account` (`packages/frontend/app/account/`) shows who is
signed in and how. The header links to it on the home page and
each session page. A guest sees **Log in** there instead, but
can still open `/account`.

- **Signed in as** shows the email, or "Guest".
- **Sign-in methods** lists the providers in `user.identities`:
  "Email and password", "Google", or both. A guest has no
  identities, so the page says their work is saved only in this
  browser.
- An account gets **Sign out**. A guest gets "Save your work to
  an account" instead, for the reason in the Guests section.

A guest upgrades by signing in or creating an account through
that button or the header's **Log in** link. There is no
separate upgrade path: the app does not call
`updateUser({ email })` or `linkIdentity` on the guest. The
guest's sessions move to the account, as the next section
describes.

## Moving a guest's work into an account

When a guest signs in or creates an account, by any method,
their sessions move into that account and the guest user is
deleted. New and existing accounts go through the same steps.

Ownership is stored in one place, `sessions.user_id`. Nodes,
edges and preferences reach their owner through their session,
so moving the sessions moves everything.

The hard part is proving that the person owns both users.
Row-level security only lets a user touch their own rows, so the
browser cannot move rows between users. The server must also
never trust a guest id that the browser simply sends, or anyone
could claim someone else's sessions. So the merge runs on the
server (`packages/frontend/lib/guest-merge.js`):

1. Before signing in, the browser refreshes the guest's session
   and calls `POST /api/auth/merge/start`. The server checks the
   cookie belongs to a guest and saves the guest's id, the time,
   and a signature in an httpOnly cookie, `pf_merge_from`, which
   lasts a day (`packages/frontend/lib/merge-cookie.js`).
2. The person signs in or creates an account. The session cookie
   now holds the account.
3. The merge is finished by `POST /api/auth/merge/finish`
   (email), or by the callback route (Google, and email links
   when confirmation is on). The server checks the signature and
   the age, then looks the guest up with
   `auth.admin.getUserById`. It then moves the guest's sessions
   to the account and deletes the guest.

The signature is an HMAC-SHA256 of the id and time, keyed with
`SUPABASE_SECRET_KEY`. A browser can send any cookie it likes,
and the guest id is shown on the home page, so an unsigned id
would let anyone claim another guest's sessions. A changed id or
time fails the check. The cookie used to hold the guest's access
token instead, which expired after an hour, so a slow Google
sign-in or confirmation email lost the guest's work (#109).

A confirmation link has to be opened in the same browser, since
that is where the cookie lives. The sign-up message tells guests
so. After an email sign-in or sign-up the browser refreshes the
page, so the moved sessions show up straight away.

The refresh happens in the browser on purpose. Supabase rotates
refresh tokens, so if the server refreshed instead, the browser
would be left holding a revoked token. If sign-in then failed,
the browser's next refresh would end the guest's session and
lose their work.

The sessions move before the guest is deleted. Deleting first
would remove the sessions through `on delete cascade`. If the
delete fails, an empty guest user is left behind, which is
harmless.

If the merge fails, the page shows a notice
(`packages/frontend/app/merge-notice.js`) with **Try again** and
**Dismiss**. The server keeps `pf_merge_from` until the sessions
have moved, so a retry can finish the job. It's only cleared
early when the merge can never work: the signature is wrong, the
cookie is more than a day old, or the guest no longer exists.
Each of those shows its own message.

### The secret key

The merge is the only code that uses the Supabase secret key,
which skips row-level security. It also signs the merge cookie.
It's read from `SUPABASE_SECRET_KEY` in
`packages/frontend/.env.local`, never from a `NEXT_PUBLIC_`
variable, and only `packages/frontend/lib/supabase-admin.js`
creates a client with it. That file imports `server-only`, so a
browser file that imports it fails the build. Everything else,
including the data access layer, still acts as the signed-in
user.

## Still open

Guests who never sign in and lose their cookie, by clearing
browser data or switching devices, cannot get their sessions
back. Those users accumulate in `auth.users`. A scheduled job
could delete old anonymous users later, and the
`on delete cascade` on `sessions.user_id` would remove their
sessions and everything inside them at the same time.
