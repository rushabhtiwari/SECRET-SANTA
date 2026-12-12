import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { changeExchange, nameKey, normalizeEmail, normalizeName, validEmail } from "./db.mjs";
import { eligibleRecipients, MIN_SPIN_MS, pickRecipient } from "./matching.mjs";

export class ExchangeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const one = async (database, sql, params) => (await database.query(sql, params))[0];
const value = (input) => typeof input === "string" ? input : "";
const hash = (input) => createHash("sha256").update(input).digest("hex");
const equal = (left, right) => timingSafeEqual(Buffer.from(hash(left)), Buffer.from(hash(right)));
const upperId = (input) => value(input).trim().toUpperCase();
const codeHash = (email, code) => hash(`${email}:${code}:${process.env.SANTA_ADMIN_PASSWORD || "local-demo"}`);

export function localPreview(request) {
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname);
  return loopback && !process.env.VERCEL && !process.env.DATABASE_URL &&
    (process.env.NODE_ENV === "development" || process.env.SANTA_LOCAL_DEMO === "true");
}

function companyEmailDomain(demo) {
  return process.env.SANTA_COMPANY_DOMAIN?.trim().toLowerCase() || (demo ? "example.com" : "");
}

function employeeEmail(input, demo) {
  const email = normalizeEmail(value(input));
  const domain = companyEmailDomain(demo);
  if (!validEmail(email)) throw new ExchangeError("Enter a valid company email address.");
  if (domain && email.split("@").at(-1) !== domain) {
    throw new ExchangeError(`Use your company email address ending in @${domain}.`);
  }
  return email;
}

async function rateLimit(db, bucket, maximum, seconds) {
  const row = await one(db, `
    INSERT INTO auth_limits (bucket, attempts, expires_at)
    VALUES ($1, 1, now() + $2 * interval '1 second')
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN auth_limits.expires_at <= now() THEN 1 ELSE auth_limits.attempts + 1 END,
      expires_at = CASE WHEN auth_limits.expires_at <= now() THEN excluded.expires_at ELSE auth_limits.expires_at END
    RETURNING attempts`, [bucket, seconds]);
  if (row.attempts > maximum) throw new ExchangeError("Too many attempts. Please try again in a few minutes.", 429);
}

async function sendCode(email, code) {
  if (!process.env.RESEND_API_KEY || !process.env.SANTA_FROM_EMAIL) {
    throw new ExchangeError("Email delivery is unavailable. Contact the organizer.", 503);
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.SANTA_FROM_EMAIL,
      to: [email],
      subject: "Your Secret Santa sign-in code",
      text: `Your Gift Vault sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response?.ok) throw new ExchangeError("We could not send your code. Please try again shortly.", 503);
}

export async function requestCode(db, input, { demo, ip }) {
  const email = employeeEmail(input.email, demo);
  const signingUp = input.mode === "signup";
  const fullName = normalizeName(value(input.fullName));
  const id = upperId(input.participantId);
  if (signingUp && (!fullName || fullName.length > 100)) throw new ExchangeError("Enter your full name as it appears on the roster.");
  if (id && !/^[A-Z0-9-]{2,24}$/.test(id)) throw new ExchangeError("Enter the participant ID provided by your organizer.");
  await rateLimit(db, `send:${hash(email)}`, 5, 900);
  if (!demo) await rateLimit(db, `send-ip:${hash(ip)}`, 100, 300);

  const code = String(randomInt(10000000, 100000000));
  const participant = await changeExchange(db, async (tx) => {
    let person;
    if (signingUp) {
      const people = await tx.query("SELECT * FROM participants WHERE name_key = $1", [nameKey(fullName)]);
      person = people.find((row) => row.email === email);
      if (!person && id) person = people.find((row) => row.id === id);
      if (!person && !id && people.length === 1) [person] = people;
      if (person && id && person.id !== id) person = undefined;
      if (person && person.email !== email && (!demo || person.email)) person = undefined;
      if (demo && !person && people.length > 1 && !id) {
        throw new ExchangeError("More than one person has this name. Ask your organizer for your participant ID.");
      }
    } else {
      person = await one(tx, "SELECT * FROM participants WHERE email = $1", [email]);
    }
    if (!person) return null;
    await tx.query(`INSERT INTO sign_in_codes (email, participant_id, code_hash, expires_at)
      VALUES ($1, $2, $3, now() + interval '10 minutes')
      ON CONFLICT (email) DO UPDATE SET participant_id = excluded.participant_id,
        code_hash = excluded.code_hash, expires_at = excluded.expires_at, created_at = now(), attempts = 0`,
    [email, person.id, codeHash(email, code)]);
    return person;
  });

  if (!participant && demo) throw new ExchangeError("We could not find a spot for those details. Check the name, ID, or email you entered.");
  if (participant && !demo) {
    try {
      await sendCode(email, code);
    } catch (error) {
      await db.query("DELETE FROM sign_in_codes WHERE email = $1 AND code_hash = $2", [email, codeHash(email, code)]);
      throw error;
    }
  }
  return demo ? { previewCode: code } : {};
}

async function newSession(db, participantId, admin) {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM sessions WHERE expires_at <= now()");
  await db.query(`INSERT INTO sessions (token_hash, participant_id, is_admin, expires_at)
    VALUES ($1, $2, $3, now() + interval '7 days')`, [hash(token), participantId, admin]);
  return token;
}

export async function verifyCode(db, input, { demo }) {
  const email = employeeEmail(input.email, demo);
  const code = value(input.code).trim();
  if (!/^\d{8}$/.test(code)) throw new ExchangeError("Enter the eight-digit code.");
  const token = await changeExchange(db, async (tx) => {
    const row = await one(tx, "SELECT * FROM sign_in_codes WHERE email = $1 AND expires_at > now()", [email]);
    if (!row || row.attempts >= 5) return null;
    if (!equal(row.code_hash, codeHash(email, code))) {
      await tx.query("UPDATE sign_in_codes SET attempts = attempts + 1 WHERE email = $1", [email]);
      return null;
    }
    await tx.query("DELETE FROM sign_in_codes WHERE email = $1", [email]);
    const owned = await one(tx, "SELECT id FROM participants WHERE email = $1", [email]);
    if (owned && owned.id !== row.participant_id) return null;
    const person = await one(tx, `UPDATE participants SET email = $1, joined_at = coalesce(joined_at, now())
      WHERE id = $2 AND (email = $1 OR ($3::boolean AND email IS NULL)) RETURNING id`, [email, row.participant_id, demo]);
    return person && newSession(tx, person.id, false);
  });
  if (!token) throw new ExchangeError("That code is invalid or expired. Request a new code to try again.", 401);
  return token;
}

export async function adminSignIn(db, input, { demo, ip }) {
  const configuredEmail = process.env.SANTA_ADMIN_EMAIL || (demo ? "organizer@example.com" : "");
  const configuredPassword = process.env.SANTA_ADMIN_PASSWORD || (demo ? "VaultDemo-Only-2026!" : "");
  if (!configuredEmail || configuredPassword.length < 16) throw new ExchangeError("Organizer access has not been configured.", 503);
  await rateLimit(db, `organizer:${hash(ip)}`, 10, 900);
  const emailMatches = equal(normalizeEmail(value(input.email)), normalizeEmail(configuredEmail));
  const passwordMatches = equal(value(input.password), configuredPassword);
  if (!emailMatches || !passwordMatches) throw new ExchangeError("That email and password do not match.", 401);
  return newSession(db, null, true);
}

export async function readSession(db, token) {
  if (!token) return null;
  return one(db, "SELECT participant_id, is_admin FROM sessions WHERE token_hash = $1 AND expires_at > now()", [hash(token)]);
}

export async function signOut(db, token) {
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [hash(token)]);
}

function wish(row) {
  return row?.wish_item ? { item: row.wish_item, paise: row.wish_paise, note: row.wish_note || "" } : null;
}

const duplicateName = (person, people) => people.some((other) => other.id !== person.id && other.name_key === person.name_key);

export async function state(db, session, demo) {
  const [exchange] = await db.query("SELECT draw_open FROM exchange WHERE id = 1");
  const settings = { demo, companyDomain: companyEmailDomain(demo), open: exchange.draw_open };
  if (!session) {
    const counts = await one(db, "SELECT count(*)::int AS total FROM participants");
    return { ...settings, role: "guest", total: counts.total };
  }

  const people = await db.query("SELECT * FROM participants ORDER BY full_name, id");
  const assignments = await db.query("SELECT * FROM assignments");
  const base = { ...settings, total: people.length };
  if (session.is_admin) {
    const peopleById = new Map(people.map((person) => [person.id, person]));
    const drawsById = new Map(assignments.map((draw) => [draw.giver_id, draw]));
    const history = await db.query("SELECT * FROM reopen_log ORDER BY id DESC LIMIT 25");
    return {
      ...base, role: "admin",
      people: people.map((person) => {
        const draw = drawsById.get(person.id);
        const recipient = peopleById.get(draw?.recipient_id);
        return {
          id: person.id, name: person.full_name, email: person.email, joined: Boolean(person.joined_at),
          wish: wish(person), spinning: Boolean(person.spin_id),
          recipient: recipient && { id: recipient.id, name: recipient.full_name, drawnAt: draw.drawn_at },
        };
      }),
      history: history.map((row) => ({
        id: String(row.id), giver: peopleById.get(row.giver_id)?.full_name,
        recipient: peopleById.get(row.previous_recipient_id)?.full_name, at: row.reopened_at,
      })),
    };
  }

  const person = people.find(({ id }) => id === session.participant_id);
  const draw = assignments.find(({ giver_id: giver }) => giver === person.id);
  const recipient = people.find(({ id }) => id === draw?.recipient_id);
  const wishLocked = assignments.some(({ recipient_id: id }) => id === person.id);
  const ready = exchange.draw_open && Boolean(person.wish_item) && !draw && eligibleRecipients(person.id, people, assignments).length > 0;
  return {
    ...base, role: "participant", person: { id: person.id, name: person.full_name },
    wish: wish(person), wishLocked, ready,
    spin: person.spin_id && { id: person.spin_id, startedAt: person.spin_started_at },
    match: recipient && {
      name: recipient.full_name, id: duplicateName(recipient, people) ? recipient.id : null, wish: wish(recipient),
    },
  };
}

export function saveWish(db, participantId, input) {
  const item = value(input.item).trim();
  const price = value(input.price).trim();
  const note = value(input.note).trim();
  const paise = Math.round(Number(price) * 100);
  if (!item || item.length > 100) throw new ExchangeError("Add one gift idea of up to 100 characters.");
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(price) || paise < 1 || paise > 50000) {
    throw new ExchangeError("Enter an estimated price between ₹0.01 and ₹500.");
  }
  if (note.length > 280) throw new ExchangeError("Keep your gift note under 280 characters.");

  return changeExchange(db, async (tx) => {
    const locked = await one(tx, "SELECT 1 FROM assignments WHERE recipient_id = $1", [participantId]);
    if (locked) throw new ExchangeError("Your wishlist has already been shared with your Santa.", 409);
    await tx.query("UPDATE participants SET wish_item = $1, wish_paise = $2, wish_note = $3 WHERE id = $4", [item, paise, note, participantId]);
  });
}

export function spin(db, participantId, action, spinId) {
  return changeExchange(db, async (tx, exchange) => {
    const assignments = await tx.query("SELECT * FROM assignments");
    if (assignments.some(({ giver_id: giver }) => giver === participantId)) return;
    if (!exchange.draw_open) throw new ExchangeError("The organizer has paused the draw. Check back shortly.", 409);
    const people = await tx.query("SELECT * FROM participants");
    const person = people.find(({ id }) => id === participantId);
    if (!person.wish_item) throw new ExchangeError("Add your wishlist to unlock the draw.", 409);

    if (action === "stop") {
      if (!spinId || spinId !== person.spin_id) throw new ExchangeError("Press Start before stopping the vault.", 409);
      if (Date.now() - new Date(person.spin_started_at).getTime() < MIN_SPIN_MS) {
        throw new ExchangeError("Give the vault a moment to spin, then press Stop again.", 409);
      }
    } else if (person.spin_id) return;

    const eligible = eligibleRecipients(participantId, people, assignments);
    if (!eligible.length) throw new ExchangeError("The vault is waiting for more wishlists. Your draw is still available.", 409);
    if (action === "start") {
      await tx.query("UPDATE participants SET spin_id = $1, spin_started_at = now() WHERE id = $2", [randomUUID(), participantId]);
      return;
    }

    const recipient = pickRecipient(eligible, person.previous_recipient_id);
    await tx.query("INSERT INTO assignments (giver_id, recipient_id) VALUES ($1, $2)", [participantId, recipient.id]);
    await tx.query(`UPDATE participants SET spin_id = NULL, spin_started_at = NULL,
      previous_recipient_id = NULL WHERE id = $1`, [participantId]);
  });
}

export function setDrawOpen(db, open) {
  if (typeof open !== "boolean") throw new ExchangeError("Choose whether the draw is open or paused.");
  return changeExchange(db, (tx) => tx.query("UPDATE exchange SET draw_open = $1 WHERE id = 1", [open]));
}

export function reopenDraw(db, input) {
  const participantId = upperId(input.participantId);
  return changeExchange(db, async (tx) => {
    const person = await one(tx, "SELECT * FROM participants WHERE id = $1", [participantId]);
    if (!person) throw new ExchangeError("We could not find that participant.", 404);
    const assignment = await one(tx, "DELETE FROM assignments WHERE giver_id = $1 RETURNING recipient_id", [participantId]);
    if (!assignment && !person.spin_id) return;
    const previousId = assignment?.recipient_id || person.previous_recipient_id;
    await tx.query(`UPDATE participants SET spin_id = NULL, spin_started_at = NULL,
      previous_recipient_id = $1 WHERE id = $2`, [previousId, participantId]);
    await tx.query("INSERT INTO reopen_log (giver_id, previous_recipient_id) VALUES ($1, $2)", [participantId, assignment?.recipient_id || null]);
  });
}

export function saveParticipant(db, input) {
  const participantId = upperId(input.participantId);
  const name = normalizeName(value(input.fullName));
  const email = input.email ? employeeEmail(input.email, false) : null;
  return changeExchange(db, async (tx) => {
    if (email && await one(tx, "SELECT 1 FROM participants WHERE email = $1 AND id <> $2", [email, participantId])) {
      throw new ExchangeError("That email already belongs to another roster entry.", 409);
    }
    if (participantId) {
      const person = await one(tx, "SELECT * FROM participants WHERE id = $1", [participantId]);
      if (!person) throw new ExchangeError("We could not find that participant.", 404);
      if (person.joined_at) throw new ExchangeError("This participant has already verified their email.", 409);
      await tx.query("UPDATE participants SET email = $1 WHERE id = $2", [email, participantId]);
      await tx.query("DELETE FROM sign_in_codes WHERE participant_id = $1", [participantId]);
      return;
    }
    if (!name || name.length > 100) throw new ExchangeError("Enter the participant's full name.");
    if (await one(tx, "SELECT 1 FROM assignments LIMIT 1")) {
      throw new ExchangeError("The roster is sealed once the first assignment is drawn.", 409);
    }
    const people = new Set((await tx.query("SELECT id FROM participants")).map(({ id }) => id));
    let index = people.size + 1;
    const formatId = (number) => `SS-${String(number).padStart(3, "0")}`;
    while (people.has(formatId(index))) index += 1;
    await tx.query("INSERT INTO participants (id, full_name, name_key, email) VALUES ($1, $2, $3, $4)",
      [formatId(index), name, nameKey(name), email]);
  });
}
