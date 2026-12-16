# Family loop ("Ghar walon ko bhejo"): design

**Date:** 16 Dec 2026 · **Target:** 20 Dec submission demo · **Size:** ~2–3 din · **Status:** built 16 Dec (`familyService.ts`, `familyPage.ts`, `routes/family.ts`). Design se do farak: event ka naam `family.link_offered` (link Riya ko diya, bheja ya nahi pata nahi), aur family save Riya ki **saari** saves merge karta hai, sirf aakhri nahi (aakhri save mein aksar sirf badla hua jawab hota hai)

---

## 1. Kyun

Indian buyer ki sabse common atakne wali line: *"Wife se / papa se baat karke batata hoon."* Iske baad lead thanda padta hai, kyunki rep ne us insaan se kabhi baat hi nahi ki jo asli faisla leta hai.

Abhi Chhaano is line ko sirf score mein ginta hai: `decisionMaker = joint_absent` → 10 mein se **5** points. Aage kuch nahi hota.

**Idea:** is line ko dead-end ki jagah family tak pahunchne ka raasta banao. Riya buyer ko ek forward karne layak message deti hai jisme ek chhota Hindi page ka link hai. Family us page pe weekend visit slot chunti hai, aur lead **wahi pipeline** se HOT ho jaata hai jo aaj chalti hai (rep card, `visit_confirmation`, Kipps tags).

**Demo moment (~30 sec):** phone pe "wife se puchna padega" → Riya forward card bhejti hai → doosre phone pe link kholo → **"Sat 11 baje aayenge"** dabao → dashboard pe lead WARM se HOT, rep card jaata hai, timeline pe `family.*` events.

**Market:** 16 Dec ki research mein aisa koi tool nahi mila jo family ka interest track karke score ka signal banaye. Blogs sirf salah dete hain ("family ke liye alag visit slot rakho"). Judge ke saamne bolna: *"humein market mein nahi mila"*, kabhi "kisi ke paas nahi hai" nahi.

## 2. Goals, non-goals, anti-goals

**Goals (v1, 20 Dec tak)**
1. Buyer jab family wali line bole, Riya usi chat mein ek forward card bheje jisme lead ka personal link ho.
2. Link ek public Hindi/Hinglish page khole: project facts + do weekend visit slot buttons.
3. Family ka page **asli mein** kholna (link preview nahi) timeline pe `family.opened` likhe.
4. Slot dabane pe: `decisionMaker` → `joint_present` (5 → 10 points), visit slot save, aur aaj ka pipeline chale (HOT → rep card + escalation timer, `visit_confirmation` buyer ko, Kipps contact refresh).
5. Kipps contact pe `family-engaged` tag. Rep card ki "why hot" line mein "decision-makers will visit together" apne aap aa jaata hai (`whyHot` mein `decision` signal pehle se hai).

**Non-goals (v1 mein nahi, roadmap pe)**
- Family ko hum khud message nahi karte. Unka consent nahi hai, isliye buyer khud forward karega.
- "WhatsApp pe sawaal poochho" button (wa.me). Family ka naya number Riya ke paas jaayega to woh unhe naya buyer samajh ke qualify karegi, aur us chat ko is lead se jodne ka raasta abhi nahi hai.
- 30 sec ka Hindi voice note (Bulbul TTS).
- 48 ghante baad "ghar pe baat hui?" reminder. Iske liye naya Meta template chahiye, 4 din mein approval pakka nahi.
- Multi-project. Page pe sirf Demo Heights.

**Anti-goals (technically chale par fail maana jaaye)**
- WhatsApp ka link-preview bot page "open" gin le aur dashboard jhooth bole.
- Page pe buyer ka phone, budget ya chat dikhe. Sirf first name aur project info.
- Family ke tap se lead peeche jaaye (VISIT_BOOKED → kuch kam), ya opt-out lead ko message chala jaaye.
- Score ka rubric badle. 100 points, 10 signals, `HOT_MIN = 76` waise ke waise.

## 3. Constraints (code se)

- **Public URL:** ngrok sirf API (port 4000) ko public karta hai. `WEB_ORIGIN` default `http://localhost:3000` hai, isliye Next.js ka page doosre phone pe nahi khulega. (Aaj ka `/ack` link bhi isi wajah se sirf laptop pe chalta hai.)
- **Riya ko link kaise mile:** Riya har jawab pe `save_qualification` call karti hai aur jawab mein `next` padhti hai (`apps/api/src/routes/hooks.ts`, `nextStep`). Link isi raaste se jaayega. Riya ka prompt Kipps dashboard mein haath se badalta hai (code mein nahi).
- **Kipps ka ~5 sec limit:** `save_qualification` ka jawab tez rehna chahiye. Link banana sirf HMAC hai, DB call nahi.
- **Score:** `joint_absent` = 5, `joint_present` = 10 (`packages/shared/src/score.ts`). `parseDecisionMaker` "saath / together / dono" ko `joint_present` padhta hai.
- **Demo math:** demo buyer script se ~66 points aate hain. Family tap +5 se 71 hote hain, jo HOT (76) se kam hai. Isliye page pe **visit slot** button hai: `tierFor` mein visit booked = HOT, seedha.

## 4. Approaches

| | Kaise | Fayda | Nuksaan |
|---|---|---|---|
| **A. Express page (chuna)** | `GET /f/:token` Express se plain HTML, ngrok domain pe | Aaj ke setup mein doosre phone pe chalta hai. Koi naya tunnel ya deploy nahi | Styling haath se (inline CSS). Next.js components reuse nahi |
| B. Next.js page `/f/[token]` | `/ack/[token]` jaisa | Glass theme, sundar | Web ko public karna padega (doosra ngrok tunnel ya Vercel deploy). 4 din mein extra risk |
| C. Page hi nahi, sirf wa.me link | Family seedha Riya se chat kare | Kipps ka sabse zyada use | Family ki chat lead se nahi judti, Riya unhe naya buyer maan legi. Open tracking nahi |

**A** isliye ki demo ke din chalna sabse zaroori hai. Baad mein B pe jaana aasaan hai: route wahi, sirf render badlega. *(Ye mera call hai, tum badal sakte ho.)*

## 5. Design

### 5.1 Flow

```
Buyer: "wife se puchna padega"
  → Riya: save_qualification(decision_maker="wife bhi decide karegi")
  → Express: decisionMaker = joint_absent, lead WARM/HOT nahi
      jawab mein: family_link + next = "send this forward card"
  → Riya: forward card (text + link) buyer ko
  → Buyer forward karta hai → family link kholti hai
  → Page load + JS beacon → POST /f/:token/opened → event family.opened
  → Family "Sat 21 Dec, 11am" dabati hai → POST /f/:token/visit
  → Express: saveQualification({ phone, decision_maker: "family saath aayegi", visit_slot }) 
      → HOT → openEscalation (rep card + timer), visit_confirmation, Kipps refresh
      → event family.visit_booked
  → Page: "Dhanyavaad! Sat 11 baje milte hain 🙏"
```

### 5.2 Token
- `familyToken(leadId) = "<leadId>.<sign(leadId)>"`, aaj ke `ackToken` jaisa (same HMAC helper, alag prefix taaki ack token family route pe na chale). Koi DB column nahi.
- `familyUrl(leadId) = <PUBLIC_API_ORIGIN>/f/<token>`. **Naya env `PUBLIC_API_ORIGIN`** (ngrok domain). Set na ho toh `family_link` jawab mein nahi jaata aur Riya card nahi bhejti, yaani feature chupchaap band.
- Galat ya chheda hua token → 404 page ("Link purana ho gaya"), koi detail nahi.

### 5.3 `save_qualification` jawab (hooks.ts)
Jab lead ka `decisionMaker` parse ho ke `joint_absent` ya `someone_else` aaye, **aur** lead OPTOUT/JUNK na ho, **aur** visit pehle se booked na ho:
- jawab mein `family_link: "<url>"`
- `next` mein ek step: *"family needs to decide: send this exact message, then stop: 'Bilkul! Ye message ghar walon ko forward kar dijiye 👇 Demo Heights, Wakad: 2/3 BHK, ₹70L–1.2Cr. Details aur weekend visit slot: <url>'"*
- Ek lead ko card ek hi baar: event `family.link_sent` pehle se ho toh step nahi jaata (link phir bhi jawab mein rehta hai).

### 5.4 Page `GET /f/:token`
- Plain HTML, mobile-first, inline CSS, Hinglish. `noindex`, koi third-party script nahi.
- Upar: "**<FirstName> ji** ne aapke saath share kiya" (naam na ho toh "Aapke ghar se kisi ne share kiya").
- Project facts: `Demo Heights - Knowledge Base text (15 Dec).md` se (price band, BHK, carpet, possession, RERA sample number, amenities, school/hospital ki doori agar KB mein hai), map link (`PROJECT_MAP_URL`). Facts ek shared config mein, page mein hardcode nahi.
- Do buttons: agle **Saturday 11am** aur **Sunday 11am** (IST, agle weekend ke, `visit_slot` format "Sat 21 Dec, 11am", jo `parseVisitSlot` padhta hai).
- Visit pehle se booked ho toh buttons ki jagah: "Visit <slot> booked hai. Aap bhi aayenge?" [**Haan, saath aayenge**], jo sirf `decision_maker` upgrade karta hai, slot nahi badalta.
- Lead OPTOUT/JUNK ho toh sirf project facts, koi button nahi, koi event nahi.

### 5.5 Open tracking
- **GET pe kuch log nahi hota** (WhatsApp ka preview bot GET karta hai).
- `app.ts` mein `helmet()` ka default CSP inline `<script>` block karta hai (inline style chalta hai). Beacon ki JS alag file ho (`/f/assets/family.js`, same origin) ya route-level nonce; CSP ko globally dheela mat karo. Same origin hai, isliye CORS ka masla nahi.
- Page load pe JS `POST /f/:token/opened` → event `family.opened` (pehli baar), baad ke opens `payload.count` badhate hain (ya har open ek event; builder ka call, timeline pe ek line dikhni chahiye).

### 5.6 Slot tap `POST /f/:token/visit` (body: `{ slot }` ya `{ join: true }`)
- `slot` sirf un do values mein se ho jo page ne dikhaayi (server dobara calculate karke check kare).
- Andar se `saveQualification` hi call hota hai, `decision_maker: "family saath aayegi"` aur `visit_slot` ke saath, taaki tier, stage (`settleStage`, kabhi peeche nahi), escalation, follow-ups aur Kipps sync ek hi raaste se chalein.
- Qualification row ka source `FAMILY_PAGE` ho, `KIPPS_AGENT` nahi (`QualSource` enum mein naya value + migration).
- Event `family.visit_booked` (ya `family.joined`) slot ke saath.
- Ek lead pe dobara tap: idempotent, wahi thank-you dikhao.
- Rate limit (aaj ke `ackLimiter` jaisa).

### 5.7 Kipps aur dashboard
- `leadService` ke contact tags mein: `family.visit_booked`/`family.joined` event ho toh `family-engaged`.
- Lead detail timeline pe `family.link_sent`, `family.opened`, `family.visit_booked` ke saaf labels.
- Score points list pe "Decision-maker: decision-makers will visit together 10/10" apne aap dikhega.

### 5.8 Riya ka prompt (haath se, Kipps dashboard mein)
Ek line jodni hai: *"Jab buyer kahe ki family/wife/husband/parents se puchna hai, us baat ke saath save_qualification call karo (decision_maker mein unke shabd), aur jawab ke `next` mein jo message ho woh bilkul waisa hi bhejo."*

### 5.9 Tests (aaj ke vitest pattern mein; DB tests PGlite pe, Neon pe nahi)
- Token: sahi token chale, chheda hua, ack token aur khaali token 404.
- `nextStep`: joint_absent pe link + step; OPTOUT/JUNK/visit booked pe nahi; `family.link_sent` ke baad step dobara nahi.
- Route: GET koi event nahi likhta; beacon `family.opened` likhta hai; slot tap lead ko HOT + VISIT_BOOKED karta hai aur escalation kholta hai; galat slot 400; OPTOUT lead pe tap kuch nahi karta; VISIT_BOOKED lead peeche nahi jaata.
- Demo buyer script + family tap = HOT (score test).

### 5.10 Demo script mein jagah
Judge script ka 3:55–4:25 wala handoff scene (jo pehle se "time kam ho toh skip" hai) isse badlo, ya 2:40 ke lead detail ke baad 30 sec. **Tumhara call.**

## 6. Builder pe chhoda
- Page ka exact copy aur styling (Hinglish, warm, 1 screen mein facts).
- Opens ko ek event + count rakhna ya har baar naya event.
- `sign` helper ko reuse karne ka tareeka (prefix/salt).
- Events ke timeline labels ki wording.

## 7. Risks
| Risk | Kya karein |
|---|---|
| Riya `next` wala message nahi bhejti (pehle bhi function calls skip kiye hain) | Demo se pehle 3 baar test. Na chale toh demo mein link dashboard ke lead page se copy karke dikhao ("rep bhi bhej sakta hai") |
| ngrok domain badla / band | Wahi checklist jo aaj hai. `PUBLIC_API_ORIGIN` = ngrok domain |
| Rep card Meta approval pe atka (131049) | Aaj ka fallback same: `card.undelivered` → `escalation.fast_tracked` |
| 4 din mein baaki kaam (rep_lead_assigned, timers e2e) ke saath clash | Ye feature unke **baad** shuru ho, ya voice note jaisa sab optional pehle kaato |
