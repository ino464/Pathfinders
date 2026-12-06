"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../auth-provider";
import { AuthChoice } from "../auth-choice";

export function SignIn() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [arrivedAsGuest, setArrivedAsGuest] = useState(null);

  if (!loading && arrivedAsGuest === null) {
    setArrivedAsGuest(Boolean(user?.is_anonymous));
  }

  const isGuestSigningIn =
    arrivedAsGuest === true && Boolean(user?.is_anonymous);
  const shouldLeave = Boolean(user) && !isGuestSigningIn;

  useEffect(() => {
    if (shouldLeave) router.replace("/");
  }, [shouldLeave, router]);

  if (loading || arrivedAsGuest === null || shouldLeave) {
    return <p className="auth-card__loading">Loading…</p>;
  }

  if (isGuestSigningIn) {
    return (
      <>
        <AuthChoice allowGuest={false} />
        <Link href="/" className="auth-card__back">
          Back to your sessions
        </Link>
      </>
    );
  }

  return <AuthChoice />;
}
