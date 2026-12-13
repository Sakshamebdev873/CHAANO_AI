"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/intake", "Add a lead"],
  ["/dashboard", "Dashboard"],
] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-6 text-sm">
      {LINKS.map(([href, label]) => {
        const current = path === href || path.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={current ? "page" : undefined} className={current ? "text-ink" : "text-soft hover:text-ink"}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Same links without the current-page mark: the fallback while the pathname streams in (dynamic routes). */
export function NavLinksStatic() {
  return (
    <nav aria-label="Main" className="flex gap-6 text-sm">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className="text-soft hover:text-ink">
          {label}
        </Link>
      ))}
    </nav>
  );
}
