-- Stay-ready inspections (30-Nov-2026)
--
-- The housekeeping side of a stay: before every guest arrives, the caretaker
-- walks the flat and photographs a fixed list of corners. Those photos are
-- filed against the unit, the date and the person who took them, and a
-- manager, admin or host reviews them before the guest is let in.
--
-- Three new things, all additive:
--   * inspection_areas   — WHICH corners must be photographed (the checklist)
--   * inspections        — one walk-through of one unit on one date
--   * inspection_photos  — one shot, its uploader and its score
--
-- Photo bytes reuse the existing attachments table + private R2 bucket
-- (entity_type 'inspection', kind 'inspection_photo', slot = the area key), so
-- they stream back through the Worker exactly as guest IDs do and nothing is
-- ever on a public URL. inspection_photos holds what attachments has no column
-- for: who shot it, and what it scored.
--
-- Scores are in the schema but nothing computes them automatically yet: a
-- reviewer scores a photo by hand (score_source 'manual'), and the ai_* columns
-- on `inspections` are the slot the image model fills in later.
--
-- APPLY ON PRODUCTION WITH `wrangler d1 execute --remote --file`, never
-- `migrations apply`: production's d1_migrations history is empty, so
-- `migrations apply` would re-run 0001_init.sql, which drops every table.

/* ─────────────── user roles ───────────────
   Two low-trust roles join Admin / Manager / Viewer:
     Caretaker — the cleaner. Shoots and uploads; sees nothing else.
     Host      — an owner whose flat we run. Sees their own units' rounds.
   Neither gets `logs.read`, so neither can pull the book, the guest list or
   the money, and neither gets `ids.view`, so neither can open a guest's ID. */
INSERT OR IGNORE INTO roles (name, rights, sort) VALUES
  ('Caretaker', '["inspection.view","inspection.upload"]', 4),
  ('Host',      '["inspection.view"]', 5);

/* Rights that used to be implicit in "any signed-in user" become real rights,
   so the two new roles can be refused them. Every existing role is granted
   them here, so nobody loses anything they can do today. */
UPDATE roles
   SET rights = json_insert(rights, '$[#]', 'logs.read', '$[#]', 'ids.view', '$[#]', 'inventory.view')
 WHERE name IN ('Manager', 'Viewer')
   AND rights NOT LIKE '%logs.read%';

/* Inspections for the roles that run the operation. Caretaker and Host were
   seeded above with exactly what they need. */
UPDATE roles
   SET rights = json_insert(rights, '$[#]', 'inspection.view', '$[#]', 'inspection.upload',
                                    '$[#]', 'inspection.review', '$[#]', 'inspection.manage')
 WHERE name = 'Manager'
   AND rights NOT LIKE '%inspection.view%';

UPDATE roles
   SET rights = json_insert(rights, '$[#]', 'inspection.view')
 WHERE name = 'Viewer'
   AND rights NOT LIKE '%inspection.view%';

/* Which units a user may see. JSON array of property NAMES — the same value
   every other table stores — and '[]' means "every unit", which is what every
   existing user keeps. A caretaker is normally scoped to the one building they
   clean; a host to the flats they own. */
ALTER TABLE users ADD COLUMN property_scope TEXT NOT NULL DEFAULT '[]';

/* ─────────────── THE CHECKLIST ───────────────
   One row per corner to photograph. property = '' is the house standard that
   applies to every unit; a row with a property name is that unit's own extra
   step. Never hard-deleted — removed_at is stamped instead, so a round that
   was already submitted keeps the checklist it was actually judged against. */
CREATE TABLE IF NOT EXISTS inspection_areas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  property    TEXT NOT NULL DEFAULT '',        -- '' = applies to every unit
  area_key    TEXT NOT NULL,                   -- 'kitchen_counter' — stable, used as the photo slot
  label       TEXT NOT NULL,                   -- 'Kitchen counter & sink'
  room        TEXT NOT NULL DEFAULT '',        -- 'Kitchen' — groups the capture screen
  hint        TEXT NOT NULL DEFAULT '',        -- what the shot must show, in the cleaner's words
  stage       TEXT NOT NULL DEFAULT 'pre_arrival', -- pre_arrival | checkout | mid_stay | routine | any
  min_photos  INTEGER NOT NULL DEFAULT 1,
  required    INTEGER NOT NULL DEFAULT 1,      -- 0 = nice to have; never blocks a submit
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  removed_at  TEXT NOT NULL DEFAULT ''         -- '' = live
);
CREATE INDEX IF NOT EXISTS idx_insp_areas_prop ON inspection_areas(property, removed_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_insp_areas_key ON inspection_areas(property, area_key) WHERE removed_at = '';

/* ─────────────── A ROUND ───────────────
   One walk-through: this unit, this date, this stage. booking_row links it to
   the stay it is for (0 = a routine round with no guest attached).
   status:  open      — the caretaker is still shooting
            submitted — handed in, waiting for a reviewer
            approved  — signed off; the unit is guest-ready
            rework    — sent back with a note; the caretaker shoots again */
CREATE TABLE IF NOT EXISTS inspections (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  property      TEXT NOT NULL,
  booking_row   INTEGER NOT NULL DEFAULT 0,
  stage         TEXT NOT NULL DEFAULT 'pre_arrival',
  due_date      TEXT NOT NULL DEFAULT '',      -- the IST day this round is for, 'YYYY-MM-DD'
  status        TEXT NOT NULL DEFAULT 'open',
  notes         TEXT NOT NULL DEFAULT '',      -- the caretaker's own note
  started_at    TEXT NOT NULL DEFAULT '',
  started_by    TEXT NOT NULL DEFAULT '',
  submitted_at  TEXT NOT NULL DEFAULT '',
  submitted_by  TEXT NOT NULL DEFAULT '',
  reviewed_at   TEXT NOT NULL DEFAULT '',
  reviewed_by   TEXT NOT NULL DEFAULT '',
  review_note   TEXT NOT NULL DEFAULT '',
  score         REAL,                          -- 0–100, rolled up from the photos; NULL = not scored
  coverage      REAL,                          -- 0–1, required areas actually photographed
  ai_score      REAL,                          -- reserved for the image model
  ai_summary    TEXT NOT NULL DEFAULT '',
  ai_model      TEXT NOT NULL DEFAULT '',
  ai_at         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_insp_prop   ON inspections(property, due_date);
CREATE INDEX IF NOT EXISTS idx_insp_status ON inspections(status, due_date);
CREATE INDEX IF NOT EXISTS idx_insp_book   ON inspections(booking_row);

/* ─────────────── A SHOT ───────────────
   attachment_id points at the row in `attachments` that owns the R2 object;
   deleting a photo deletes both. score is 0–10 on one picture — the per-image
   figure the whole feature exists to produce — and score_source says whether a
   person or the model put it there. */
CREATE TABLE IF NOT EXISTS inspection_photos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  inspection_id INTEGER NOT NULL,
  area_key      TEXT NOT NULL,
  attachment_id INTEGER NOT NULL,
  uploaded_at   TEXT NOT NULL DEFAULT '',      -- ISO timestamp, UTC
  uploaded_by   TEXT NOT NULL DEFAULT '',
  score         REAL,                          -- 0–10 on this picture; NULL = unscored
  verdict       TEXT NOT NULL DEFAULT '',      -- clean | issue | blocker
  issues        TEXT NOT NULL DEFAULT '[]',    -- JSON array of short strings
  score_source  TEXT NOT NULL DEFAULT '',      -- manual | ai
  scored_at     TEXT NOT NULL DEFAULT '',
  scored_by     TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_insp_photos_insp ON inspection_photos(inspection_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_insp_photos_att ON inspection_photos(attachment_id);

/* ─────────────── THE HOUSE STANDARD ───────────────
   The default walk: 20 corners, 16 of them required, in the order a cleaner
   actually moves through a flat — front door inwards, wet rooms last, the
   welcome setup and a final wide shot from the door. An Admin edits this list
   per unit; these rows are the starting point, not a fixed menu. */
INSERT OR IGNORE INTO inspection_areas (property, area_key, label, room, hint, stage, required, sort, created_at, created_by) VALUES
  ('', 'entrance',      'Entrance & shoe area',        'Entrance',  'From inside, looking at the front door. Mat straight, no shoes left behind.',        'pre_arrival', 1,  10, '2026-11-30', 'system'),
  ('', 'living_wide',   'Living room — wide shot',     'Living',    'Stand in the doorway, get the whole room in one frame.',                             'pre_arrival', 1,  20, '2026-11-30', 'system'),
  ('', 'sofa',          'Sofa & cushions',             'Living',    'Close enough to see stains. Cushions straight, throw folded.',                       'pre_arrival', 1,  30, '2026-11-30', 'system'),
  ('', 'tv_unit',       'TV unit & remotes',           'Living',    'Remotes on the unit, screen wiped, cables tucked.',                                  'pre_arrival', 1,  40, '2026-11-30', 'system'),
  ('', 'dining',        'Dining table & chairs',       'Living',    'Table top empty and wiped, chairs pushed in.',                                       'pre_arrival', 0,  50, '2026-11-30', 'system'),
  ('', 'kitchen_wide',  'Kitchen — wide shot',         'Kitchen',   'From the doorway. Counter clear, nothing in the sink.',                              'pre_arrival', 1,  60, '2026-11-30', 'system'),
  ('', 'hob',           'Hob & chimney',               'Kitchen',   'Close up on the burners and the chimney filter.',                                    'pre_arrival', 1,  70, '2026-11-30', 'system'),
  ('', 'fridge_inside', 'Fridge — inside',             'Kitchen',   'Door open, shelves visible. Nothing left from the last guest.',                      'pre_arrival', 1,  80, '2026-11-30', 'system'),
  ('', 'crockery',      'Crockery & cutlery',          'Kitchen',   'Open the drawer or cabinet so the count is visible.',                                'pre_arrival', 0,  90, '2026-11-30', 'system'),
  ('', 'bed1',          'Bedroom 1 — bed made',        'Bedroom 1', 'From the door, whole bed in frame. Corners tucked, pillows stacked.',                'pre_arrival', 1, 100, '2026-11-30', 'system'),
  ('', 'wardrobe1',     'Bedroom 1 — wardrobe inside', 'Bedroom 1', 'Doors open. Hangers present, nothing left behind.',                                  'pre_arrival', 1, 110, '2026-11-30', 'system'),
  ('', 'bed2',          'Bedroom 2 — bed made',        'Bedroom 2', 'Skip if this unit has one bedroom.',                                                 'pre_arrival', 0, 120, '2026-11-30', 'system'),
  ('', 'bath1_wc',      'Bathroom — WC & floor',       'Bathroom',  'Lid closed, floor dry, no hair anywhere.',                                           'pre_arrival', 1, 130, '2026-11-30', 'system'),
  ('', 'bath1_basin',   'Bathroom — mirror & basin',   'Bathroom',  'Mirror streak-free, basin dry, amenities laid out.',                                 'pre_arrival', 1, 140, '2026-11-30', 'system'),
  ('', 'linen',         'Towels & linen stack',        'Bathroom',  'All towels for the booking, folded, in one frame so they can be counted.',            'pre_arrival', 1, 150, '2026-11-30', 'system'),
  ('', 'balcony',       'Balcony',                     'Balcony',   'Floor swept, railing wiped, chairs set.',                                            'pre_arrival', 1, 160, '2026-11-30', 'system'),
  ('', 'bins',          'Dustbins emptied',            'Utility',   'Every bin in the flat, liner fitted. One photo is enough.',                           'pre_arrival', 1, 170, '2026-11-30', 'system'),
  ('', 'switches',      'AC remote, switches & meter', 'Utility',   'Remote on the console, switches off, meter reading legible.',                         'pre_arrival', 0, 180, '2026-11-30', 'system'),
  ('', 'welcome',       'Welcome setup',               'Living',    'Water bottles, kettle, tea tray — set the way the guest will find it.',               'pre_arrival', 1, 190, '2026-11-30', 'system'),
  ('', 'final_wide',    'Final shot from the door',    'Entrance',  'Last picture: lights on, standing at the front door looking in.',                     'pre_arrival', 1, 200, '2026-11-30', 'system');
