"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Gift, LockKeyhole, Sparkle, Ticket, X } from "lucide-react";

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

export function VaultDialog({ mode, data, busy, dismiss, perform }) {
  const [error, setError] = useState("");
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
      const action = wishlist ? "wishlist" : admin ? "admin-sign-in" : "sign-in";
      await perform(action, fields);
      dismiss();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  }

  const title = wishlist ? "My wishlist" : admin ? "Organizer sign in" : signup ? "Join the exchange" : "Welcome back";
  const emailPlaceholder = !admin && data.companyDomain ? `you@${data.companyDomain}` : "you@company.com";
  const icon = wishlist ? Gift : admin ? LockKeyhole : Ticket;
  const wish = data.wish;
  const locked = wishlist && data.wishLocked;
  return <DialogFrame title={title} icon={icon} eyebrow={wishlist ? "SEALED WISHES" : admin ? "ORGANIZER ACCESS" : "YOUR VAULT TICKET"} dismiss={close}>
    {wishlist ? <p className="dialog-intro">{locked ? "Your wishlist has been shared with your Santa." : "Give your Santa one idea they can find for ₹500 or less."}</p> :
      <p className="dialog-intro">{admin ? "Manage participants and the draw from the organizer dashboard." :
        "Enter your full name and company email as listed by the organizer."}</p>}
    {data.demo && !admin && !wishlist && <p className="dialog-intro">Local preview · Use firstname.lastname@{data.companyDomain} unless your organizer assigned another address.</p>}
    <form className="form-stack" onSubmit={submit}>
      {wishlist ? <>
        <Field label="Gift idea" name="item" placeholder="A pocket notebook, a desk plant…" maxLength={100} required readOnly={locked} defaultValue={wish?.item} autoFocus />
        <Field label="Estimated price (₹)" name="price" type="number" min="0.01" max="500" step="0.01" placeholder="350" readOnly={locked} defaultValue={wish ? wish.paise / 100 : undefined} required />
        <label className="field"><span>Note <small>Optional</small></span><textarea name="note" placeholder="A favorite color, size, or where to look" maxLength={280} rows={3} defaultValue={wish?.note} readOnly={locked} /></label>
      </> : <>
        {!admin && <Field label="Full name" name="fullName" autoComplete="name" placeholder="As it appears on the office roster" maxLength={100} required autoFocus />}
        <Field label={admin ? "Organizer email" : "Company email"} name="email" type="email" autoComplete="email" placeholder={emailPlaceholder} maxLength={254} required autoFocus={admin} />
        {admin && <Field label="Password" name="password" type="password" autoComplete="current-password" required />}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!locked && <button className="button button-primary button-wide" disabled={working || busy}>
        {working ? "One moment…" : wishlist ? "Seal my wishlist" : admin ? "Sign in as organizer" : "Enter the vault"} <ArrowRight size={17} />
      </button>}
      {locked && <button type="button" className="button button-outline button-wide" onClick={close}>Done</button>}
    </form>
  </DialogFrame>;
}
