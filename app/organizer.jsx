"use client";

import { useState } from "react";
import { ArrowRight, Gift, LockKeyhole, Mail, Pause, Play, Plus, RotateCcw, Search, Settings2, Sparkle, Users } from "lucide-react";
import { DialogFrame } from "./vault-dialog.jsx";

function RosterDialog({ selection, busy, dismiss, onSubmit }) {
  const [error, setError] = useState("");
  const reopening = selection.type === "reopen";
  const person = selection.person;
  const title = reopening ? "Reopen this draw?" : person ? "Manage company email" : "Add a participant";
  return <DialogFrame title={title} icon={reopening ? RotateCcw : person ? Mail : Users} eyebrow="ORGANIZER CONTROLS" dismiss={() => { if (!busy) dismiss(); }}>
    {reopening && <p className="dialog-intro">{person.name} will be able to spin again. {person.recipient ? `${person.recipient.name} will return to the draw pool.` : "Their active spin will be cleared."}</p>}
    {person && !reopening && <p className="dialog-intro">{person.name} · {person.id}. Leave the email blank to disable entry.</p>}
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault();
      const input = Object.fromEntries(new FormData(event.currentTarget));
      try {
        await onSubmit(reopening ? "reopen" : "save-participant", { ...input, participantId: person?.id });
        dismiss();
      } catch (err) {
        setError(err.message);
      }
    }}>
      {!person && <label className="field"><span>Full name</span><input name="fullName" maxLength={100} required autoFocus /></label>}
      {!reopening && <label className="field"><span>Company email <small>Optional</small></span><input type="email" name="email" defaultValue={person?.email || ""} maxLength={254} placeholder="you@company.com" autoFocus={Boolean(person)} /></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{reopening ? "Reopen draw" : "Save participant"} <ArrowRight size={17} /></button>
    </form>
  </DialogFrame>;
}

export function Organizer({ data, busy, perform }) {
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const people = data.people;
  const joined = people.filter(({ joined: isJoined }) => isJoined).length;
  const wished = people.filter(({ wish }) => wish).length;
  const matched = people.filter(({ recipient }) => recipient).length;
  const query = search.trim().toLowerCase();
  const results = people.filter((person) => [person.name, person.id, person.email, person.recipient?.name].some((entry) => entry?.toLowerCase().includes(query)));

  async function action(name, fields, success) {
    setError("");
    setMessage("");
    const response = await perform(name, fields);
    if (response) setMessage(success);
  }

  return <section className="organizer">
    <div className="admin-heading">
      <div><span className="eyebrow"><Settings2 size={14} /> ORGANIZER DASHBOARD</span><h1>The control <em>room.</em></h1><p>Set company emails for roster access, control the draw, and see every assignment.</p></div>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => action("draw-status", { open: !data.open }, data.open ? "Draw paused." : "Draw is open.").catch((err) => setError(err.message))}>{data.open ? <Pause size={16} /> : <Play size={16} />} {data.open ? "Pause draw" : "Open draw"}</button>
    </div>
    <div className="admin-counts">
      {[[Users, "Roster", data.total], [Mail, "Joined", joined], [Gift, "Wishlists", wished], [Sparkle, "Draws complete", matched]].map(([Icon, label, count]) => <div key={label}><Icon size={19} /><span>{label}</span><strong>{count}</strong></div>)}
    </div>
    {message && <p className="admin-message" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="roster-table" aria-labelledby="roster-heading">
      <div className="roster-header">
        <div><span className={`admin-status ${data.open ? "status-open" : ""}`}><i /> {data.open ? "Draw open" : "Draw paused"}</span><h2 id="roster-heading">Participants</h2></div>
        <div className="roster-actions">
          <label className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, ID, or email" aria-label="Search participants" /></label>
          {!matched && <button type="button" className="button button-outline" disabled={busy} onClick={() => setSelection({ type: "add" })}><Plus size={16} /> Add participant</button>}
        </div>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Participant</th><th>Company email</th><th>Wishlist</th><th>Recipient</th><th>Action</th></tr></thead>
        <tbody>
          {results.map((person) => <tr key={person.id}>
            <td><strong>{person.name}</strong><small>{person.id}</small></td>
            <td>{person.email || "—"}<small>{person.emailOnRoster ? (person.joined ? "Joined" : "Ready to enter") : "Needs roster email"}</small></td>
            <td>{person.wish ? <><strong>{person.wish.item}</strong><small>₹{(person.wish.paise / 100).toLocaleString("en-IN")}{person.wish.note ? ` · ${person.wish.note}` : ""}</small></> : "—"}</td>
            <td>{person.recipient ? <><strong>{person.recipient.name}</strong><small>{person.recipient.id}</small></> : person.spinning ? "Spinning" : "—"}</td>
            <td className="row-actions">
              <div>
                <button className="text-button" disabled={busy} onClick={() => setSelection({ type: "email", person })}><Mail size={14} /> {person.emailOnRoster ? "Edit email" : "Set email"}</button>
                {(person.recipient || person.spinning) && <button className="text-button" disabled={busy} onClick={() => setSelection({ type: "reopen", person })}><RotateCcw size={14} /> Reopen</button>}
              </div>
            </td>
          </tr>)}
          {!results.length && <tr><td colSpan="5">{query ? "No matching participants." : "Add participants to start setting up the exchange."}</td></tr>}
        </tbody>
      </table></div>
    </section>
    {data.history.length > 0 && <section className="reopen-history"><span className="eyebrow"><LockKeyhole size={13} /> ORGANIZER ONLY</span><h2>Reopened draws</h2>
      <ul>{data.history.map((row) => <li key={row.id}><strong>{row.giver}</strong><span>{row.recipient ? `Released ${row.recipient}` : "Cleared an active spin"}</span><time dateTime={row.at}>{new Date(row.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</time></li>)}</ul>
    </section>}
    {selection && <RosterDialog selection={selection} busy={busy} dismiss={() => setSelection(null)} onSubmit={(name, fields) => action(name, fields, name === "reopen" ? "Draw reopened." : "Roster updated.")} />}
  </section>;
}
