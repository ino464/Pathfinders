import Link from "next/link";
import { CurrentUser } from "./current-user";
import { DeleteSessionForm } from "./delete-session-form";
import { ImportSessionForm } from "./import-session-form";
import { listSessions } from "../lib/graph-data";
import {
  createSessionAction,
  deleteSessionAction,
  importSessionAction,
  renameSessionAction
} from "./sessions/actions";

export default async function Home() {
  const sessions = await listSessions();

  return (
    <main className="page">
      <h1>Your sessions</h1>
      <form
        action={createSessionAction}
        className="page__actions">
        <label htmlFor="idea">Opening idea</label>
        <input id="idea" name="idea" required maxLength={500} />
        <button type="submit">Start brainstorming</button>
      </form>
      <ImportSessionForm action={importSessionAction} />

      {sessions.length === 0 ? (
        <p role="status">
          No brainstorming session yet. Create one to start
          expanding ideas.
        </p>
      ) : (
        <ul className="page__section">
          {sessions.map((session) => (
            <li key={session.id}>
              <Link href={`/sessions/${session.id}`}>
                {session.title ?? "Untitled session"}
              </Link>
              <form action={renameSessionAction}>
                <input
                  type="hidden"
                  name="id"
                  value={session.id}
                />
                <input
                  name="title"
                  aria-label="New title"
                  defaultValue={session.title ?? ""}
                  required
                  maxLength={60}
                />
                <button type="submit">Rename</button>
              </form>
              <DeleteSessionForm
                id={session.id}
                title={session.title ?? "Untitled session"}
                action={deleteSessionAction}
              />
            </li>
          ))}
        </ul>
      )}
      <footer className="page__footer">
        <CurrentUser />
      </footer>
    </main>
  );
}
