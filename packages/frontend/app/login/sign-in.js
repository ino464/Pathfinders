"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../auth-provider";
import { AuthChoice } from "../auth-choice";

export function SignIn() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  if (loading || user) {
    return <p className="auth-card__loading">Loading…</p>;
  }

  return <AuthChoice />;
}
