import { notFound } from "next/navigation";
import { CurrentUser } from "../../current-user";
import { SessionGraph } from "../../session-graph";
import { PreferencesPanel } from "./preferences-panel";
import {
  getSession,
  getSessionGraph,
  listPreferences
} from "../../../lib/graph-data";

// a session id is a uuid, anything else is not found
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// shows one session's canvas, or a 404 if it isn't yours
export default async function SessionPage({ params }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  // null if missing, deleted, or someone else's
  const session = await getSession(id);
  if (!session) notFound();

  const [graph, preferences] = await Promise.all([
    getSessionGraph(session.id),
    listPreferences(session.id)
  ]);

  return (
    <main className="session-page">
      <div className="session-page__bar">
        <h1>{session.title ?? "Untitled session"}</h1>
        {/* a plain link, so the browser downloads the file */}
        <a
          href={`/sessions/${session.id}/export`}
          className="button button--sm"
          download>
          Export
        </a>
      </div>
      {/* key resets the canvas for a new session. The
          preferences and account details sit in the side panel,
          under the selection tools. */}
      <SessionGraph
        key={session.id}
        graph={graph}
        sessionId={session.id}>
        <PreferencesPanel
          sessionId={session.id}
          preferences={preferences}
        />
        <footer className="session-panel__footer">
          <CurrentUser />
        </footer>
      </SessionGraph>
    </main>
  );
}
