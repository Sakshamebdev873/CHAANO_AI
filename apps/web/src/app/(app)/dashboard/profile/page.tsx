import type { UserProfile } from "@chhaano/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { initials } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";
import { logout } from "../../(auth)/actions";
import { NameForm, PasswordForm } from "./profile-forms";

export const metadata: Metadata = { title: "Your profile | Chhaano" };

const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });

// Opened from your name at the bottom of the sidebar.
export default function ProfilePage() {
  return (
    <main className="dash-page">
      <Suspense fallback={<p className="text-faint">Loading your profile…</p>}>
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const me = await requireSession();
  const user = await serverApi<{ user: UserProfile }>(`/api/auth/users/${encodeURIComponent(me.id)}`)
    .then((r) => r.user)
    .catch(() => null);
  const name = user?.name ?? me.name;

  return (
    <>
      <div className="dash-head dash-in">
        <div className="flex items-center gap-5">
          <span className="grid h-20 w-20 flex-none place-items-center rounded-full bg-ink font-display text-3xl text-paper" aria-hidden>
            {initials(name)}
          </span>
          <div>
            <p className="dash-kicker">Your profile</p>
            <h1 className="dash-h1">{name}</h1>
          </div>
        </div>
        <form action={logout}>
          <button type="submit" className="dash-btn">
            Log out
          </button>
        </form>
      </div>

      {user == null ? <p className="text-sm text-stop">Can&apos;t reach the Chhaano API, so your details can&apos;t be loaded or changed right now.</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="grid gap-4">
          <section className="dash-panel" aria-labelledby="name-t">
            <h2 id="name-t" className="mb-4 text-xl font-medium tracking-tight">
              Your name
            </h2>
            <p className="-mt-2 mb-4 text-sm text-soft">Shown in the sidebar and on everything you do in Chhaano.</p>
            <NameForm name={name} />
          </section>

          <section className="dash-panel" aria-labelledby="pw-t">
            <h2 id="pw-t" className="mb-4 text-xl font-medium tracking-tight">
              Password
            </h2>
            <PasswordForm />
          </section>
        </div>

        <aside className="dash-panel" aria-labelledby="acct-t">
          <h2 id="acct-t" className="text-xl font-medium tracking-tight">
            Account
          </h2>
          <dl className="mt-3 text-[15px]">
            {(
              [
                ["Email", user?.email ?? "–"],
                ["Role", "Team member"],
                ["Joined", user ? day.format(new Date(user.createdAt)) : "–"],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-t border-line py-2.5">
                <dt className="text-soft">{k}</dt>
                <dd className="min-w-0 truncate text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-soft">Everyone on the team sees the same leads. Your email is your login, so it can&apos;t be changed here.</p>
        </aside>
      </div>
    </>
  );
}
