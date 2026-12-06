import { CurrentUser } from "./current-user";
import { ImportSessionForm } from "./import-session-form";
import { SessionListItem } from "./session-list-item";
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
            <SessionListItem
              key={session.id}
              session={session}
              renameAction={renameSessionAction}
              deleteAction={deleteSessionAction}
            />
          ))}
        </ul>
      )}
      <footer className="page__footer">
        <CurrentUser />
      </footer>
    </main>
  );
}
