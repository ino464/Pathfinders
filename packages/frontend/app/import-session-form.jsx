"use client";

import { useActionState } from "react";

// the import box on the home page (us-11)
// action is the server action that reads the file, it gets the last
// result first and the form data second, and returns { error } when
// it turns the file down
export function ImportSessionForm({ action }) {
  const [state, formAction, isPending] = useActionState(
    action,
    null
  );

  return (
    <form action={formAction} className="home-start__form">
      <label htmlFor="session-file">Import a session</label>
      <input
        id="session-file"
        name="file"
        type="file"
        accept=".json,application/json"
        required
      />
      <button type="submit" disabled={isPending}>
        {isPending ? "Importing…" : "Import"}
      </button>
      {state?.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
