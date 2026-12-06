"use client";

import { useActionState, useRef } from "react";

// the import box on the home page (us-11)
// action is the server action that reads the file, it gets the last
// result first and the form data second, and returns { error } when
// it turns the file down. The file box is hidden: Import opens the
// file picker and the form sends as soon as a file is chosen.
export function ImportSessionForm({ action }) {
  const [state, formAction, isPending] = useActionState(
    action,
    null
  );
  const formRef = useRef(null);
  const fileRef = useRef(null);

  function openPicker() {
    fileRef.current.value = "";
    fileRef.current.click();
  }

  function importChosenFile() {
    if (fileRef.current.files.length > 0) {
      formRef.current.requestSubmit();
    }
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className="home-start__form home-start__form--import">
      <label htmlFor="session-file">Import a session</label>
      <input
        ref={fileRef}
        id="session-file"
        name="file"
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={importChosenFile}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={isPending}>
        {isPending ? "Importing…" : "Import"}
      </button>
      {state?.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
