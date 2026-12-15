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
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-full bg-white/10 text-base font-semibold" aria-hidden>
            {initials(name)}
          </span>
          <div>
            <h1 className="dash-h1">{name}</h1>
            <p className="dash-sub">{user?.email ?? "Your profile"}</p>
          </div>
        </div>
        <form action={logout}>
          <button type="submit" className="dash-btn">
            Log out
          </button>
        </form>
      </div>

      {user == null ? (
        <p className="dash-c dash-empty dash-err">Can&apos;t reach the Chhaano API, so your details can&apos;t be loaded or changed right now.</p>
      ) : null}

      <div className="dash-grid dash-in lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="dash-grid">
          <section className="dash-c" aria-labelledby="name-t">
            <div className="dash-c-h">
              <h2 id="name-t" className="dash-h2">
                Your name
              </h2>
              <span className="dash-note">Shown in the sidebar and on what you do</span>
            </div>
            <div className="dash-c-b">
              <NameForm name={name} />
            </div>
          </section>

          <section className="dash-c" aria-labelledby="pw-t">
            <div className="dash-c-h">
              <h2 id="pw-t" className="dash-h2">
                Password
              </h2>
            </div>
            <div className="dash-c-b">
              <PasswordForm />
            </div>
          </section>
        </div>

        <aside className="dash-c" aria-labelledby="acct-t">
          <div className="dash-c-h">
            <h2 id="acct-t" className="dash-h2">
              Account
            </h2>
          </div>
          <div className="dash-c-b">
            <dl className="dash-dl text-[13.5px]">
              {(
                [
                  ["Email", user?.email ?? "–"],
                  ["Joined", user ? day.format(new Date(user.createdAt)) : "–"],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="dash-note mt-3">Everyone on the team sees the same leads. Your email is your login, so it can&apos;t be changed here.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
