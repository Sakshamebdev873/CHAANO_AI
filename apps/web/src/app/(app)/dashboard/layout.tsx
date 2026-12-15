import { io } from "next/cache";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { SideNav, SideNavStatic, SideNewLead, SideUser } from "@/components/app-sidebar";
import { FractalGlass } from "@/components/fractal-glass";
import { glassFonts } from "@/components/glass-fonts";
import { LiveStatusProvider } from "@/components/live-status";
import { TopBar, TopBarStatic } from "@/components/top-bar";
import { getSessionUser } from "@/lib/session";
import "./dash.css";

/** Dark glass app shell for everything under /dashboard (layout B): sidebar on the left, top bar and the page on the right. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`dash ${glassFonts}`}>
      <div className="dash-bg" aria-hidden="true">
        <FractalGlass intensity={0.6} />
      </div>
      <LiveStatusProvider>
        <div className="app">
          <aside className="side" aria-label="Sidebar">
            {/* "/" has its own root layout; Link falls back to a full page load there. */}
            <Link href="/" className="side-logo">
              Chhaano
            </Link>
            <SideNewLead />
            <Suspense fallback={<SideNavStatic />}>
              <SideNav />
            </Suspense>
            <div className="side-foot">
              {/* Reads the session cookie, so it streams in behind a boundary. */}
              <Suspense fallback={<div className="side-user" aria-hidden="true" />}>
                <SignedInUser />
              </Suspense>
            </div>
          </aside>
          <div className="app-main">
            {/* Reads the pathname and ?q=, so it streams in behind a boundary. */}
            <Suspense fallback={<TopBarStatic />}>
              <TopBar />
            </Suspense>
            {children}
          </div>
        </div>
      </LiveStatusProvider>
    </div>
  );
}

async function SignedInUser() {
  await io(); // the token check reads the clock, so this renders per request, not into the static shell
  const user = await getSessionUser();
  return user ? <SideUser name={user.name} /> : null;
}
