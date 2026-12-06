import { SetPasswordForm } from "./set-password-form";

export default function SetPasswordPage() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <h1 className="auth-card__title">
          Reset your password
        </h1>
        <SetPasswordForm />
      </div>
    </main>
  );
}
