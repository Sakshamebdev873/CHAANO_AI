import { env } from "../env.js";
import type { FamilyView } from "./familyService.js";
import { QUESTION_MAX, QUICK_QUESTIONS, type FamilyQuestion } from "./familyQuestions.js";

/**
 * The family page (/f/<token>), as plain HTML served by Express on the public ngrok domain. Inline styles only
 * (helmet allows them); the one script is a same-origin file, since helmet's CSP blocks inline scripts.
 * Shows project facts and the buttons, never the buyer's phone, budget or chat. Facts match the Kipps
 * knowledge base text (15 Dec); change both together.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const FACTS: [string, string][] = [
  ["2 BHK", "750–820 sq ft · ₹72 lakh – ₹85 lakh · 1 car park"],
  ["3 BHK", "1,050–1,150 sq ft · ₹98 lakh – ₹1.18 Cr · 2 car parks"],
  ["Possession", ""], // filled from env below
  ["Payment", ""],
  ["Paas mein", "Schools, hospitals, D-Mart 3 km ke andar · Hinjewadi IT Park 15 min"],
  ["Suvidhayein", "Swimming pool, gym, kids' play area, senior citizens' garden, 24x7 security"],
];

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f3ee;color:#1f2a24;line-height:1.45}
main{max-width:460px;margin:0 auto;padding:20px 16px 40px}
.from{font-size:14px;color:#5b6b61;margin:0 0 6px}
h1{font-size:26px;margin:0 0 2px}.loc{margin:0 0 16px;color:#5b6b61}
.card{background:#fff;border-radius:14px;padding:14px 16px;margin:0 0 14px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
dl{margin:0}dt{font-weight:600;font-size:13px;color:#2f6b4f;margin-top:10px}dt:first-child{margin-top:0}dd{margin:2px 0 0}
h2{font-size:18px;margin:0 0 4px}.sub{margin:0 0 12px;color:#5b6b61;font-size:14px}
button{display:block;width:100%;font:inherit;font-size:17px;font-weight:600;padding:14px;margin:0 0 10px;border:0;border-radius:12px;background:#2f6b4f;color:#fff;cursor:pointer}
button.alt{background:#e7efe9;color:#2f6b4f}
a{color:#2f6b4f}.small{font-size:12px;color:#7a877f;margin-top:18px}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 12px}.chips button{margin:0;font-size:15px;padding:12px 8px}
textarea{width:100%;font:inherit;font-size:16px;padding:12px;border:1px solid #8a978f;border-radius:12px;margin:4px 0 10px;resize:vertical}
label{font-size:14px;font-weight:600}.qa{border-top:1px solid #e4e0d8;padding:12px 0}.qa p{margin:0}.q{font-weight:600}.a{margin-top:4px!important}.note{background:#fdf3dc;border-radius:10px;padding:10px 12px;margin:0 0 12px}
.done{font-size:20px;font-weight:600;margin:0 0 6px}
`;

function shell(title: string, body: string, beacon: boolean): string {
  return `<!doctype html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>${CSS}</style>
${beacon ? '<script src="/f/assets/family.js" defer></script>' : ""}</head><body><main>${body}</main></body></html>`;
}

function facts(): string {
  const rows = FACTS.map(([k, v]) => {
    const value = k === "Possession" ? `${env.PROJECT_POSSESSION} (RERA)` : k === "Payment" ? env.PROJECT_PAYMENT_PLAN : v;
    return `<dt>${esc(k)}</dt><dd>${esc(value)}</dd>`;
  }).join("");
  return `<div class="card"><dl>${rows}</dl>
<p class="small">📍 ${esc(env.PROJECT_ADDRESS)} · <a href="${esc(env.PROJECT_MAP_URL)}" rel="noopener">Map dekhein</a><br>MahaRERA: ${esc(env.PROJECT_RERA)}</p></div>`;
}

/** "Priya Kulkarni" is "Priya ji" at home. */
const first = (name: string | null) => name?.trim().split(/\s+/)[0] || null;

const header = (firstName: string | null) =>
  `<p class="from">${first(firstName) ? `${esc(first(firstName)!)} ji ne aapke saath share kiya` : "Aapke ghar se kisi ne share kiya"}</p>
<h1>${esc(env.PROJECT_NAME)}</h1><p class="loc">${esc(env.PROJECT_LOCALITY)}, Pune · 2 aur 3 BHK</p>`;

export type Notice = "limit" | "empty" | "slow";

/** "Koi sawaal?": one-tap questions, a text box, and the answers so far. Plain forms, so it works without JS. */
function questions(token: string, firstName: string | null, asked: FamilyQuestion[], notice?: Notice): string {
  const action = `/f/${esc(token)}/ask`;
  const who = first(firstName) ? `${esc(first(firstName)!)} ji` : "jisne link bheja unhe";
  const tell = first(firstName) ? `${who} ko` : who;
  const note =
    notice === "limit" ? `<p class="note" role="status">Aaj ke liye itne sawaal kaafi hain. Baaki visit pe ya call pe poochh lijiye.</p>`
    : notice === "slow" ? `<p class="note" role="status">Thoda ruk kar phir poochhiye.</p>`
    : notice === "empty" ? `<p class="note" role="status">Pehle apna sawaal likhiye.</p>`
    : "";
  const answers = asked
    .map((q) => `<div class="qa"><p class="q">${esc(q.question)}</p><p class="a">${q.answer ? esc(q.answer) : `Iska pakka jawab abhi hamare paas nahi hai. Hamari team confirm karke ${tell} batayegi.`}</p></div>`)
    .join("");
  return `<div class="card" id="sawaal"><h2>Koi sawaal hai?</h2><p class="sub">Yahin poochhiye, jawab turant milega.</p>${note}
<form method="post" action="${action}" class="chips">${QUICK_QUESTIONS.map((q) => `<button class="alt" name="topic" value="${esc(q.topic)}">${esc(q.label)}</button>`).join("")}</form>
<form method="post" action="${action}"><label for="question">Ya apna sawaal likhiye</label><textarea id="question" name="question" rows="2" maxlength="${QUESTION_MAX}" required></textarea><button>Poochhiye</button></form>
${answers}<p class="small">Jawab project ke pakke facts se aata hai, AI sirf sahi fact chunta hai. Phone number ya personal details mat likhiye.</p></div>`;
}

/** The page for a valid token. */
export function renderFamilyPage(token: string, view: FamilyView, asked: FamilyQuestion[] = [], notice?: Notice): string {
  const title = `${env.PROJECT_NAME}, ${env.PROJECT_LOCALITY}`;
  const action = `/f/${esc(token)}/visit`;
  if (view.state === "closed") return shell(title, `<h1>${esc(env.PROJECT_NAME)}</h1><p class="loc">${esc(env.PROJECT_LOCALITY)}, Pune</p>${facts()}`, false);

  if (view.state === "done") {
    const when = view.slot ? `${esc(view.slot)} ko milte hain 🙏` : "Hamari team jaldi sampark karegi 🙏";
    return shell(title, `${header(view.firstName)}<div class="card"><p class="done">Dhanyavaad! ✅</p><p>Aapka jawab mil gaya. ${when}</p></div>${questions(token, view.firstName, asked, notice)}${facts()}`, false);
  }

  const ask =
    view.state === "choose"
      ? `<h2>Family ke saath visit karein?</h2><p class="sub">Sample flat site pe ready hai. Ek slot chuniye:</p>
<form method="post" action="${action}">${view.slots.map((s, i) => `<button name="slot" value="${esc(s)}"${i ? ' class="alt"' : ""}>${esc(s)}</button>`).join("")}</form>`
      : `<h2>Visit ${esc(view.slot)} ko booked hai</h2><p class="sub">Aap bhi saath aayenge?</p>
<form method="post" action="${action}"><button name="join" value="1">Haan, saath aayenge</button></form>`;
  return shell(title, `${header(view.firstName)}<div class="card">${ask}</div>${questions(token, view.firstName, asked, notice)}${facts()}`, true);
}

/** Bad or tampered token. Says nothing about any lead. */
export function renderFamilyNotFound(): string {
  return shell("Link nahi mila", `<div class="card"><p class="done">Ye link sahi nahi hai</p><p>Jisne bheja hai unse naya link maang lijiye.</p></div>`, false);
}

/** Records the open from the browser (a link-preview bot runs no JS, so it can't count as an open). ?q= = back from a question, not a new open. */
export const FAMILY_JS = `(function(){if(/[?&]q=/.test(location.search))return;var u=location.pathname.replace(/\\/+$/,"")+"/opened";try{if(navigator.sendBeacon&&navigator.sendBeacon(u))return}catch(e){}try{fetch(u,{method:"POST",keepalive:true})}catch(e){}})();`;
