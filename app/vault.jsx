"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronRight, CircleHelp, EyeOff, Gift,
  LockKeyhole, LogOut, Play, ShieldCheck, Snowflake, Sparkle, Sparkles, Square, Ticket, Wallet,
} from "lucide-react";
import { VaultDialog } from "./vault-dialog.jsx";
import { Organizer } from "./organizer.jsx";

const initial = { role: "guest", open: true, total: null };
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const rupees = (paise) => currency.format(paise / 100);

async function request(action, data) {
  const response = await fetch(`/api/vault/${action}`, data && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The vault is temporarily unavailable.");
  return result;
}

function Brand() {
  return <a href="#top" className="brand" aria-label="Secret Santa home">
    <span className="brand-mark"><Gift size={22} strokeWidth={1.6} /></span>
    <span><strong>Secret Santa</strong><small>THE OFFICE EXCHANGE</small></span>
  </a>;
}

function Header({ data, openDialog, signOut, busy }) {
  return <header className="site-header" id="top">
    <div className="header-inner">
      <Brand />
      <nav aria-label="Main navigation">
        {data.role !== "admin" && <a href="#how-it-works" className="header-guide"><CircleHelp size={16} /> How it works</a>}
        {data.role === "guest" ? <button className="button button-outline button-small" onClick={() => openDialog("signin")}>Sign in <ArrowUpRight size={15} /></button> :
          <button className="button button-outline button-small" disabled={busy} onClick={signOut}>Sign out <LogOut size={15} /></button>}
      </nav>
    </div>
  </header>;
}

const stars = Array.from({ length: 22 }, (_, i) => ({
  "--x": `${8 + i * 37 % 85}%`, "--y": `${6 + i * 43 % 84}%`, "--delay": `${i * -.273}s`,
  "--size": `${i % 4 === 0 ? 4 : 2}px`, "--duration": `${2.8 + i % 5 * .47}s`,
}));

function VaultStage({ data, phase, busy, stopReady, motion, onDraw, join }) {
  const { role, wish, match, spin, ready, open } = data;
  const spinning = Boolean(spin) && open && phase !== "reveal";
  const revealing = phase === "reveal";
  const stageClass = `vault-stage${role === "guest" ? " guest-stage" : ""}${spinning ? " is-spinning" : ""}${revealing ? " is-revealing" : ""}${match ? " is-matched" : ""}`;
  let status = "Sealed";
  let headline = "Who will you surprise?";
  let caption = "Join the exchange to unlock your draw.";

  if (match) {
    status = "Draw complete";
    headline = "Your draw is sealed.";
    caption = "Keep the surprise until gift day.";
  } else if (revealing) {
    status = "Unwrapping";
    headline = "A little festive magic…";
    caption = "Your recipient is being revealed.";
  } else if (!open) {
    status = "Paused";
    headline = "The draw is paused.";
    caption = "Your organizer will reopen the vault.";
  } else if (spinning) {
    status = "Spinning";
    headline = "The vault is spinning.";
    caption = ready ? "Press Stop when you feel the moment." : "Waiting for an eligible wishlist to be sealed.";
  } else if (wish) {
    status = ready ? "Ready to draw" : "Waiting for wishes";
    headline = ready ? "Ready to find your person?" : "The vault is warming up.";
    caption = ready ? "Press Start to set the vault in motion." : "Your draw opens when an eligible wishlist is ready.";
  } else if (role === "participant") {
    caption = "Seal your wishlist to unlock the draw.";
  }

  return <section className={stageClass} aria-label="Secret Santa draw room">
    <div className="stage-media" aria-hidden="true">
      {motion && (spinning || revealing) && <video src="/vault-loop.mp4" poster="/vault.webp" autoPlay muted loop playsInline disablePictureInPicture />}
    </div>
    <div className="stage-shade" aria-hidden="true" />
    <div className="stage-particles" aria-hidden="true">{stars.map((style, i) => <i key={i} style={style} />)}</div>
    <div className="stage-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <div className="stage-top">
      <span className="stage-label"><Sparkle size={14} /> SANTA’S WORKSHOP</span>
      <span className="stage-badge"><span /> {status}</span>
    </div>
    <div className="vault-orbits" aria-hidden="true"><i /><i /><i /><b /><b /><b /></div>
    <div className="reveal-flash" aria-hidden="true" />
    {match && <div className="match-envelope" aria-live="polite">
      <span className="envelope-seal" aria-hidden="true"><Gift size={24} strokeWidth={1.4} /></span>
      <span className="eyebrow"><Sparkle size={12} /> YOUR SECRET SANTA RECIPIENT</span>
      <strong>{match.name}</strong>
      {match.id && <span className="envelope-id">Participant {match.id}</span>}
    </div>}
    <div className="stage-bottom">
      <div className="stage-copy" aria-live="polite"><h2>{headline}</h2><p>{caption}</p></div>
      {role === "participant" && wish && !match && <div className="stage-actions">
        <button type="button" className="button button-gold" disabled={!ready || Boolean(spin) || busy} onClick={() => onDraw("start")}><Play size={15} fill="currentColor" /> Start</button>
        <button type="button" className="button button-glass" disabled={!spinning || !ready || !stopReady || busy} onClick={() => onDraw("stop")}><Square size={13} fill="currentColor" /> Stop</button>
      </div>}
      {role === "guest" && <button type="button" className="button button-gold stage-guest-join" onClick={join}>Join the exchange <ArrowRight size={16} /></button>}
    </div>
  </section>;
}

const stepDetails = [
  [Ticket, "Join the exchange", "Use your roster name and company email."],
  [Gift, "Seal your wishlist", "Add one gift idea up to ₹500."],
  [Sparkles, "Draw a name", "Spin, stop, and meet your recipient."],
];

function Steps({ data, openDialog, busy }) {
  const signedIn = data.role === "participant";
  const complete = [signedIn, Boolean(data.wish), Boolean(data.match)];
  const active = complete.indexOf(false);
  return <aside className="steps-card">
    <div className="card-top"><span className="eyebrow"><span className="tiny-star">✦</span> YOUR EXCHANGE</span><span className="card-icon" aria-hidden="true"><Snowflake size={18} strokeWidth={1.4} /></span></div>
    {data.match ? <>
      <h2>The gift brief</h2>
      <p className="card-intro">A wishlist sealed just for their Santa.</p>
      <div className="gift-slip">
        <div className="gift-slip-meta"><Gift size={16} /> <span>THEIR WISH</span></div>
        <strong>{data.match.wish.item}</strong>
        <span className="gift-price">{rupees(data.match.wish.paise)} estimated</span>
        {data.match.wish.note && <p>{data.match.wish.note}</p>}
      </div>
      <div className="card-action"><p className="card-foot"><EyeOff size={14} /> Their wishlist is private to you and the organizer.</p></div>
    </> : <>
      <h2>{signedIn ? `Hi, ${data.person.name.split(" ")[0]}.` : "Your ticket in"}</h2>
      <p className="card-intro">{signedIn ? `Participant ${data.person.id}` : "Three steps to a very good surprise."}</p>
      <ol className="steps">
        {stepDetails.map(([Icon, label, description], i) => <li className={`${i === active ? "step-active" : ""}${complete[i] ? " step-done" : ""}`} key={label}>
          <span className="step-icon">{complete[i] ? <Check size={18} /> : <Icon size={18} strokeWidth={1.7} />}</span>
          <span><strong>{label}</strong><small>{i === 1 && data.wish ? `${data.wish.item} · ${rupees(data.wish.paise)}` : description}</small></span>
        </li>)}
      </ol>
      <div className="card-action">
        {!signedIn && <button className="button button-primary button-wide" onClick={() => openDialog("signup")}>Join the exchange <ArrowRight size={17} /></button>}
        {signedIn && !data.wish && <button className="button button-primary button-wide" disabled={busy} onClick={() => openDialog("wishlist")}>Create my wishlist <ArrowRight size={17} /></button>}
        {signedIn && data.wish && <button className="button button-outline button-wide" disabled={busy} onClick={() => openDialog("wishlist")}>{data.wishLocked ? "View my wishlist" : "Edit my wishlist"} <ChevronRight size={17} /></button>}
        <p className="card-foot"><LockKeyhole size={13} /> Your draw is private.</p>
      </div>
    </>}
  </aside>;
}

function Guide() {
  return <section className="guide" id="how-it-works" aria-labelledby="guide-heading">
    <div className="guide-title"><span className="eyebrow"><Sparkle size={12} /> THE EXCHANGE GUIDE</span><h2 id="guide-heading">How it works</h2></div>
    <div className="guide-items">
      <div><span><Wallet size={18} /></span><strong>Keep it to ₹500</strong><p>Share one gift idea before you spin.</p></div>
      <div><span><Sparkles size={18} /></span><strong>One draw per person</strong><p>The vault reveals one unique recipient when you press Stop.</p></div>
      <div><span><ShieldCheck size={18} /></span><strong>Keep the secret</strong><p>Only you and the organizer can see the result of your draw.</p></div>
    </div>
  </section>;
}

export default function Vault() {
  const [data, setData] = useState(initial);
  const [dialog, openDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("");
  const [motion, setMotion] = useState(false);
  const [stopReady, setStopReady] = useState(false);
  const revision = useRef(0);
  const running = useRef(false);

  const refresh = useCallback(async (showError = false) => {
    if (running.current) return;
    const current = revision.current;
    try {
      const next = await request("state");
      if (current === revision.current && !running.current) {
        setData(next);
        if (showError) setError("");
      }
    } catch (err) {
      if (current === revision.current && showError) setError(err.message);
    }
  }, []);

  useEffect(() => {
    refresh(true);
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 6500);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setMotion(!preference.matches);
    onMotion();
    preference.addEventListener("change", onMotion);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      preference.removeEventListener("change", onMotion);
    };
  }, [refresh]);

  useEffect(() => {
    setStopReady(false);
    if (!data.spin) return;
    // Hold the control briefly even on a device whose clock is ahead of the server.
    const remaining = Math.min(1100, Math.max(160, 1100 - (Date.now() - Date.parse(data.spin.startedAt))));
    const timer = setTimeout(() => setStopReady(true), remaining);
    return () => clearTimeout(timer);
  }, [data.spin?.id, data.spin?.startedAt]);

  async function perform(action, fields = {}) {
    if (running.current) return;
    running.current = true;
    revision.current += 1;
    setBusy(true);
    setError("");
    try {
      const duration = action === "stop" && motion ? 1150 : 0;
      if (duration) setPhase("reveal");
      const next = await request(action, fields);
      if (duration) await new Promise((resolve) => setTimeout(resolve, duration));
      if (next.role) {
        setData(next);
        if (next.role === "guest") openDialog(null);
      }
      return next;
    } finally {
      setPhase("");
      running.current = false;
      setBusy(false);
    }
  }

  function run(action, fields) {
    return perform(action, fields).catch((err) => { setError(err.message); refresh(); });
  }

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Header data={data} openDialog={openDialog} busy={busy} signOut={() => run("sign-out")} />
    <main className="shell" id="main-content">
      {error && <p className="global-error" role="alert">{error}<button type="button" onClick={() => { setError(""); refresh(true); }} aria-label="Retry">Retry</button></p>}
      {data.role === "admin" ? <Organizer data={data} busy={busy} perform={perform} /> : <>
        <section className="hero" aria-labelledby="page-heading">
          <span className="hero-flake hero-flake-left" aria-hidden="true"><Snowflake strokeWidth={.65} /></span>
          <span className="hero-flake hero-flake-right" aria-hidden="true"><Snowflake strokeWidth={.65} /></span>
          <div className="hero-kicker eyebrow"><i /> <Sparkle size={13} fill="currentColor" /> THE OFFICE CHRISTMAS EXCHANGE <i /></div>
          <h1 id="page-heading">Secret <em>Santa</em><span>.</span></h1>
          <p>Make a Christmas wish, draw a name, and keep the surprise a secret.</p>
        </section>
        <div className="exchange-grid">
          <VaultStage data={data} phase={phase} busy={busy} stopReady={stopReady} motion={motion} onDraw={(action) => run(action, { spinId: data.spin?.id })} join={() => openDialog("signup")} />
          <Steps data={data} openDialog={openDialog} busy={busy} />
        </div>
        <div className="exchange-meta">
          <span><ShieldCheck size={15} /> Private draw <i /> <span>₹500 gift limit</span></span>
          <a href="#how-it-works">Exchange guide <ArrowDown size={13} /></a>
        </div>
        <Guide />
      </>}
    </main>
    <footer className="site-footer"><div className="footer-inner"><span><Snowflake size={14} /> Secret Santa · The Office Exchange</span>
      {data.role === "guest" && <button type="button" className="text-button" onClick={() => openDialog("admin")}>Organizer access <ArrowUpRight size={14} /></button>}
    </div></footer>
    {dialog && <VaultDialog key={dialog} mode={dialog} data={data} busy={busy} dismiss={() => openDialog(null)} perform={perform} />}
  </>;
}
