"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, Gift, LockKeyhole, Mail, Sparkle, Ticket, X } from "lucide-react";

export function DialogFrame({ icon: Icon, title, eyebrow, dismiss, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector(".form-stack input")?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={ref} className="dialog" aria-labelledby="vault-dialog-title" onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => { if (event.target === ref.current) dismiss(); }}>
    <div className="dialog-content">
      <button type="button" className="icon-button dialog-close" onClick={dismiss} aria-label="Close dialog"><X size={20} /></button>
      <span className="dialog-icon"><Icon size={24} strokeWidth={1.6} /></span>
      <div className="eyebrow"><Sparkle size={12} /> {eyebrow}</div>
      <h2 id="vault-dialog-title">{title}</h2>
      {children}
    </div>
  </dialog>;
}

function Field({ label, ...props }) {
  return <label className="field"><span>{label}</span><input {...props} /></label>;
}

export function VaultDialog({ mode, data, busy, dismiss, changeMode, perform }) {
  const [error, setError] = useState("");
  const [verification, setVerification] = useState(null);
  const [working, setWorking] = useState(false);
  const signup = mode === "signup";
  const wishlist = mode === "wishlist";
  const admin = mode === "admin";
  const close = () => { if (!working && !busy) dismiss(); };

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setWorking(true);
    try {
      if (wishlist || admin || verification) {
        const action = wishlist ? "wishlist" : admin ? "admin-sign-in" : "verify-code";
        await perform(action, verification ? { ...fields, email: verification.email } : fields);
        dismiss();
      } else {
        const response = await perform("request-code", { ...fields, mode });
        setVerification({ email: fields.email.trim(), previewCode: response.previewCode });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  }

  const verificationTitle = verification?.previewCode ? "Your verification code" : "Check your inbox";
  const title = wishlist ? "My wishlist" : admin ? "Organizer sign in" : verification ? verificationTitle : signup ? "Join the exchange" : "Welcome back";
  const emailPlaceholder = !admin && data.companyDomain ? `you@${data.companyDomain}` : "you@company.com";
  const emailHint = data.companyDomain ? `Use your @${data.companyDomain} address.` : "Use your company email address.";
  const icon = wishlist ? Gift : admin ? LockKeyhole : verification ? Mail : Ticket;
  const wish = data.wish;
  const locked = wishlist && data.wishLocked;
  return <DialogFrame title={title} icon={icon} eyebrow={wishlist ? "SEALED WISHES" : admin ? "ORGANIZER ACCESS" : "YOUR VAULT TICKET"} dismiss={close}>
    {wishlist ? <p className="dialog-intro">{locked ? "Your wishlist has been shared with your Santa." : "Give your Santa one idea they can find for ₹500 or less."}</p> :
      verification ? <p className="dialog-intro">Enter the eight-digit code for <strong>{verification.email}</strong>.</p> :
        <p className="dialog-intro">{admin ? "Manage participants and the draw from the organizer dashboard." : emailHint}</p>}
    {!verification && !wishlist && !admin && data.demo && <p className="preview-code">Your verification code will appear here in the local preview.</p>}
    {verification?.previewCode && <p className="preview-code">Local preview code <strong>{verification.previewCode}</strong></p>}
    <form className="form-stack" onSubmit={submit} key={verification ? "verify" : mode}>
      {wishlist ? <>
        <Field label="Gift idea" name="item" placeholder="A pocket notebook, a desk plant…" maxLength={100} required readOnly={locked} defaultValue={wish?.item} autoFocus />
        <Field label="Estimated price (₹)" name="price" type="number" min="0.01" max="500" step="0.01" placeholder="350" readOnly={locked} defaultValue={wish ? wish.paise / 100 : undefined} required />
        <label className="field"><span>Note <small>Optional</small></span><textarea name="note" placeholder="A favorite color, size, or where to look" maxLength={280} rows={3} defaultValue={wish?.note} readOnly={locked} /></label>
      </> : verification ? <Field label="Verification code" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} placeholder="00000000" required autoFocus /> : <>
        {signup && <Field label="Full name" name="fullName" autoComplete="name" placeholder="As it appears on the office roster" maxLength={100} required autoFocus />}
        <Field label={admin ? "Organizer email" : "Company email"} name="email" type="email" autoComplete="email" placeholder={emailPlaceholder} maxLength={254} required autoFocus={!signup} />
        {admin && <Field label="Password" name="password" type="password" autoComplete="current-password" required />}
        {signup && <details className="participant-id"><summary>I have a participant ID <ChevronDown size={15} /></summary><Field label="Participant ID" name="participantId" placeholder="SS-001" maxLength={24} /></details>}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!locked && <button className="button button-primary button-wide" disabled={working || busy}>
        {working ? "One moment…" : wishlist ? "Seal my wishlist" : admin ? "Sign in as organizer" : verification ? "Verify and enter" : data.demo ? "Show my code" : "Send me a code"} <ArrowRight size={17} />
      </button>}
      {locked && <button type="button" className="button button-outline button-wide" onClick={close}>Done</button>}
    </form>
    {verification && <button type="button" className="text-button dialog-link" disabled={working} onClick={() => { setVerification(null); setError(""); }}><ArrowLeft size={14} /> Back to email</button>}
    {!verification && !wishlist && !admin && <p className="dialog-switch">{signup ? "Already joined?" : "Here for the first time?"} <button type="button" className="text-button" disabled={working} onClick={() => changeMode(signup ? "signin" : "signup")}>{signup ? "Sign in" : "Join the exchange"}</button></p>}
  </DialogFrame>;
}
