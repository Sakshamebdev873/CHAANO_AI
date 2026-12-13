import { io } from "next/cache";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { FractalGlass } from "@/components/fractal-glass";
import { glassFonts } from "@/components/glass-fonts";
import { getSessionUser } from "@/lib/session";
import { logout } from "../(auth)/actions";
import "./dash.css";

/** Dark fractal glass frame for /dashboard and the lead pages under it. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`dash ${glassFonts}`}>
      <div className="dash-bg" aria-hidden="true">
        <FractalGlass intensity={0.6} />
      </div>
      <header className="dash-top">
        <div className="dash-wrap dash-top-in">
          {/* "/" has its own root layout; Link falls back to a full page load there. */}
          <Link href="/" className="dash-logo">
            Chhaano
          </Link>
          <nav aria-label="Main" className="dash-nav">
            <Link href="/intake">Add a lead</Link>
            <Link href="/dashboard" className="on">
              Dashboard
            </Link>
          </nav>
          <div className="dash-user">
            {/* Reads the session cookie, so it streams in behind a boundary. */}
            <Suspense fallback={null}>
              <SignedInAs />
            </Suspense>
            <form action={logout}>
              <button type="submit" className="dash-ghost">
                Log out
              </button>
            </form>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}

async function SignedInAs() {
  await io(); // the token check reads the clock, so this renders per request, not into the static shell
  const user = await getSessionUser();
  return user ? <span className="dash-who">Logged in as {user.name}</span> : null;
}
