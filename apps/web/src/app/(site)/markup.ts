// Static landing markup, rendered once on the server. public/landing/site.js animates it after hydration,
// so React must never re-render this subtree (it is plain HTML, not JSX, on purpose).
export const landingMarkup = `
<canvas id="bg" aria-hidden="true"></canvas>

<header class="nav" id="nav" data-tone="dark">
  <div class="w">
    <a class="logo" href="#top"><i></i>chhaano</a>
    <nav aria-label="Main"><a href="#flow">How it works</a><a href="#agent">Agent</a><a href="#card">Rep card</a><a href="#numbers">Numbers</a></nav>
    <a class="btn acc" href="#pilot">Request a pilot</a>
  </div>
  <div class="prog" id="prog"></div>
</header>

<main id="top">
<section class="hero" data-tone="dark" style="--sb:#0A0A0A">
  <div class="w">
    <div>
      <span class="tag rv"><i class="live"></i>WhatsApp sales agent for real estate</span>
      <h1 id="h1">Your agent qualifies 500 leads. Your rep calls the 15 who are ready.</h1>
      <p class="lede rv" style="--d:.5s">chhaano chats with every lead in Hinglish on WhatsApp, merges duplicates, parks junk and scores the rest. Hot buyers reach your rep's phone in seconds, with a card that says why.</p>
      <div class="ctas rv" style="--d:.65s">
        <a class="btn acc" href="#pilot">Request a pilot <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
        <a class="btn glass" href="#flow">See the workflow</a>
      </div>
      <div class="proof rv" style="--d:.8s">
        <div><b>~5 min</b><span>to first reply on WhatsApp</span></div>
        <div><b>0</b><span>CRMs to replace</span></div>
        <div><b>Hinglish</b><span>chat, plus a voice call fallback</span></div>
      </div>
    </div>

    <div class="stage">
      <div class="con" id="con">
        <div class="ctop">
          <span class="t"><i class="live"></i>agent · live run</span>
          <div class="scn" role="group" aria-label="Choose a sample lead">
            <button data-s="0" aria-pressed="true">Priya · hot</button>
            <button data-s="1" aria-pressed="false">Rohit · junk</button>
            <button data-s="2" aria-pressed="false">Arjun · warm</button>
          </div>
        </div>
        <div class="cbody">
          <div class="chat">
            <div class="chead"><span class="av">SR</span><div><b>Skyline Residences</b><small id="who">with Priya · WhatsApp</small></div></div>
            <div class="msgs" id="msgs" aria-live="polite"></div>
          </div>
          <div class="trace">
            <h4>Agent trace</h4>
            <ol class="log" id="log"></ol>
            <div class="meter">
              <div class="row"><span>lead_score</span><span class="sc" id="sc">—</span></div>
              <div class="bar"><i id="bar"></i></div>
              <div class="row"><span>route</span><span class="tier" id="tier">pending</span></div>
            </div>
          </div>
        </div>
      </div>
      <p class="cnote">Sample leads and chats. Numbers are 555 and names are made up.</p>
    </div>
  </div>
</section>

<section id="flow" data-tone="light" style="--sb:#FFFFFF" aria-labelledby="flow-h">
  <div class="pin" id="flowpin" style="--ph:320vh">
    <div class="stick">
      <div class="w">
        <div class="flowhead">
          <div>
            <span class="tag">How it works</span>
            <h2 id="flow-h" style="margin-top:14px">Five steps between a form fill and a phone call.</h2>
          </div>
          <div class="ticker">
            <div class="stepper"><small>Now showing</small><span class="sn" id="sn">WhatsApp agent</span><div class="sbar"><i id="sbar"></i></div></div>
            <div>Leads in<b id="tin">0</b></div><div class="h">Hot<b id="thot">0</b></div>
          </div>
        </div>
        <div class="flow" id="flowbox">
          <canvas id="fc" aria-hidden="true"></canvas>
          <button class="node" data-n="0" aria-pressed="false"><b>Lead comes in</b><span>Web form or your Excel sheet</span></button>
          <button class="node" data-n="1" aria-pressed="false"><b>Clean + dedupe</b><span>One phone, one contact</span></button>
          <button class="node" data-n="2" aria-pressed="false"><b>Kipps Contacts</b><span>Saved with custom fields</span></button>
          <button class="node" data-n="3" aria-pressed="true"><b>WhatsApp agent</b><span>Hinglish chat, 6–8 turns</span></button>
          <button class="node" data-n="4" aria-pressed="false"><b>Score + route</b><span>0–100, fixed rules</span></button>
          <button class="node o hot" data-n="5" aria-pressed="false"><i></i><b>Hot</b><span>Card to rep</span><em id="c0">0</em></button>
          <button class="node o warm" data-n="6" aria-pressed="false"><i></i><b>Warm</b><span>Floor plan, nudge</span><em id="c1">0</em></button>
          <button class="node o cold" data-n="7" aria-pressed="false"><i></i><b>Cold</b><span>Monthly re-score</span><em id="c2">0</em></button>
          <button class="node o junk" data-n="8" aria-pressed="false"><i></i><b>Junk</b><span>Tagged, parked</span><em id="c3">0</em></button>
        </div>
        <div class="detail" id="detail" aria-live="polite">
          <div><h3 id="dh">WhatsApp agent</h3><p id="dp">An approved Hinglish opener with reply buttons, then six to eight short turns: BHK, budget, timeline, loan and who decides.</p></div>
          <div><p class="k">Runs on</p><p class="v" id="dr">Kipps WhatsApp template, AI agent, Jump to Flow buttons</p></div>
          <div><p class="k">Writes</p><p class="v" id="dw">budget, bhk, timeline_months, loan_status, decision_maker</p></div>
        </div>
        <p class="fnote">Scroll to walk through the steps. The dots play an illustrative split of 500 leads; the 2–3% hot rate is a field estimate from a sales professional.</p>
      </div>
    </div>
  </div>
</section>

<section class="band" id="agent" data-tone="dark" style="--sb:#0A0A0A" aria-labelledby="ag-h">
  <div class="w">
    <div class="ahead">
      <div><span class="tag rv">What the agent does</span>
      <h2 id="ag-h" class="scrub" style="margin-top:16px">It does the dull part of pre-sales, on every lead, at any hour.</h2></div>
      <p class="sub">Seven jobs a pre-sales telecaller does by hand today. All of them run inside one Kipps.AI and n8n workflow, so your team has nothing new to log in to.</p>
    </div>
    <div class="bento">
      <article class="tile t4 rv">
        <h3>Talks like your best telecaller</h3>
        <p>Short Hinglish turns with tap-to-answer buttons. It asks what a good rep asks, and stops when the lead wants a person.</p>
        <div class="viz"><div class="tw"><span id="tw"></span><i class="caret"></i></div><div class="qr" id="qr" aria-hidden="true"></div></div>
      </article>
      <article class="tile t2 rv">
        <h3>Calls when the chat goes quiet</h3>
        <p>No reply for a day? A voice agent calls in Hindi or Hinglish.</p>
        <div class="viz"><div class="wave" id="wave"></div><div class="callrow"><span>outbound call</span><span id="ct">00:00</span></div></div>
      </article>
      <article class="tile t2 rv">
        <h3>Merges duplicates</h3>
        <p>Same buyer from the form and the sheet becomes one contact.</p>
        <div class="viz"><div class="merge"><div class="a">+91 555 010 2299<small>web form</small></div><div class="b">Priya Mehta<em>enquiries ×2</em></div><div class="c">+91 555 010 2299<small>excel</small></div></div></div>
      </article>
      <article class="tile t2 rv">
        <h3>Escalates if the rep is busy</h3>
        <p>No "Call kar liya" tap in 15 minutes, the card goes to a backup rep.</p>
        <div class="viz"><div class="ring"><svg viewBox="0 0 86 86"><circle class="bg" cx="43" cy="43" r="36"/><circle class="fg" id="rg" cx="43" cy="43" r="36"/></svg><div><b id="rt">15:00</b><span id="rs">waiting for the rep</span></div></div></div>
      </article>
      <article class="tile t2 rv">
        <h3>Re-scores cold leads</h3>
        <p>Buyers take 12–18 months. A monthly nudge, and a reply sends them back through scoring.</p>
        <div class="viz"><div class="resc"><b id="rn">18</b><span class="tier" id="rtier" style="background:var(--line);color:var(--ink)">cold</span></div></div>
      </article>
      <article class="tile t3 rv">
        <h3>Logs everything</h3>
        <p>Every lead, score, call outcome and transcript lands in a Google Sheet you can audit.</p>
        <div class="viz"><div class="sheet"><div><span>lead</span><span>score</span><span>tier</span><span>call</span></div><div><span>Priya M.</span><span>86</span><span>hot</span><span>rep called</span></div><div><span>Arjun K.</span><span>58</span><span>warm</span><span>—</span></div><div><span>Vikram R.</span><span>41</span><span>warm</span><span>voicemail</span></div><div><span>Rohit S.</span><span>—</span><span>junk</span><span>—</span></div></div></div>
      </article>
      <article class="tile t3 rv">
        <h3>Decides with rules you can read</h3>
        <p>The model extracts; fixed rules decide. Junk first, then a booked visit, then a score of 76 or more and a timeline under three months. Every Hot has a reason.</p>
        <div class="viz"><div class="pills"><span>junk? <small>no</small></span><span>visit booked <small>yes</small></span><span>score ≥ 76 <small>86</small></span><span>timeline ≤ 3 mo <small>yes</small></span></div></div>
      </article>
    </div>
  </div>
</section>

<section id="card" data-tone="light" style="--sb:#F0F0F0" aria-labelledby="cd-h">
  <div class="pin" id="cardpin" style="--ph:260vh">
    <div class="stick">
      <div class="w cardgrid">
        <div class="pstage">
          <div class="phone" id="phone" aria-label="Sample hot buyer card on the rep's WhatsApp">
            <div class="pscr">
              <div class="toast" id="toast"><i></i>New hot buyer · Skyline 3BHK</div>
              <div class="chead"><span class="av">CH</span><div><b>chhaano alerts</b><small>to Rahul, sales</small></div></div>
              <div class="pbody">
                <div class="hc">
                  <div class="tp"><span>Hot buyer</span><b id="hcs">0</b></div>
                  <div class="nm">Priya Mehta · Skyline 3BHK</div>
                  <dl>
                    <div class="r"><dt>Budget</dt><dd>₹1–1.5 Cr · 3BHK</dd></div>
                    <div class="r"><dt>Moving</dt><dd>In 0–3 months</dd></div>
                    <div class="r"><dt>Loan</dt><dd>Pre-approved</dd></div>
                    <div class="r"><dt>Decides</dt><dd>With spouse</dd></div>
                    <div class="r"><dt>Visit</dt><dd>Sat, 11:00 · confirmed</dd></div>
                  </dl>
                  <div class="cb">Call +91 555 010 2299</div>
                  <div class="cb o" id="callk">Call kar liya</div>
                </div>
                <p class="sys">No tap in 15 minutes and this card goes to the backup rep.</p>
              </div>
            </div>
          </div>
        </div>
        <div>
          <span class="tag">The handoff</span>
          <h2 id="cd-h" style="margin-top:16px">Your rep gets a card, not a dashboard.</h2>
          <p class="sub">It lands on the WhatsApp they already use. Everything needed for the first call is on it, and one tap dials the buyer.</p>
          <ul class="why" id="why">
            <li><b>Budget + BHK</b><span>So the rep opens with the right unit, not a brochure.</span></li>
            <li><b>Timeline</b><span>The strongest signal for who books this quarter.</span></li>
            <li><b>Loan</b><span>Pre-approved buyers move faster.</span></li>
            <li><b>Who decides</b><span>Bring the spouse or parents to the site visit.</span></li>
            <li><b>Visit slot</b><span>Booked in the chat, confirmed, with a reminder.</span></li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="band nums" id="numbers" data-tone="dark" style="--sb:#0A0A0A" aria-labelledby="nm-h">
  <div class="w">
    <h2 id="nm-h" class="rv">Speed and sorting decide who gets the booking.</h2>
    <p class="sub rv" style="--d:.1s">Most paid leads never get a real conversation, and the ones that do go to whoever replies first.</p>
    <div class="ng">
      <div class="rv" style="--d:.05s"><b><span class="ct" data-to="2">2</span>–<span class="ct" data-to="3">3</span>%</b><p>of leads are genuinely interested</p><small>Field estimate, real-estate sales professional</small></div>
      <div class="rv" style="--d:.15s"><b><span class="ct" data-to="8">8</span>×</b><p>better odds when the first reply comes within 5 minutes</p><small>Vendor claim, <a href="https://realatic.com/blog/real-estate-lead-conversion-benchmarks-india-2026/" target="_blank" rel="noopener">Realatic</a></small></div>
      <div class="rv" style="--d:.25s"><b>4–<span class="ct" data-to="9">9</span></b><p>brokers call the same buyer within 30 minutes of a portal form</p><small>Vendor claim, <a href="https://optimizedgrowth.com/real-estate-marketing/blog/exclusive-vs-non-exclusive-real-estate-leads/" target="_blank" rel="noopener">Optimized Growth</a></small></div>
      <div class="rv" style="--d:.35s"><b>12–<span class="ct" data-to="18">18</span></b><p>months from first enquiry to booking</p><small>Vendor claim, <a href="https://www.sell.do/blog/sources-for-lead-generation-for-real-estate-agents-methods-and-ideas" target="_blank" rel="noopener">Sell.Do</a></small></div>
    </div>
  </div>
  <div class="bigm" aria-hidden="true"><span class="bigt" id="bigt">500 leads in → 15 buyers out · 500 leads in → 15 buyers out · </span></div>
</section>

<section class="band" id="stack" data-tone="light" style="--sb:#FFFFFF" aria-labelledby="sk-h">
  <div class="w">
    <span class="tag rv">Built on</span>
    <h2 id="sk-h" class="rv" style="margin-top:16px">Runs on Kipps.AI, with n8n for the glue.</h2>
  </div>
  <div class="mq">
    <div class="mrow"><div class="mtrack" data-dir="1"><span>
      <i class="pill">Kipps Contacts <small>save</small></i><i class="pill">WhatsApp Agent <small>chat</small></i><i class="pill">Lead Qualification <small>score</small></i><i class="pill">Router <small>decide</small></i><i class="pill">WhatsApp Notification <small>hot card</small></i><i class="pill">Assign to Human <small>handoff</small></i><i class="pill">Voice Agent <small>call</small></i><i class="pill">Tag Contact <small>junk / cold</small></i>
    </span></div></div>
    <div class="mrow"><div class="mtrack" data-dir="-1"><span>
      <i class="pill">n8n Form Trigger <small>intake</small></i><i class="pill">Code node <small>clean +91</small></i><i class="pill">Data table <small>dedupe</small></i><i class="pill">Webhook <small>Kipps events</small></i><i class="pill">Wait <small>15 min timer</small></i><i class="pill">Schedule <small>monthly re-score</small></i><i class="pill">Google Sheets <small>audit log</small></i>
    </span></div></div>
  </div>
</section>

<section class="band cta" id="pilot" data-tone="dark" style="--sb:#0A0A0A" aria-labelledby="pl-h">
  <div class="w">
    <div><h2 id="pl-h" class="scr" aria-label="Send us your next 500 leads.">Send us your next 500 leads.</h2><p class="sub rv">We're setting up a few brokers and channel partners for the pilot. Bring the Excel sheet; we'll show you your 15.</p></div>
    <form id="f" novalidate class="rv" style="--d:.1s">
      <label for="em">Work email</label>
      <input id="em" type="email" placeholder="you@yourfirm.in" autocomplete="email">
      <button class="btn acc mag" id="mag" type="submit">Request a pilot</button>
      <p id="msg" aria-live="polite"></p>
    </form>
  </div>
</section>
</main>

<footer data-tone="dark" style="--sb:#0A0A0A"><div class="w"><span>chhaano · AI pre-sales for real estate</span><span>Kipps.AI Agentic AI Hackathon, Season 2 · Sales track</span></div></footer>
`;
