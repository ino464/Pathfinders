import Link from "next/link";
import { HeaderNav } from "./header-nav";

export function SiteHeader({ title }) {
  return (
    <header className="site-header">
      <Link href="/" className="site-header__brand">
        Pathfinders
      </Link>
      {title && (
        <span
          className="site-header__title"
          data-testid="header-title">
          {title}
        </span>
      )}
      <HeaderNav />
    </header>
  );
}
