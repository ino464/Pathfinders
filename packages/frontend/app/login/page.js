import { BrandMark } from "../brand-mark";
import { SignIn } from "./sign-in";

export default async function LoginPage({ searchParams }) {
  const { auth_error: authError } = await searchParams;

  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-card__header">
          <h1 className="auth-card__brand">
            <BrandMark />
            Pathfinders
          </h1>
          <p className="auth-card__tagline">
            A canvas for branching ideas.
          </p>
        </div>
        {authError && (
          <p role="alert" className="form-alert">
            Sign-in failed: {authError}
          </p>
        )}
        <SignIn />
      </div>
    </main>
  );
}
