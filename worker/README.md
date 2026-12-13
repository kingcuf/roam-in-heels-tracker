# Spira Tracker API — Cloudflare Workers + D1

Replaces the Google Apps Script web app (`gas/Code.js`) with a Worker backed by
D1 (serverless SQLite). The Google Sheets become a **read-only mirror**.

The wire contract is unchanged, so `spira-tracker/index.html` and the Expo app
in `mobile/` need nothing but a new API URL.

## Why this shape

- **D1 over Postgres** — D1 speaks HTTP, so there is no connection pool to size
  or exhaust from a serverless runtime, and no cold TCP handshake per request.
- **`row` is now a primary key**, not a spreadsheet row number. Clients
  round-trip it opaquely, so nothing changed for them — but deleting a row no
  longer shifts every id below it, which was the sheet's sharpest edge.
- **Computed columns are SQL, not ARRAYFORMULAs.** `In Stock`, `Pending`,
  `Low Stock`, `Item Key`, `Total Cost` and `Signed Qty` used to be formulas
  pinned to row 2 of the IMS workbook, which forced the old script to skip
  columns F/H/I/K on write and to *clear* rather than delete row 2. That whole
  constraint is gone.
- **The PIN is a secret**, not a literal in source as it was before.

## Layout

| Path | What |
|---|---|
| `src/index.js` | the API — all 23 actions, JSON + JSONP |
| `src/mirror.js` | cron job: pushes a D1 snapshot to the Sheets |
| `migrations/0001_init.sql` | schema |
| `migrations/0002_seed.sql` | generated import of the live sheet data |
| `scripts/build-seed.mjs` | regenerates the seed from the JSON snapshots |
| `scripts/parity-check.mjs` | deep-diffs every read endpoint vs the old API |
| `scripts/write-tests.mjs` | 55 assertions over every mutating action |
| `src/auth.js` | users, roles, rights catalog, per-action rights map |
| `src/tickets.js` | change-approval tickets (raise / approve / send back / withdraw) |
| `migrations/0005_users_rights_tickets.sql` | `roles`, `users`, `tickets` tables |
| `scripts/rbac-tests.mjs` | 72 assertions over sign-in, rights and the approval flow |
| `src/inspections.js` | stay-ready inspection rounds — the checklist, the photos, the scores |
| `src/stayready.html` / `.js` | the Stay Ready web app, served at the Worker's root |
| `migrations/0017_inspections.sql` | `inspection_areas`, `inspections`, `inspection_photos`, the Caretaker and Host roles |
| `scripts/inspection-tests.mjs` | 74 assertions over scope, uploads, the submit guard and scoring |

## Users, rights and approvals

- Every request carries `user` + `pin`. A **blank user (or `owner`) with the
  `PIN` secret is the built-in owner** — role Admin, not stored — so older
  clients and a lost-admin situation still have a way in.
- Roles are fixed (**Admin, Manager, Viewer**); what each may do is the
  `roles.rights` JSON array, edited on the app's Team ▸ Rights screen. Admin
  always holds every right. The router checks `ACTION_RIGHTS` before any
  handler runs and refuses actions it does not know (fails closed).
- **Adds apply directly** (with the add right). **Updates and deletes by
  anyone but an Admin become tickets** routed to the user's manager (or any
  Admin). They are validated at request time, applied on approval through the
  same handler an Admin edit uses, and a send-back needs a comment; the
  requester's next edit of that record reuses the ticket (status back to
  `pending`). Tickets flag `stale` if the record changed after they were raised.
| `../gas/Mirror.gs` | Apps Script receiver for the mirror |

## Local development

```bash
npm install
echo 'PIN=2468' > .dev.vars            # local-only, gitignored

npx wrangler d1 execute spira --local --file=migrations/0001_init.sql
npx wrangler d1 execute spira --local --file=migrations/0002_seed.sql

npx wrangler dev --port 8799 --local
```

Then, in a second shell:

```bash
node scripts/parity-check.mjs   # vs the live Apps Script — expects "All endpoints match."
node scripts/write-tests.mjs    # local only; refuses to run against a remote API
node scripts/rbac-tests.mjs     # local only; needs migrations/0005 applied locally
```

`parity-check` compares against the still-running Apps Script, so it only works
while the old deployment is alive. Run it before decommissioning that.

## Deploying

Steps 1 and 2 need a browser and are yours to run.

```bash
# 1. authenticate (opens a browser; use your PERSONAL Cloudflare account —
#    this is personal data, and later, guest ID documents)
npx wrangler login

# 2. create the database, then paste the printed database_id into wrangler.toml
npx wrangler d1 create spira

# 3. schema + data into the real database
npx wrangler d1 execute spira --remote --file=migrations/0001_init.sql
npx wrangler d1 execute spira --remote --file=migrations/0002_seed.sql

# 4. secrets
npx wrangler secret put PIN            # the passcode (was hardcoded as 2468)

# 5. ship
npx wrangler deploy
```

`wrangler deploy` prints the URL — `https://spira-api.<subdomain>.workers.dev`.

Verify against production before cutting the clients over:

```bash
curl "https://spira-api.<subdomain>.workers.dev/?action=login&pin=<PIN>"
NEW_API="https://spira-api.<subdomain>.workers.dev/" PIN=<PIN> node scripts/parity-check.mjs
```

## Cutting the clients over

Both clients hold the URL in one place, and both also expose it as a setting, so
you can switch a single device first and roll back by pasting the old URL.

- `spira-tracker/index.html` → `var API_URL = '…'` (~line 535)
- `mobile/src/api.ts` → `DEFAULT_API_URL` (~line 3)

## The sheet mirror

The DB is the source of truth. A cron trigger (06:00 IST daily, set in
`wrangler.toml`) pushes a full snapshot into the spreadsheets.

**One-way.** Anything typed into a mirrored tab by hand is overwritten on the
next run — the sheet is a window now, not an input surface. The receiver stamps
that warning into cell A1 of the README tab on every run.

Setup:

1. Add `gas/Mirror.gs` to an Apps Script project bound to neither workbook (it
   opens both by id). Deploy it as a web app, *Execute as: Me*, *Who has access:
   Anyone*.
2. In that project: **Project Settings ▸ Script Properties ▸** add
   `MIRROR_SECRET` with a long random value.
3. Point the Worker at it:
   ```bash
   npx wrangler secret put MIRROR_URL      # the /exec URL from step 1
   npx wrangler secret put MIRROR_SECRET   # same value as step 2
   ```
4. Force a run without waiting for cron:
   ```bash
   curl "https://spira-api.<subdomain>.workers.dev/?action=mirrorNow&pin=<PIN>"
   ```

"Who has access: Anyone" means the URL alone would otherwise let anybody
overwrite your sheets — hence the shared secret. Treat `MIRROR_URL` as
sensitive too.

Only the non-formula columns of the IMS workbook are written (`Item Master`
A–E/G/J/L–N, `Stock Log` A–E/G–I), so its ARRAYFORMULAs survive each run.

## Stay-ready inspections

The housekeeping round that happens before a guest walks in. A caretaker opens
a round on a unit, photographs a fixed list of corners from their phone and
hands it in; a manager, admin or host looks at the pictures and either approves
the round or sends it back with a note.

**The app** is `src/stayready.html` — one static page, served by this Worker at
its own root (`/` with no `?action=`), so the link you send a caretaker is just
the Worker's URL. No build step, nothing to install: they open it in a phone
browser, sign in once with a username and PIN, and the browser remembers them.
Photos are shrunk in the browser to a 1600px JPEG before upload, which turns a
5 MB camera file into about 250 KB — the difference between a round that
uploads on a lift's worth of signal and one that does not.

**The data** is three tables (`migrations/0017_inspections.sql`):

| Table | What |
|---|---|
| `inspection_areas` | the checklist — which corner, which room, the instruction for that shot. `property = ''` is the house standard that applies to every unit; a row with a property name is that unit's own extra step. Soft-removed, so a round already handed in keeps the list it was judged against. |
| `inspections` | one round: unit + stage + date + status (`open` → `submitted` → `approved` / `rework`) + score. |
| `inspection_photos` | one shot: who took it, and what it scored out of 10. |

The bytes go in the same private R2 bucket as everything else, through
`attachments` (`entity_type 'inspection'`, `kind 'inspection_photo'`, `slot` =
the area key), so a photo is streamed back through the Worker and is never on a
public URL.

**Opening a round is idempotent** per unit + stage + date: a caretaker who taps
twice, or two caretakers on the same flat, land on the same round rather than
splitting the photos across two.

**A round cannot be handed in with a required shot missing** — `submitInspection`
names what is still needed. Shooting again after a send-back puts the round back
to `open`, so a reviewer is never looking at a half-redone set.

### Two new roles, and the rights that had to become real

`Caretaker` (shoots and hands in) and `Host` (watches their own units) joined
Admin / Manager / Viewer. They are the first roles in this API that are *not*
trusted with the business, and that forced three changes:

* **`logs`, `invData` and the three ID actions now need a right.** They were
  open to any signed-in user, which was fine while every user was an owner or a
  manager. `logs` is the whole book — every booking, guest phone number and
  figure — in one payload. Migration 0017 grants `logs.read`, `inventory.view`
  and `ids.view` to Manager and Viewer, so **no role loses anything it can do
  today**; the two new roles simply never get them.
* **`getAttachment` checks what the object is, not just that you signed in.**
  Every attachment is reachable by a small integer id, so one open endpoint
  would have let a cleaner walk the ids and pull every guest's identity
  document. An `id_proof` now needs `ids.view`; an `inspection_photo` needs
  `inspection.view` *and* the unit in the caller's scope.
* **`properties` drops the rent and the owner notes** for anyone without
  `metric.money`. A caretaker has to pick the flat they are standing in; they
  do not need what we pay for it.

### Unit scope

`users.property_scope` is a JSON array of property names — `[]` means every
unit, which is what every user who predates this is left on. A caretaker is
normally scoped to the one building they clean, a host to the flats they own,
and every read and write in `inspections.js` goes through `me.inScope()`. An
Admin is never scoped: the account that can fix a bad scope must be able to see
what it is fixing. Set it in Stay Ready's **Team** tab; the Expo app's Team
screen can create these users but leaves the scope alone.

### Scores

Every score written today is a person's: a reviewer taps a figure out of 10 on
one photo, and names the issue if there is one. The round's score is

```
average of the scored photos × 10          the quality figure
× coverage (required areas actually shot)  an incomplete round cannot score full marks
capped at 40 if any photo is a 'blocker'   one thing that stops a guest moving in holds the round down
```

and is `NULL` until at least one photo is scored — an unscored round reads as
"not looked at yet", which is the truth, rather than as zero.

**The image model is not wired yet, on purpose**: the system has to collect the
pictures before a model has anything to look at. The slot is `ai_score`,
`ai_summary`, `ai_model`, `ai_at` on `inspections` and `score_source = 'ai'` on
a photo, and `?action=inspectionAiTarget&row=<id>` already returns exactly what
a scorer needs — each photo's area, the instruction that shot was meant to
satisfy, and the attachment id to fetch the bytes with. The design notes for
whoever builds it (score per image not per round; judge against the `hint` the
cleaner was given; never overwrite a human score; meter it through
`src/aibudget.js`) are in the AI SLOT comment at the foot of
`src/inspections.js`.

### Putting it live

```bash
# 1. the schema (NOT `migrations apply` — see the note at the top of the file)
npx wrangler d1 execute spira --remote --file=migrations/0017_inspections.sql

# 2. ship the Worker, which carries the app with it
npx wrangler deploy
```

Then, signed in as an Admin at the URL `wrangler deploy` prints:

3. **Team ▸ Add** — create each caretaker with the **Caretaker** role, a 4–8
   digit PIN, and the units they clean ticked under *Units they may see*.
   Owners you share flats with get **Host** and only their own units.
4. **Checklist** — the 20-corner house standard is already there. Edit the
   wording, add a step to one unit, or mark a step optional; anything already
   handed in keeps the list it was judged against.
5. Send the caretaker the link. They sign in once and the browser remembers
   them; on iPhone, *Share ▸ Add to Home Screen* makes it look like an app.

For `clean.roam-in-heels.com` instead of the workers.dev URL, uncomment the
`[[routes]]` block in `wrangler.toml` — but only once that zone is on **this**
Cloudflare account. The marketing site and the dashboard are on Vercel, so
check where the DNS actually lives first.

### Running the tests

```bash
npx wrangler d1 execute spira --local --file=migrations/0017_inspections.sql
npx wrangler dev --port 8799 --local
node scripts/inspection-tests.mjs        # 74 assertions, local only
```

Needs two properties in the local database — the first is treated as in scope
and the second as out of scope. Run it **before** `rbac-tests.mjs`: that suite
rewrites the Manager and Viewer rows in `roles` and does not restore them, so
after it has run the Manager role no longer holds the inspection rights until
you re-apply them.

## Attachments (R2) — designed, not yet wired

The `attachments` table exists so the schema is stable, but no upload route is
built yet. The intended shape:

- Files go to the private R2 bucket bound as `FILES`; only the object key is
  stored in D1.
- Downloads are proxied through the Worker behind the same PIN check — the
  bucket is never public, so an ID document is never on a guessable URL.
- For Aadhaar specifically, prefer storing a **masked** copy (last 4 digits)
  unless the full document is genuinely required; full Aadhaar numbers carry
  real handling obligations under the Aadhaar Act.

## Rolling back

The old Apps Script deployment is untouched and still points at the sheets.
Until the mirror's first run overwrites them, the sheets are exactly as they
were, so reverting is just pasting the old `/exec` URL back into the two
clients. Keep the old deployment alive until you're satisfied.
