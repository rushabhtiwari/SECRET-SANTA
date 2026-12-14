import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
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
  if (!domain) throw new ExchangeError("The organizer has not configured a company email domain.", 503);
  if (email.split("@").at(-1) !== domain) {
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

async function newSession(db, participantId, admin) {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM sessions WHERE expires_at <= now()");
  await db.query(`INSERT INTO sessions (token_hash, participant_id, is_admin, expires_at)
    VALUES ($1, $2, $3, now() + interval '7 days')`, [hash(token), participantId, admin]);
  return token;
}

export async function participantSignIn(db, input, { demo, ip }) {
  const email = employeeEmail(input.email, demo);
  const fullName = normalizeName(value(input.fullName));
  if (!fullName || fullName.length > 100) throw new ExchangeError("Enter your full name as it appears on the roster.");
  await rateLimit(db, "entry:" + hash(email), 10, 900);
  if (!demo) await rateLimit(db, "entry-ip:" + hash(ip), 100, 300);

  return changeExchange(db, async (tx) => {
    const person = await one(tx, `UPDATE participants SET joined_at = coalesce(joined_at, now())
      WHERE email = $1 AND name_key = $2 AND email_on_roster RETURNING id`, [email, nameKey(fullName)]);
    if (!person) throw new ExchangeError(
      "Those details do not match the roster. Check your full name and ask the organizer to confirm your company email.", 401,
    );
    return newSession(tx, person.id, false);
  });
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
  return one(db, `SELECT s.participant_id, s.is_admin FROM sessions s
    LEFT JOIN participants p ON p.id = s.participant_id
    WHERE s.token_hash = $1 AND s.expires_at > now() AND (s.is_admin OR p.email_on_roster)`, [hash(token)]);
}

export async function signOut(db, token) {
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [hash(token)]);
}

function wish(row) {
  return row?.wish_item ? { item: row.wish_item, paise: row.wish_paise, note: row.wish_note || "" } : null;
}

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
          id: person.id, name: person.full_name, email: person.email, emailOnRoster: person.email_on_roster, joined: Boolean(person.joined_at),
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
      name: recipient.full_name, id: recipient.id, wish: wish(recipient),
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

export function saveParticipant(db, input, demo) {
  const participantId = upperId(input.participantId);
  const name = normalizeName(value(input.fullName));
  const email = input.email ? employeeEmail(input.email, demo) : null;
  return changeExchange(db, async (tx) => {
    if (email && await one(tx, "SELECT 1 FROM participants WHERE email = $1 AND id <> $2", [email, participantId])) {
      throw new ExchangeError("That email already belongs to another roster entry.", 409);
    }
    if (participantId) {
      const person = await one(tx, "SELECT * FROM participants WHERE id = $1", [participantId]);
      if (!person) throw new ExchangeError("We could not find that participant.", 404);
      if (person.email !== email || person.email_on_roster !== Boolean(email)) {
        await tx.query("UPDATE participants SET email = $1, email_on_roster = $2 WHERE id = $3",
          [email, Boolean(email), participantId]);
        await tx.query("DELETE FROM sessions WHERE participant_id = $1", [participantId]);
      }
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
    await tx.query("INSERT INTO participants (id, full_name, name_key, email, email_on_roster) VALUES ($1, $2, $3, $4, $5)",
      [formatId(index), name, nameKey(name), email, Boolean(email)]);
  });
}
