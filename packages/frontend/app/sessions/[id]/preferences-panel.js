import {
  addPreferenceAction,
  removePreferenceAction
} from "../actions";

// lists a session's preferences in the order expansion uses
// them, with forms to add and remove them
export function PreferencesPanel({ sessionId, preferences }) {
  return (
    <section
      aria-labelledby="preferences-heading"
      className="preferences">
      <h2 id="preferences-heading">Preferences</h2>
      <p className="preferences__hint">
        Every expansion in this session follows these.
      </p>
      {preferences.length === 0 ? (
        <p role="status" className="preferences__hint">
          No preferences yet.
        </p>
      ) : (
        <ul className="preferences__list">
          {preferences.map((preference) => (
            <li
              key={preference.id}
              className="preferences__item">
              {preference.content}
              <form
                action={removePreferenceAction}
                className="preferences__remove">
                <input
                  type="hidden"
                  name="sessionId"
                  value={sessionId}
                />
                <input
                  type="hidden"
                  name="id"
                  value={preference.id}
                />
                <button
                  type="submit"
                  className="button--ghost button--sm">
                  Remove
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form
        action={addPreferenceAction}
        className="preferences__add">
        <input
          type="hidden"
          name="sessionId"
          value={sessionId}
        />
        <label htmlFor="preference">New preference</label>
        <input
          id="preference"
          name="content"
          required
          maxLength={200}
        />
        <button type="submit">Add</button>
      </form>
    </section>
  );
}
