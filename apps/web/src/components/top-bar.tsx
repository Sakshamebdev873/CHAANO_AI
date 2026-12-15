"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Fragment } from "react";
import { Icon } from "./app-sidebar";
import { useLiveStatus } from "./live-status";

type Crumb = [label: string, href?: string];

const PAGES: [prefix: string, crumbs: Crumb[]][] = [
  ["/dashboard/queue", [["Work"], ["Call queue"]]],
  ["/dashboard/leads/", [["Work"], ["Leads", "/dashboard/leads"], ["Lead"]]],
  ["/dashboard/leads", [["Work"], ["Leads"]]],
  ["/dashboard/pipeline", [["Work"], ["Pipeline"]]],
  ["/dashboard/uploads", [["Setup"], ["Uploads"]]],
  ["/dashboard/agent", [["Setup"], ["WhatsApp agent"]]],
  ["/dashboard/team", [["Setup"], ["Team & routing"]]],
  ["/dashboard/settings", [["Setup"], ["Settings"]]],
  ["/dashboard/profile", [["Setup"], ["Settings", "/dashboard/settings"], ["Your profile"]]],
  ["/intake", [["Work"], ["New lead"]]],
  ["/dashboard", [["Work"], ["Overview"]]],
];

const crumbsFor = (path: string): Crumb[] =>
  PAGES.find(([p]) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)))?.[1] ?? [["Chhaano"]];

/** Breadcrumb, a lead search that opens the Leads table, and whether the API is answering. */
export function TopBar() {
  const path = usePathname() ?? "/dashboard";
  const params = useSearchParams();
  const router = useRouter();
  const crumbs = crumbsFor(path);
  const q = path === "/dashboard/leads" ? (params.get("q") ?? "") : "";

  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    router.push(text ? `/dashboard/leads?q=${encodeURIComponent(text)}` : "/dashboard/leads");
  };

  return (
    <TopBarFrame crumbs={crumbs}>
      <form role="search" className="top-search" onSubmit={search}>
        <Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" size={15} />
        <label htmlFor="top-q" className="sr-only">
          Search leads
        </label>
        <input id="top-q" key={q} name="q" type="search" defaultValue={q} placeholder="Search name, number or project" autoComplete="off" />
      </form>
      <LivePill />
    </TopBarFrame>
  );
}

/** Same bar before the pathname and query stream in. */
export function TopBarStatic() {
  return (
    <TopBarFrame crumbs={[["Chhaano"]]}>
      <div className="top-search" aria-hidden="true" />
      <LivePill />
    </TopBarFrame>
  );
}

function TopBarFrame({ crumbs, children }: { crumbs: Crumb[]; children: React.ReactNode }) {
  return (
    <header className="top">
      <nav aria-label="Breadcrumb" className="top-crumbs">
        {crumbs.map(([label, href], i) => (
          <Fragment key={label}>
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {href ? <Link href={href}>{label}</Link> : <span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{label}</span>}
          </Fragment>
        ))}
      </nav>
      {children}
    </header>
  );
}

function LivePill() {
  const { ok } = useLiveStatus();
  if (ok === false)
    return (
      <span className="dash-live" data-off="" role="status">
        API down
      </span>
    );
  return (
    <span className="dash-live" data-off={ok === null ? "" : undefined} role="status">
      {ok === null ? "Connecting" : "Live"}
    </span>
  );
}
