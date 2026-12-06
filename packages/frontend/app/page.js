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
      <div className="home-start">
        <form
          action={createSessionAction}
          className="home-start__form">
          <label htmlFor="idea">Opening idea</label>
          <input
            id="idea"
            name="idea"
            required
            maxLength={500}
          />
          <button type="submit" className="button--primary">
            Start brainstorming
          </button>
        </form>
        <ImportSessionForm action={importSessionAction} />
      </div>

      {sessions.length === 0 ? (
        <p role="status" className="empty-state">
          No brainstorming session yet. Create one to start
          expanding ideas.
        </p>
      ) : (
        <ul className="page__section session-list">
          {sessions.map((session) => (
            <li key={session.id} className="session-list__item">
              <Link
                href={`/sessions/${session.id}`}
                className="session-list__link">
                {session.title ?? "Untitled session"}
              </Link>
              <form
                action={renameSessionAction}
                className="session-list__rename">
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
                <button type="submit" className="button--sm">
                  Rename
                </button>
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
