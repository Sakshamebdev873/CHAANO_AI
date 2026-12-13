"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, initials } from "@/lib/api";

type Item = { href: string; label: string; icon: string; exact?: boolean; badge?: "queue" };

const WORK: Item[] = [
  { href: "/dashboard", label: "Overview", exact: true, icon: "M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z" },
  {
    href: "/dashboard/queue",
    label: "Call queue",
    badge: "queue",
    icon: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  },
  {
    href: "/dashboard/leads",
    label: "Leads",
    icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  },
  { href: "/dashboard/pipeline", label: "Pipeline", icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z" },
];

const SETUP: Item[] = [
  { href: "/dashboard/uploads", label: "Uploads", icon: "M12 16V4M7 9l5-5 5 5M4 20h16" },
  { href: "/dashboard/agent", label: "WhatsApp agent", icon: "M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12" },
  { href: "/dashboard/team", label: "Team & routing", icon: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 9a9 9 0 0 1-9 9" },
  { href: "/dashboard/settings", label: "Settings", icon: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" },
];

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const isOn = (path: string | null, item: Item) => (path ? (item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`)) : false);

/** Open escalations (rep hasn't called yet), polled so the badge stays honest on every page. */
function useQueueCount(): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      apiFetch<{ escalations: unknown[] }>("/api/admin/escalations", { cache: "no-store" }, "")
        .then((r) => {
          if (alive) setN(r.escalations.length);
        })
        .catch(() => undefined);
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return n;
}

function NavGroups({ path, queue }: { path: string | null; queue: number | null }) {
  const render = (items: Item[]) =>
    items.map((item) => (
      <Link key={item.href} href={item.href} className="side-link" aria-current={isOn(path, item) ? "page" : undefined}>
        <Icon d={item.icon} />
        <span>{item.label}</span>
        {item.badge === "queue" && queue ? (
          <span className="side-badge" aria-label={`${queue} waiting`}>
            {queue}
          </span>
        ) : null}
      </Link>
    ));
  return (
    <>
      <p className="side-label">Work</p>
      <nav aria-label="Work" className="side-nav">
        {render(WORK)}
      </nav>
      <p className="side-label">Setup</p>
      <nav aria-label="Setup" className="side-nav">
        {render(SETUP)}
      </nav>
    </>
  );
}

/** The sidebar's links with the current page marked. Needs the pathname, so it renders inside Suspense. */
export function SideNav() {
  const path = usePathname();
  const queue = useQueueCount();
  return <NavGroups path={path} queue={queue} />;
}

/** Same links, nothing marked: the fallback while the pathname streams in. */
export function SideNavStatic() {
  return <NavGroups path={null} queue={null} />;
}

/** Your name at the bottom of the sidebar. Clicking it opens the profile page. */
export function SideUser({ name }: { name: string }) {
  const path = usePathname();
  return (
    <Link href="/dashboard/profile" className="side-user" aria-current={path === "/dashboard/profile" ? "page" : undefined} aria-label={`Your profile: ${name}`}>
      <span className="side-avatar" aria-hidden="true">
        {initials(name)}
      </span>
      <span className="side-user-meta">
        <b>{name}</b>
        <span>View profile</span>
      </span>
      <Icon d="M9 6l6 6-6 6" size={16} />
    </Link>
  );
}

export function SideNewLead() {
  return (
    <Link href="/intake" className="side-new">
      <Icon d="M12 5v14M5 12h14" size={16} />
      <span className="side-new-text">New lead</span>
    </Link>
  );
}
