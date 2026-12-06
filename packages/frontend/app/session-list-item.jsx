"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DeleteSessionForm } from "./delete-session-form";

export function SessionListItem({
  session,
  renameAction,
  deleteAction
}) {
  const [isRenaming, setIsRenaming] = useState(false);
  const inputRef = useRef(null);
  const title = session.title ?? "Untitled session";

  useEffect(() => {
    if (!isRenaming) return;
    inputRef.current.focus();
    inputRef.current.select();
  }, [isRenaming]);

  async function rename(formData) {
    await renameAction(formData);
    setIsRenaming(false);
  }

  if (isRenaming) {
    return (
      <li className="session-list__item">
        <form action={rename} className="session-list__rename">
          <input type="hidden" name="id" value={session.id} />
          <input
            ref={inputRef}
            name="title"
            aria-label="New title"
            defaultValue={session.title ?? ""}
            required
            maxLength={60}
            onKeyDown={(event) => {
              if (event.key === "Escape") setIsRenaming(false);
            }}
          />
          <button
            type="submit"
            className="button--primary button--sm">
            Save
          </button>
          <button
            type="button"
            className="button--ghost button--sm"
            onClick={() => setIsRenaming(false)}>
            Cancel
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className="session-list__item">
      <Link
        href={`/sessions/${session.id}`}
        className="session-list__link">
        {title}
      </Link>
      <div className="session-list__actions">
        <button
          type="button"
          className="button--sm"
          onClick={() => setIsRenaming(true)}>
          Rename
        </button>
        <DeleteSessionForm
          id={session.id}
          title={title}
          action={deleteAction}
        />
      </div>
    </li>
  );
}
