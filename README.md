# The Gift Vault

An office Secret Santa website built with Next.js. Employees sign in with the full name and company email on the organizer’s roster, seal one wishlist item priced up to ₹500, and use **Start** and **Stop** to draw a private recipient. The organizer can see the complete exchange and reopen a draw when a spin needs to be retried.

## Run locally

```sh
npm ci
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Set SANTA_COMPANY_DOMAIN in .env.local to use your workplace domain. In Organizer access, set the company email for each existing participant. Participants can then enter with their roster name and email. A second participant needs a wishlist before a first draw can be revealed.

Use **Organizer access** in the footer to sign in with `organizer@example.com` and `VaultDemo-Only-2026!` for the loopback preview. The organizer can populate a fresh roster through **Add participant**. To seed a fresh local database, put a JSON array of names or `{ "id", "name", "email" }` entries in `roster.local.json`. The local database lives under `.local/data` and preserves signups and draws across restarts.

```sh
npm test
npm run build
```

## Company setup

Set the variables in [.env.example](.env.example) in the hosting environment. Use a persistent PostgreSQL database, the exact HTTPS website origin in `APP_URL`, and a company email domain. Set a strong, unique organizer password of at least 16 characters.

The organizer can add participants and bind their work email addresses. For a fresh database, `SANTA_ROSTER_JSON` also accepts a JSON array of `{ "id", "name", "email" }` entries. Keep the real roster in private environment configuration. The app assigns a stable participant ID and shows it on each reveal. Each roster email must be unique, so participants with identical names can enter without typing an ID.

Name and email entry checks the organizer’s roster. It does not prove ownership of the employee mailbox. Older preview accounts need the organizer to confirm their email before signing in again.

## How the draw works

- The browser plays a looping vault scene with lights and particles. Participant names first reach the browser after a successful Stop.
- Stop uses a cryptographically random selection from available recipients with sealed wishlists. The server excludes self-matches and choices that would prevent the remaining exchange from completing.
- A transaction commits each draw with one assignment per giver and recipient. Repeated Stop requests return the saved draw.
- Reopening releases the current recipient and clears the active spin. The next draw avoids the previous recipient when another eligible option exists. If the released recipient is the only eligible one, the draw can reveal the same person again.
