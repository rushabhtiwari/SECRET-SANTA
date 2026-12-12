import { NextResponse } from "next/server";
import { getDatabase } from "../../../../lib/db.mjs";
import {
  adminSignIn, ExchangeError, localPreview, readSession, reopenDraw, requestCode,
  saveParticipant, saveWish, setDrawOpen, signOut, spin, state, verifyCode,
} from "../../../../lib/exchange.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COOKIE = "santa_vault";
const cookieAge = 7 * 24 * 60 * 60;
const noCache = { "Cache-Control": "private, no-store" };

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: noCache });
}

function failure(error) {
  if (error instanceof ExchangeError) return json({ error: error.message }, error.status);
  console.error("Gift Vault request failed:", error?.code || error?.name || "unknown error");
  return json({ error: "The vault is temporarily unavailable. Please try again shortly." }, 503);
}

export async function GET(request, { params }) {
  try {
    if ((await params).action !== "state") return json({ error: "We could not find that action." }, 404);
    const db = await getDatabase();
    const session = await readSession(db, request.cookies.get(COOKIE)?.value);
    return json(await state(db, session, localPreview(request)));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request, { params }) {
  try {
    const demo = localPreview(request);
    const localHost = demo && request.headers.get("host");
    const expectedOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin :
      localHost ? new URL(`${request.nextUrl.protocol}//${localHost}`).origin : request.nextUrl.origin;
    const browserOrigin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" || browserOrigin !== expectedOrigin) {
      throw new ExchangeError("Open the vault directly before trying again.", 403);
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      throw new ExchangeError("The vault did not recognize that request.", 415);
    }
    const body = await request.text();
    if (body.length > 4096) throw new ExchangeError("That request was too long.", 413);
    let input;
    try {
      input = JSON.parse(body);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
    } catch {
      throw new ExchangeError("The vault did not recognize that request.");
    }

    const action = (await params).action;
    const db = await getDatabase();
    const ip = process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") || "shared" : "local";
    const oldToken = request.cookies.get(COOKIE)?.value;
    const baseCookie = { httpOnly: true, secure: expectedOrigin.startsWith("https:"), sameSite: "strict", path: "/" };

    if (action === "request-code") return json(await requestCode(db, input, { demo, ip }));
    if (action === "verify-code" || action === "admin-sign-in") {
      const token = action === "verify-code" ? await verifyCode(db, input, { demo }) : await adminSignIn(db, input, { demo, ip });
      if (oldToken) await signOut(db, oldToken);
      const response = json(await state(db, await readSession(db, token), demo));
      response.cookies.set(COOKIE, token, { ...baseCookie, maxAge: cookieAge });
      return response;
    }
    if (action === "sign-out") {
      await signOut(db, oldToken);
      const response = json(await state(db, null, demo));
      response.cookies.set(COOKIE, "", { ...baseCookie, maxAge: 0 });
      return response;
    }

    const session = await readSession(db, oldToken);
    if (!session) throw new ExchangeError("Sign in to continue.", 401);
    if (session.is_admin) {
      if (action === "draw-status") await setDrawOpen(db, input.open);
      else if (action === "reopen") await reopenDraw(db, input);
      else if (action === "save-participant") await saveParticipant(db, input);
      else throw new ExchangeError("We could not find that organizer action.", 404);
    } else {
      if (action === "wishlist") await saveWish(db, session.participant_id, input);
      else if (action === "start" || action === "stop") await spin(db, session.participant_id, action, input.spinId);
      else throw new ExchangeError("That action requires organizer access.", 403);
    }
    return json(await state(db, session, demo));
  } catch (error) {
    return failure(error);
  }
}
