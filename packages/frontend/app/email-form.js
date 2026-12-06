"use client";

import { useState } from "react";

export function EmailForm({
  title,
  submitLabel,
  askEmail = true,
  askPassword = true,
  newPassword = false,
  onSubmit,
  children
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await onSubmit({ email, password });
      if (result) setMessage(result);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form className="email-form" onSubmit={handleSubmit}>
      <h2>{title}</h2>
      {askEmail && (
        <label className="field">
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
      )}
      {askPassword && (
        <label className="field">
          Password
          <input
            type="password"
            autoComplete={
              newPassword ? "new-password" : "current-password"
            }
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      )}
      {children}
      <button
        type="submit"
        className="button--primary button--block"
        disabled={busy}>
        {submitLabel}
      </button>
      {error && (
        <p role="alert" className="form-alert">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="form-status">
          {message}
        </p>
      )}
    </form>
  );
}
