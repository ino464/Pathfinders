"use client";

import Link from "next/link";
import { useAuth } from "./auth-provider";

export function HeaderNav() {
  const { user } = useAuth();

  if (!user) return null;

  return (
    <nav aria-label="Main" className="site-header__nav">
      <Link href="/">All sessions</Link>
      {user.is_anonymous ? (
        <Link href="/login" className="site-header__login">
          Log in
        </Link>
      ) : (
        <Link href="/account">Account</Link>
      )}
    </nav>
  );
}
