// Chhaano landing page motion (halftone field, agent console, pinned flow, rep card).
// Ported as-is from landing/agent-v5-before-logo.html. Runs once after hydration; it owns the DOM it mutates.
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => 1 - Math.pow(1 - t, 3);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = h => { h = h.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/* ---------- pin mode ---------- */
let pinOn = false;
function setPin() { pinOn = !reduce && innerWidth > 860 && innerHeight >= 680; root.classList.toggle('pinon', pinOn); }
setPin();

/* ---------- text splitting ---------- */
const h1 = $('#h1');
const h1w = h1.textContent.split(' ');
h1.innerHTML = h1w.map((w, i) => `<span class="wm"><span style="--d:${(0.08 + i * 0.05).toFixed(2)}s">${i >= h1w.length - 4 ? `<em>${esc(w)}</em>` : esc(w)}</span></span>`).join(' ');
const scrubH = $('#ag-h');
scrubH.innerHTML = scrubH.textContent.split(' ').map(w => `<span class="sw">${esc(w)}</span>`).join(' ');
const scrubW = $$('#ag-h .sw');

/* ---------- reveal ---------- */
$$('.bento .tile').forEach((t, i) => t.style.setProperty('--d', (i % 3) * 0.12 + 's'));
const rio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
$$('.rv').forEach(el => rio.observe(el));

/* ---------- visibility gates ---------- */
const seen = new Map();
const vio = new IntersectionObserver(es => es.forEach(e => seen.set(e.target, e.isIntersecting)));
const watch = el => { seen.set(el, false); vio.observe(el); };
const live = el => seen.get(el) && !document.hidden;
const gate = el => new Promise(r => { const c = () => live(el) ? r() : setTimeout(c, 250); c(); });

/* ---------- hero console ---------- */
const SC = [
  { who: 'Priya', score: 86, tier: 'hot', ev: [
    ['t', 'intake', 'web form · Skyline 3BHK'],
    ['t', 'dedupe', 'matched an Excel row · merged, enquiries 2'],
    ['t', 'save_contact', 'Kipps Contacts · stage new'],
    ['a', 'Namaste Priya ji! Aapne Skyline ke 3BHK ke baare mein poocha tha. 2 minute mein sahi options bhej doon?', ['Haan, bhejo', 'Abhi nahi'], 0],
    ['u', 'Haan, bhejo'],
    ['a', 'Budget kitna soch rahe hain?', ['₹80L–1Cr', '₹1–1.5Cr', '₹1.5Cr+'], 1],
    ['u', '1–1.5 Cr. Loan pre-approved hai.'],
    ['t', 'extract', 'budget ₹1–1.5Cr · loan pre-approved'],
    ['a', 'Kab tak shift karna hai, aur decision kaun lega?'],
    ['u', '3 mahine mein. Wife ke saath decide karenge.'],
    ['t', 'extract', 'timeline 0–3 mo · decides with spouse'],
    ['a', 'Saturday 11 baje site visit chalega?', ['Sat 11:00', 'Sun 16:00'], 0],
    ['u', 'Sat 11 theek hai'],
    ['t', 'book_visit', 'Sat 11:00 · confirmation sent'],
    ['t', 'lead_score', '86'],
    ['t', 'route', 'HOT · score ≥ 76, visit booked'],
    ['t', 'notify_rep', 'hot card → rep on WhatsApp']
  ] },
  { who: 'Rohit', score: null, tier: 'junk', ev: [
    ['t', 'intake', 'Excel upload · row 214'],
    ['t', 'save_contact', 'Kipps Contacts · stage new'],
    ['a', 'Namaste Rohit ji! Aapne Skyline ke baare mein poocha tha. Options bhej doon?', ['Haan, bhejo', 'Abhi nahi'], 0],
    ['u', 'Main channel partner hoon, inventory list bhej do'],
    ['t', 'extract', 'self-declared channel partner'],
    ['t', 'route', 'JUNK · tag junk:broker'],
    ['a', 'Shukriya! Aapko hamari CP team se connect kar dete hain.'],
    ['t', 'handoff', 'CP desk · no sales follow-up']
  ] },
  { who: 'Arjun', score: 58, tier: 'warm', ev: [
    ['t', 'intake', 'web form · Skyline 2BHK'],
    ['t', 'save_contact', 'Kipps Contacts · stage new'],
    ['a', 'Namaste Arjun ji! 2BHK ke options bhej doon?', ['Haan, bhejo', 'Abhi nahi'], 0],
    ['u', 'Abhi bas dekh raha hoon, shayad 6–8 mahine mein'],
    ['a', 'Koi baat nahi. Budget range bata denge?', ['₹60–70L', '₹70–85L', '₹85L+'], 1],
    ['u', '70–85 lakh'],
    ['t', 'extract', '2BHK · ₹70–85L · 6–12 mo'],
    ['t', 'lead_score', '58'],
    ['t', 'route', 'WARM · nurture'],
    ['a', 'Main aapko floor plan aur payment plan bhej deta hoon. Jab ready hon, batayiye!'],
    ['t', 'schedule', 'floor-plan template in 3 days · re-score on reply']
  ] }
];
const con = $('#con'), msgs = $('#msgs'), log = $('#log'), scEl = $('#sc'), bar = $('#bar'), tierEl = $('#tier'), whoEl = $('#who');
const scnBtns = $$('.scn button');
watch(con);
let run = 0;
function reset(i) {
  msgs.innerHTML = ''; log.innerHTML = '';
  scEl.textContent = '—'; bar.style.width = '0'; tierEl.className = 'tier'; tierEl.textContent = 'pending';
  whoEl.textContent = `with ${SC[i].who} · WhatsApp`;
  scnBtns.forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === i)));
}
function addMsg(ev) {
  const b = document.createElement('div');
  b.className = 'bub' + (ev[0] === 'u' ? ' u' : '');
  b.textContent = ev[1]; msgs.appendChild(b);
  if (ev[2]) {
    const c = document.createElement('div'); c.className = 'chips';
    c.innerHTML = ev[2].map(x => `<span>${esc(x)}</span>`).join(''); c.dataset.on = ev[3];
    msgs.appendChild(c);
  }
  if (ev[0] === 'u') { const ch = [...msgs.querySelectorAll('.chips')].pop(); if (ch && !ch.dataset.done) { ch.children[+ch.dataset.on].classList.add('on'); ch.dataset.done = 1; } }
  msgs.scrollTop = msgs.scrollHeight;
}
function addTrace(ev, done) {
  const li = document.createElement('li');
  li.innerHTML = `<span class="st${done ? ' ok' : ''}"></span><code>${esc(ev[1])}</code><span class="d">${esc(ev[2])}</span>`;
  log.appendChild(li); log.scrollTop = log.scrollHeight;
  return li;
}
function outcome(ev, s) {
  if (ev[1] === 'lead_score') { scEl.textContent = ev[2]; bar.style.width = ev[2] + '%'; }
  if (ev[1] === 'route') { tierEl.className = 'tier ' + s.tier; tierEl.textContent = s.tier; if (s.score === null) scEl.textContent = 'n/a'; }
}
function renderAll(i) { reset(i); SC[i].ev.forEach(ev => { if (ev[0] === 't') { addTrace(ev, true); outcome(ev, SC[i]); } else addMsg(ev); }); }
async function play(i) {
  const my = ++run; reset(i); const s = SC[i];
  for (const ev of s.ev) {
    await gate(con); if (my !== run) return;
    if (ev[0] === 'a') {
      const t = document.createElement('div'); t.className = 'bub typing'; t.innerHTML = '<i></i><i></i><i></i>';
      msgs.appendChild(t); msgs.scrollTop = msgs.scrollHeight;
      await wait(850); t.remove(); if (my !== run) return;
      addMsg(ev); await wait(500);
    } else if (ev[0] === 'u') {
      await wait(800); if (my !== run) return; addMsg(ev); await wait(300);
    } else {
      const li = addTrace(ev, false);
      await wait(600); if (my !== run) return;
      li.querySelector('.st').classList.add('ok'); outcome(ev, s); await wait(250);
    }
  }
  await wait(4200);
  if (my === run) play((i + 1) % SC.length);
}
scnBtns.forEach(b => b.addEventListener('click', () => { const i = +b.dataset.s; if (reduce) renderAll(i); else play(i); }));
if (reduce) renderAll(0); else play(0);

/* console tilt: intro + pointer + scroll */
let conIntro = reduce ? 1 : 0, conT0 = 0, tiltX = 0, tiltY = 0, tX = 0, tY = 0;
const stage = con.closest('.stage');
stage.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = con.getBoundingClientRect(); tX = ((e.clientX - r.left) / r.width - 0.5) * 6; tY = ((e.clientY - r.top) / r.height - 0.5) * -5; });
stage.addEventListener('pointerleave', () => { tX = 0; tY = 0; });
function conFrame(dt, now) {
  if (!conT0) conT0 = now;
  if (conIntro < 1) conIntro = clamp((now - conT0 - 250) / 1300);
  const e = ease(conIntro), s = clamp(scrollY / innerHeight);
  tiltX += (tX - tiltX) * Math.min(1, dt * 6); tiltY += (tY - tiltY) * Math.min(1, dt * 6);
  con.style.opacity = e;
  con.style.transform = `translateY(${(1 - e) * 80 - s * 40}px) rotateX(${(1 - e) * 24 + s * 14 + tiltY}deg) rotateY(${tiltX}deg) scale(${1 - s * 0.06})`;
}

/* ---------- workflow graph ---------- */
const NODES = [
  ['Lead comes in', 'A buyer fills a web form, or you upload the Excel sheet you already keep. Phone numbers are read as they are.', 'n8n Form Trigger, Excel or CSV upload', 'phone, first_name, source, project'],
  ['Clean + dedupe', 'Numbers are normalised to +91 format and test entries flagged. The same phone from two sources becomes one record.', 'n8n Code node, n8n Data table', 'enquiry_count, sources'],
  ['Kipps Contacts', 'Each buyer is saved or updated in Kipps Contacts, so the whole team sees one record per person.', 'Kipps workflow API / webhook trigger', 'stage, budget_form, bhk_form, location'],
  ['WhatsApp agent', 'An approved Hinglish opener with reply buttons, then six to eight short turns: BHK, budget, timeline, loan and who decides.', 'Kipps WhatsApp template, AI agent, Jump to Flow buttons', 'budget, bhk, timeline_months, loan_status, decision_maker'],
  ['Score + route', 'The chat is scored 0 to 100. A chain of fixed rules then picks the tier, so every decision can be explained.', 'Kipps Lead Qualification, Router chain', 'lead_score, tier'],
  ['Hot', 'A card goes to the rep on WhatsApp with tap to call. The visit is booked in the chat with a confirmation and a reminder.', 'WhatsApp Notification, Assign to Human', 'stage = hot_handed_off, visit_slot'],
  ['Warm', 'A floor plan and payment plan go out, then a second nudge on the buyer\'s date. Any reply is scored again.', 'WhatsApp template with delay', 'follow_up_date'],
  ['Cold', 'Tagged cold and picked up by a monthly re-score campaign. Silence on the chat gets a voice call.', 'Contact trigger campaign, Phone Call', 'tag cold'],
  ['Junk', 'Brokers, renters and wrong-city leads are tagged and parked. Brokers go to the channel-partner desk.', 'Tag Contact', 'tag junk:broker / junk:rent']
];
const flowbox = $('#flowbox'), fc = $('#fc'), fx = fc.getContext('2d'), flowpin = $('#flowpin'), detail = $('#detail');
const nodes = $$('.node');
let active = 3, flowF = 3, swapT = 0;
function setActive(n) {
  if (n === active) return; active = n;
  const d = NODES[n];
  const fill = () => { $('#dh').textContent = d[0]; $('#dp').textContent = d[1]; $('#dr').textContent = d[2]; $('#dw').textContent = d[3]; };
  nodes.forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.n === n)));
  $('#sn').textContent = d[0];
  if (!pinOn) $('#sbar').style.transform = `scaleX(${(n + 1) / 9})`;
  if (reduce) { fill(); return; }
  detail.classList.add('swap'); clearTimeout(swapT);
  swapT = setTimeout(() => { fill(); detail.classList.remove('swap'); }, 180);
}
const pinRange = el => { const r = el.getBoundingClientRect(); return { top: r.top + scrollY, len: Math.max(1, r.height - innerHeight) }; };
nodes.forEach(n => n.addEventListener('click', () => {
  const k = +n.dataset.n;
  if (pinOn) { const pr = pinRange(flowpin); scrollTo({ top: pr.top + ((k + 0.5) / 9) * pr.len, behavior: 'smooth' }); }
  else { flowF = k; setActive(k); }
}));
watch(flowbox);
const OUTW = [0.03, 0.14, 0.43, 0.4];
const OUTC = ['#0A0A0A', '#6E6E6E', '#A8A8A8', '#CDCDCD'];
let parts = [], total = 0, counts = [0, 0, 0, 0], spawnAcc = 0, holdUntil = 0;
const cEls = [0, 1, 2, 3].map(i => $('#c' + i)), tin = $('#tin'), thot = $('#thot');
let geo = null, FW = 0, FH = 0, FDPR = 1, fCol = '#121513', fAcc = '#0B2F23';
function measure() {
  FDPR = Math.min(2, devicePixelRatio || 1); FW = flowbox.clientWidth; FH = flowbox.clientHeight;
  fc.width = Math.round(FW * FDPR); fc.height = Math.round(FH * FDPR);
  const cs = getComputedStyle(flowbox); fCol = cs.color; fAcc = cs.getPropertyValue('--acc').trim() || fAcc;
  const vertical = innerWidth <= 760;
  const box = nodes.map(n => ({ x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }));
  const out = b => vertical ? [b.x + b.w / 2, b.y + b.h] : [b.x + b.w, b.y + b.h / 2];
  const inn = b => vertical ? [b.x + b.w / 2, b.y] : [b.x, b.y + b.h / 2];
  const seg = (a, b) => {
    const p0 = out(box[a]), p3 = inn(box[b]);
    const k = vertical ? (p3[1] - p0[1]) * 0.5 : (p3[0] - p0[0]) * 0.5;
    const p1 = vertical ? [p0[0], p0[1] + k] : [p0[0] + k, p0[1]];
    const p2 = vertical ? [p3[0], p3[1] - k] : [p3[0] - k, p3[1]];
    return [p0, p1, p2, p3];
  };
  geo = { main: [seg(0, 1), seg(1, 2), seg(2, 3), seg(3, 4)], outs: [5, 6, 7, 8].map(k => seg(4, k)) };
  flowFrame(0, performance.now(), true);
}
const bz = (s, t) => { const u = 1 - t; return [0, 1].map(i => u * u * u * s[0][i] + 3 * u * u * t * s[1][i] + 3 * u * t * t * s[2][i] + t * t * t * s[3][i]); };
function pickOut() { let r = Math.random(), k = 0; while (k < 3 && r > OUTW[k]) { r -= OUTW[k]; k++; } return k; }
function beam(s, f) {
  if (f <= 0) return;
  fx.beginPath(); fx.moveTo(s[0][0], s[0][1]);
  const n = 28; for (let i = 1; i <= n; i++) { const [x, y] = bz(s, f * i / n); fx.lineTo(x, y); }
  fx.stroke();
  const [hx, hy] = bz(s, f); fx.beginPath(); fx.arc(hx, hy, 4.5, 0, Math.PI * 2); fx.fill();
}
function flowFrame(dt, now, still) {
  if (!geo) return;
  fx.setTransform(FDPR, 0, 0, FDPR, 0, 0); fx.clearRect(0, 0, FW, FH);
  fx.lineWidth = 1.5; fx.strokeStyle = fCol; fx.globalAlpha = 0.22;
  fx.setLineDash([4, 6]); fx.lineDashOffset = -now * 0.02;
  [...geo.main, ...geo.outs].forEach(s => { fx.beginPath(); fx.moveTo(s[0][0], s[0][1]); fx.bezierCurveTo(s[1][0], s[1][1], s[2][0], s[2][1], s[3][0], s[3][1]); fx.stroke(); });
  fx.setLineDash([]); fx.globalAlpha = 1;
  fx.lineWidth = 3; fx.strokeStyle = fAcc; fx.fillStyle = fAcc; fx.lineCap = 'round';
  geo.main.forEach((s, k) => beam(s, clamp(flowF - k)));
  geo.outs.forEach((s, k) => beam(s, clamp(flowF - 4 - k)));
  if (reduce || still) return;
  if (now > holdUntil) {
    if (holdUntil && total >= 500) { total = 0; counts = [0, 0, 0, 0]; }
    spawnAcc += dt;
    while (spawnAcc > 0.075 && total + parts.length < 500) { spawnAcc -= 0.075; parts.push({ seg: 0, t: 0, k: pickOut(), v: 0.9 + Math.random() * 0.5, j: (Math.random() - 0.5) * 6 }); }
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.t += dt * 2.4 * p.v;
    if (p.t >= 1) {
      p.t = 0; p.seg++;
      const hitNode = p.seg <= 4 ? nodes[p.seg] : nodes[5 + p.k];
      hitNode.classList.add('hit'); clearTimeout(hitNode._t); hitNode._t = setTimeout(() => hitNode.classList.remove('hit'), 140);
      if (p.seg > 4) { parts.splice(i, 1); counts[p.k]++; total++; if (total >= 500) holdUntil = now + 3500; continue; }
    }
    const s = p.seg < 4 ? geo.main[p.seg] : geo.outs[p.k];
    const [x, y] = bz(s, p.t);
    fx.fillStyle = p.seg < 4 ? fCol : OUTC[p.k];
    fx.globalAlpha = p.seg < 4 ? 0.5 : 1;
    fx.beginPath(); fx.arc(x, y + (p.seg < 4 ? p.j * Math.sin(p.t * Math.PI) : 0), p.seg < 4 ? 2.4 : 3.4, 0, Math.PI * 2); fx.fill();
    if (p.seg === 4 && p.k === 0) { fx.globalAlpha = 0.25; fx.beginPath(); fx.arc(x, y, 9, 0, Math.PI * 2); fx.fill(); }
  }
  fx.globalAlpha = 1;
  cEls.forEach((el, i) => { el.textContent = counts[i]; });
  tin.textContent = total + parts.length; thot.textContent = counts[0];
}
if (reduce) { [15, 70, 215, 200].forEach((v, i) => { cEls[i].textContent = v; }); tin.textContent = 500; thot.textContent = 15; }
function flowScroll() {
  if (!pinOn) return;
  const pr = pinRange(flowpin);
  const p = clamp((scrollY - pr.top) / pr.len);
  flowF = Math.max(0, Math.min(8, p * 9 - 0.2));
  setActive(Math.min(8, Math.floor(p * 9)));
  $('#sbar').style.transform = `scaleX(${p})`;
}

/* ---------- bento ---------- */
const PH = [['Budget kitna soch rahe hain?', ['₹80L–1Cr', '₹1–1.5Cr', '₹1.5Cr+']], ['Kab tak shift karna hai?', ['0–3 mahine', '3–6 mahine', '6+ mahine']], ['Loan pre-approved hai?', ['Haan', 'Process mein', 'Nahi']], ['Site visit Saturday chalega?', ['Sat 11:00', 'Sun 16:00', 'Baad mein']], ['Decision kaun lega?', ['Main', 'Spouse ke saath', 'Family']]];
const qrEl = $('#qr');
const showQr = k => { qrEl.innerHTML = PH[k][1].map(x => `<span>${esc(x)}</span>`).join(''); qrEl.classList.add('on'); };
const twEl = $('#tw'), bentoEl = $('.bento'); watch(bentoEl);
let twI = 0, twC = 0, twDel = false, twNext = 0;
$('#wave').innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="--h:${(0.35 + Math.abs(Math.sin(i * 1.7)) * 0.65).toFixed(2)};animation-delay:${(i * 0.06).toFixed(2)}s"></i>`).join('');
let callS = 0, callAcc = 0, ringT = 900, ringHold = 0, rsc = 18, rscDir = 1, rscHold = 0;
const rg = $('#rg'), rt = $('#rt'), rs = $('#rs'), rn = $('#rn'), rtier = $('#rtier'), ctEl = $('#ct');
const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
if (reduce) { twEl.textContent = PH[0][0]; showQr(0); rn.textContent = 61; rtier.textContent = 'warm'; rtier.style.background = 'var(--sand)'; rtier.style.color = '#111'; rg.style.strokeDashoffset = 113; rt.textContent = '07:30'; }
function bentoFrame(dt, now) {
  if (reduce) return;
  if (now > twNext) {
    const ph = PH[twI][0];
    if (!twDel) { twC++; twNext = now + 45; if (twC >= ph.length) { twDel = true; twNext = now + 2400; showQr(twI); } }
    else { if (twC === ph.length) qrEl.classList.remove('on'); twC--; twNext = now + 18; if (twC <= 0) { twDel = false; twI = (twI + 1) % PH.length; twNext = now + 300; } }
    twEl.textContent = ph.slice(0, twC);
  }
  callAcc += dt; if (callAcc >= 1) { callAcc -= 1; callS = (callS + 1) % 180; ctEl.textContent = fmt(callS); }
  if (now > ringHold) {
    ringT -= dt * 45;
    if (ringT <= 0) { ringT = 0; rs.textContent = 'sent to backup rep'; ringHold = now + 2500; setTimeout(() => { ringT = 900; rs.textContent = 'waiting for the rep'; }, 2500); }
    rg.style.strokeDashoffset = (226 * (1 - ringT / 900)).toFixed(1); rt.textContent = fmt(ringT);
  }
  if (now > rscHold) {
    rsc += rscDir * dt * 30;
    if (rsc >= 61) { rsc = 61; rscDir = -1; rscHold = now + 2600; }
    if (rsc <= 18) { rsc = 18; rscDir = 1; rscHold = now + 1600; }
    rn.textContent = Math.round(rsc);
    const w = rsc >= 25;
    rtier.textContent = w ? 'warm' : 'cold';
    rtier.style.background = w ? 'var(--sand)' : 'var(--line)'; rtier.style.color = w ? '#111' : 'var(--ink)';
  }
}
$$('.tile').forEach(t => {
  t.addEventListener('pointermove', e => {
    const r = t.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    t.style.setProperty('--mx', x + 'px'); t.style.setProperty('--my', y + 'px');
    if (!reduce && e.pointerType === 'mouse') t.style.transform = `perspective(900px) rotateX(${(0.5 - y / r.height) * 4}deg) rotateY(${(x / r.width - 0.5) * 5}deg)`;
  });
  t.addEventListener('pointerleave', () => { t.style.transform = ''; });
});
function scrubFrame() {
  const r = scrubH.getBoundingClientRect();
  const p = reduce ? 1 : clamp((innerHeight * 0.92 - r.top) / (innerHeight * 0.45));
  const n = scrubW.length;
  scrubW.forEach((w, i) => w.classList.toggle('on', p * n - i > 0.5));
}

/* ---------- card scene ---------- */
const cardpin = $('#cardpin'), phone = $('#phone'), toast = $('#toast'), hcs = $('#hcs'), callk = $('#callk');
const rows = $$('.hc .r'), whys = $$('#why li');
function cardFrame() {
  let p;
  if (reduce) p = 1;
  else if (pinOn) { const pr = pinRange(cardpin); p = clamp((scrollY - pr.top + innerHeight * 0.25) / (pr.len + innerHeight * 0.25)); }
  else { const r = cardpin.getBoundingClientRect(); p = clamp((innerHeight * 0.85 - r.top) / (r.height * 0.9)); }
  const e = ease(clamp(p / 0.3));
  phone.style.transform = `translateY(${(1 - e) * 120}px) rotateX(${(1 - e) * 26}deg) rotateY(${(1 - e) * -32}deg) rotateZ(${(1 - e) * -6}deg)`;
  phone.style.opacity = 0.2 + 0.8 * e;
  toast.classList.toggle('on', p > 0.12 && p < 0.92);
  const k = Math.floor((p - 0.22) / 0.12);
  rows.forEach((r, i) => { r.classList.toggle('on', i <= k); r.classList.toggle('now', i === k && p < 0.86); });
  whys.forEach((w, i) => { w.classList.toggle('on', i <= k); w.classList.toggle('now', i === k && p < 0.86); });
  hcs.textContent = Math.round(86 * ease(clamp((p - 0.15) / 0.6)));
  const done = p >= 0.86;
  if (done !== callk.classList.contains('done')) { callk.classList.toggle('done', done); callk.textContent = done ? '✓ Call kar liya · logged' : 'Call kar liya'; }
}

/* ---------- numbers ---------- */
const bigt = $('#bigt');
let bigX = 0;
function bigFrame(dt, vel) {
  const half = bigt.offsetWidth / 2;
  bigX -= (40 + Math.min(900, Math.abs(vel)) * 0.9) * dt;
  if (half && bigX <= -half) bigX += half;
  bigt.style.transform = `translateX(${bigX}px)`;
}
const cio = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; cio.unobserve(e.target);
  const el = e.target, to = +el.dataset.to;
  if (reduce) { el.textContent = to; return; }
  const t0 = performance.now();
  const f = now => { const t = Math.min(1, (now - t0) / 1100); el.textContent = Math.round(to * ease(t)); if (t < 1) requestAnimationFrame(f); };
  el.textContent = 0; requestAnimationFrame(f);
}), { threshold: 0.6 });
$$('.ct').forEach(el => cio.observe(el));

/* ---------- stack marquee ---------- */
const tracks = $$('.mtrack').map(t => { const c = t.firstElementChild.cloneNode(true); c.setAttribute('aria-hidden', 'true'); t.appendChild(c); return { el: t, dir: +t.dataset.dir, x: 0 }; });
const stackEl = $('#stack'); watch(stackEl);
const lit = $$('.mtrack > span:first-child .pill'); let litI = 0, litNext = 0;
function stackFrame(dt, vel, now) {
  tracks.forEach(t => {
    const half = t.el.scrollWidth / 2;
    t.x += t.dir * (-30 - Math.min(900, Math.abs(vel)) * 0.6) * dt;
    if (half) { if (t.x <= -half) t.x += half; if (t.x > 0) t.x -= half; }
    t.el.style.transform = `translateX(${t.x}px)`;
  });
  if (now > litNext) { lit.forEach(p => p.classList.remove('on')); lit[litI % lit.length].classList.add('on'); litI++; litNext = now + 650; }
}

/* ---------- CTA ---------- */
const scr = $('#pl-h'), finalTxt = scr.textContent;
const GL = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
const sio = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting || reduce) return; sio.unobserve(scr);
  const t0 = performance.now();
  const f = now => {
    const p = clamp((now - t0) / 1100), n = Math.floor(p * finalTxt.length);
    scr.textContent = finalTxt.slice(0, n) + [...finalTxt.slice(n)].map(c => c === ' ' ? ' ' : GL[(Math.random() * GL.length) | 0]).join('');
    if (p < 1) requestAnimationFrame(f); else scr.textContent = finalTxt;
  };
  requestAnimationFrame(f);
}), { threshold: 0.6 });
sio.observe(scr);
const mag = $('#mag'), form = $('#f');
if (!reduce) {
  form.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = mag.getBoundingClientRect(); const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); mag.style.transform = Math.hypot(dx, dy) < 140 ? `translate(${dx * 0.25}px,${dy * 0.3}px)` : ''; });
  form.addEventListener('pointerleave', () => { mag.style.transform = ''; });
}
form.addEventListener('submit', e => {
  e.preventDefault();
  $('#msg').textContent = /.+@.+\..+/.test($('#em').value.trim()) ? 'Thanks. This is a design preview, so nothing was sent.' : 'Enter a work email to continue.';
});

/* ---------- background: fractal glass ---------- */
// A soft light scene (a sweeping band plus two drifting glows) is painted small on an offscreen canvas, then drawn
// through vertical "ribs": each rib shows its own slice of the scene, magnified and nudged sideways, with a shading
// strip on top. Dark sections get white light, light sections a faint grey version.
const bg = $('#bg'), bx = bg.getContext('2d');
const sc = document.createElement('canvas'), sx = sc.getContext('2d');
const rib = document.createElement('canvas'), rx = rib.getContext('2d');
root.classList.add('cv');
const TONE = { dark: { fg: [255, 255, 255], a: 1, shade: 1 }, light: { fg: [10, 10, 10], a: 0.22, shade: 0.3 } };
const secs = $$('main > section, footer').map(s => ({ el: s, bg: hex(getComputedStyle(s).getPropertyValue('--sb')), t: TONE[s.dataset.tone] }));
const SS = 0.25, MAG = 1.35, SHIFT = [0, 9, -6, 4, -9];
let W = 0, H = 0, DPR = 1, RW = 26, ribPat = null, ph = 0;
const ptr = { x: -9999, y: -9999, on: 0, sx: -9999, sy: -9999, k: 0 };
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { ptr.x = e.clientX; ptr.y = e.clientY; if (!ptr.on) { ptr.sx = ptr.x; ptr.sy = ptr.y; } ptr.on = 1; } }, { passive: true });
root.addEventListener('pointerleave', () => { ptr.on = 0; });
function bgSize() {
  DPR = Math.min(1.5, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  bg.width = Math.round(W * DPR); bg.height = Math.round(H * DPR);
  sc.width = Math.max(1, Math.ceil(W * SS)); sc.height = Math.max(1, Math.ceil(H * SS));
  RW = W < 700 ? 20 : 26;
  rib.width = RW; rib.height = 1;
  const g = rx.createLinearGradient(0, 0, RW, 0);
  g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(0.38, 'rgba(0,0,0,0)'); g.addColorStop(0.78, 'rgba(255,255,255,.07)');
  g.addColorStop(0.95, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(0,0,0,.35)');
  rx.clearRect(0, 0, RW, 1); rx.fillStyle = g; rx.fillRect(0, 0, RW, 1);
  ribPat = bx.createPattern(rib, 'repeat');
}
function glow(x, y, r, c, a) {
  const g = sx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`);
  sx.fillStyle = g; sx.fillRect(x - r, y - r, r * 2, r * 2);
}
function scene(t, fg, amt, ys) {
  const w = sc.width, h = sc.height, c = fg.join(','), m = Math.max(w, h);
  sx.setTransform(1, 0, 0, 1, 0, 0); sx.clearRect(0, 0, w, h);
  sx.save();
  sx.translate(w * (0.5 + 0.2 * Math.sin(t * 0.21)), h * (0.5 + 0.18 * Math.sin(t * 0.17 + 1)) - ys * SS * 0.12);
  sx.rotate(-0.55 + 0.2 * Math.sin(t * 0.13));
  const bh = h * 0.42, g = sx.createLinearGradient(0, -bh / 2, 0, bh / 2);
  g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.3, `rgba(${c},${0.2 * amt})`); g.addColorStop(0.5, `rgba(${c},${0.65 * amt})`);
  g.addColorStop(0.7, `rgba(${c},${0.2 * amt})`); g.addColorStop(1, `rgba(${c},0)`);
  sx.fillStyle = g; sx.fillRect(-w * 1.5, -bh / 2, w * 3, bh);
  sx.restore();
  glow(w * (0.78 + 0.12 * Math.sin(t * 0.19)), h * (0.75 + 0.15 * Math.cos(t * 0.23)), m * 0.35, c, 0.38 * amt);
  glow(w * (0.15 + 0.15 * Math.sin(t * 0.27 + 2)), h * (0.15 + 0.12 * Math.cos(t * 0.31)), m * 0.28, c, 0.22 * amt);
  if (ptr.k > 0.01) glow(ptr.sx * SS, ptr.sy * SS, m * 0.12, c, 0.45 * ptr.k * amt);
}
function bgFrame(dt, T, vel) {
  const rects = secs.map(s => s.el.getBoundingClientRect());
  if (!reduce) ph += dt * (1 + Math.min(4, Math.abs(vel) / 400));
  ptr.k += ((ptr.on ? 1 : 0) - ptr.k) * Math.min(1, dt * 5);
  ptr.sx += (ptr.x - ptr.sx) * Math.min(1, dt * 9); ptr.sy += (ptr.y - ptr.sy) * Math.min(1, dt * 9);
  bx.setTransform(DPR, 0, 0, DPR, 0, 0);
  bx.clearRect(0, 0, W, H);
  bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high';
  const sw = (RW * SS) / MAG, n = Math.ceil(W / RW) + 1;
  for (let k = 0; k < secs.length; k++) {
    const R = rects[k];
    if (R.bottom <= 0 || R.top >= H) continue;
    const top = Math.max(0, R.top), bot = Math.min(H, R.bottom), S = secs[k];
    bx.fillStyle = rgba(S.bg, 1); bx.fillRect(0, top, W, bot - top);
    bx.save(); bx.beginPath(); bx.rect(0, top, W, bot - top); bx.clip();
    scene(ph, S.t.fg, S.t.a * (k === 0 ? 0.9 : 0.5), scrollY);
    for (let i = 0; i < n; i++) {
      const src = Math.min(sc.width - sw, Math.max(0, ((i + 0.5) * RW + SHIFT[i % 5]) * SS - sw / 2));
      bx.drawImage(sc, src, 0, sw, sc.height, i * RW, 0, RW + 0.5, H);
    }
    bx.globalAlpha = S.t.shade; bx.fillStyle = ribPat; bx.fillRect(0, top, W, bot - top); bx.globalAlpha = 1;
    bx.restore();
  }
  return rects;
}

/* ---------- nav ---------- */
const nav = $('#nav'), prog = $('#prog');
function navFrame(rects) {
  let k = secs.length - 1;
  for (let i = 0; i < secs.length; i++) if (rects[i].bottom > 34) { k = i; break; }
  const s = secs[k];
  if (nav.dataset.tone !== s.el.dataset.tone) nav.dataset.tone = s.el.dataset.tone;
  const solid = scrollY > 40;
  nav.classList.toggle('solid', solid);
  nav.style.background = solid ? rgba(s.bg, 0.78) : 'transparent';
  const max = root.scrollHeight - innerHeight;
  prog.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
}

/* ---------- loop ---------- */
let last = performance.now(), lastY = scrollY, vel = 0, dirty = true;
addEventListener('scroll', () => { dirty = true; flowScroll(); }, { passive: true });
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (document.hidden) return;
  const dy = scrollY - lastY; lastY = scrollY;
  vel += ((dt ? dy / dt : 0) - vel) * Math.min(1, dt * 6);
  if (!reduce || dirty || ptr.on) navFrame(bgFrame(dt, reduce ? 0 : now / 1000, vel));
  dirty = false;
  if (!reduce) conFrame(dt, now);
  if (live(flowbox)) flowFrame(dt, now);
  if (live(bentoEl)) bentoFrame(dt, now);
  scrubFrame();
  cardFrame();
  if (!reduce) { bigFrame(dt, vel); if (live(stackEl)) stackFrame(dt, vel, now); }
}
addEventListener('resize', () => { setPin(); bgSize(); measure(); flowScroll(); dirty = true; });
new ResizeObserver(measure).observe(flowbox);
const boot = () => {
  bgSize(); measure(); flowScroll();
  requestAnimationFrame(() => h1.classList.add('go'));
  if (reduce) { con.style.opacity = 1; lit[0].classList.add('on'); }
  requestAnimationFrame(loop);
};
(document.fonts ? document.fonts.ready : Promise.resolve()).then(boot, boot);
}
