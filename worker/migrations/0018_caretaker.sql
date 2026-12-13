-- Caretaker Studio (13-Dec-2026)
--
-- The daily clean, as the caretaker actually does it. 0017 built the
-- pre-arrival inspection: a twenty-corner walk judged by a reviewer before a
-- guest is let in. This adds the other, commoner round — the one that happens
-- every day whether or not anyone is arriving — and the two roles that do it.
--
-- Three things:
--   * a 'daily' stage and its own, shorter photo list
--   * Caretaker Manager, a second caretaking role
--   * the inventory check: is the flat still stocked?
--
-- Everything is additive. Nothing here touches 0017's pre-arrival list, its
-- rounds, or the Stay Ready site that reads them.
--
-- APPLY ON PRODUCTION WITH `wrangler d1 execute --remote --file`, never
-- `migrations apply`: production's d1_migrations history is empty, so
-- `migrations apply` would re-run 0001_init.sql, which drops every table.

/* ─────────────── CARETAKER MANAGER ───────────────
   The same job as a Caretaker and the same rights — the difference is reach.
   A Caretaker is given a users.property_scope naming the flats they clean; a
   Caretaker Manager keeps the default '[]', which means every unit. Neither
   gets logs.read, ids.view or reports.view, so neither can reach the book,
   a guest's ID, or the money, and the studio list in the app gives both of
   them the Caretaker Studio and nothing else. */
INSERT OR IGNORE INTO roles (name, rights, sort) VALUES
  ('Caretaker Manager', '["inspection.view","inspection.upload"]', 6);

/* `can()` reads an explicit list — there is no wildcard, and an Admin is not
   granted a new right by being an Admin. Without this the person who sets the
   whole thing up is the one person who cannot open it. */
UPDATE roles
   SET rights = json_insert(rights, '$[#]', 'inspection.view', '$[#]', 'inspection.upload',
                                    '$[#]', 'inspection.review', '$[#]', 'inspection.manage')
 WHERE name = 'Admin'
   AND rights NOT LIKE '%inspection.view%';

/* ─────────────── THE INVENTORY CHECKLIST ───────────────
   What should be in the flat, as a list the caretaker confirms rather than
   types. Same shape as inspection_areas: property '' is the house standard,
   a named property is that unit's own extra, and nothing is ever hard-deleted
   so a round keeps the list it was actually checked against. */
CREATE TABLE IF NOT EXISTS inspection_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  property    TEXT NOT NULL DEFAULT '',        -- '' = applies to every unit
  item_key    TEXT NOT NULL,                   -- 'handwash' — stable, used as the stock key
  label       TEXT NOT NULL,                   -- 'Handwash'
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  removed_at  TEXT NOT NULL DEFAULT ''         -- '' = live
);
CREATE INDEX IF NOT EXISTS idx_insp_items_prop ON inspection_items(property, removed_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_insp_items_key ON inspection_items(property, item_key) WHERE removed_at = '';

/* ─────────────── WHAT WAS FOUND ───────────────
   One row per item the caretaker flagged, per round. Only flags are stored:
   saying "everything is here" writes nothing, and absence of a row means the
   item was fine. That keeps the common case — the honest, fully-stocked flat —
   free, and makes "what is short right now" a read of this table alone.

   state:  low — running out, order more
           out — not there at all */
CREATE TABLE IF NOT EXISTS inspection_stock (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  inspection_id INTEGER NOT NULL,
  item_key      TEXT NOT NULL,
  state         TEXT NOT NULL DEFAULT 'low',   -- low | out
  note          TEXT NOT NULL DEFAULT '',
  saved_at      TEXT NOT NULL DEFAULT '',
  saved_by      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_insp_stock_insp ON inspection_stock(inspection_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_insp_stock_item ON inspection_stock(inspection_id, item_key);

/* `checked_at` records that the caretaker answered the inventory question at
   all, which an empty inspection_stock cannot: no rows means either "all
   present" or "never looked", and those are not the same thing. */
ALTER TABLE inspections ADD COLUMN stock_checked_at TEXT NOT NULL DEFAULT '';
ALTER TABLE inspections ADD COLUMN stock_checked_by TEXT NOT NULL DEFAULT '';

/* ─────────────── THE DAILY WALK ───────────────
   Thirteen shots, in the order someone actually moves through a flat: the
   bedroom first because the bed is the picture that matters most, then the
   living room, the kitchen, the bathroom, and the balcony on the way out.

   Hints are written for someone who will read them on a phone, in a hurry,
   possibly not in their first language: one short instruction, no clauses.
   Every step is required — a daily clean with a missing room is not a daily
   clean — except the balcony, which not every unit has. */
INSERT OR IGNORE INTO inspection_areas (property, area_key, label, room, hint, stage, required, sort, created_at, created_by) VALUES
  ('', 'd_bed',      'Bed',            'Bedroom',  'Whole bed in the photo. Stand at the door.',      'daily', 1,  10, '2026-12-13', 'system'),
  ('', 'd_cupboard', 'Cupboard',       'Bedroom',  'Open the doors first.',                           'daily', 1,  20, '2026-12-13', 'system'),
  ('', 'd_sofa',     'Sofa',           'Living',   'Cushions straight. Throw folded.',                'daily', 1,  30, '2026-12-13', 'system'),
  ('', 'd_tv',       'TV',             'Living',   'Screen wiped. Remote on the table.',              'daily', 1,  40, '2026-12-13', 'system'),
  ('', 'd_kitchen',  'Kitchen',        'Kitchen',  'Stand at the door. Whole kitchen in one photo.',  'daily', 1,  50, '2026-12-13', 'system'),
  ('', 'd_sink',     'Sink',           'Kitchen',  'Close up. Sink empty and dry.',                   'daily', 1,  60, '2026-12-13', 'system'),
  ('', 'd_washroom', 'Washroom',       'Bathroom', 'Stand at the door. Whole bathroom.',              'daily', 1,  70, '2026-12-13', 'system'),
  ('', 'd_commode',  'Commode',        'Bathroom', 'Lid closed. Floor dry.',                          'daily', 1,  80, '2026-12-13', 'system'),
  ('', 'd_vanity',   'Vanity & mirror','Bathroom', 'Mirror clean. Basin dry.',                        'daily', 1,  90, '2026-12-13', 'system'),
  ('', 'd_towels',   'Towels',         'Bathroom', 'All towels folded, in one photo.',                'daily', 1, 100, '2026-12-13', 'system'),
  ('', 'd_amenity',  'Soap bottles',   'Bathroom', 'Handwash, shampoo and body wash together.',       'daily', 1, 110, '2026-12-13', 'system'),
  ('', 'd_dental',   'Dental kit',     'Bathroom', 'Kit laid out where the guest will see it.',       'daily', 1, 120, '2026-12-13', 'system'),
  ('', 'd_balcony',  'Balcony',        'Balcony',  'Floor swept. Chairs set. Skip if no balcony.',    'daily', 0, 130, '2026-12-13', 'system');

/* ─────────────── WHAT SHOULD BE IN THE FLAT ───────────────
   Fifteen items, grouped the way they are stored rather than alphabetically,
   so the caretaker checking them walks the same path twice. Counts are in the
   label — "Two towels" rather than "Towels ×2" — because the label is the
   whole instruction. */
INSERT OR IGNORE INTO inspection_items (property, item_key, label, sort, created_at, created_by) VALUES
  ('', 'handwash',    'Handwash',      10, '2026-12-13', 'system'),
  ('', 'bodywash',    'Body wash',     20, '2026-12-13', 'system'),
  ('', 'shampoo',     'Shampoo',       30, '2026-12-13', 'system'),
  ('', 'dental_kit',  'Dental kit',    40, '2026-12-13', 'system'),
  ('', 'vim',         'Vim liquid',    50, '2026-12-13', 'system'),
  ('', 'towels_two',  'Two towels',    60, '2026-12-13', 'system'),
  ('', 'hand_towel',  'One hand towel',70, '2026-12-13', 'system'),
  ('', 'bed_sheet',   'Bed sheet',     80, '2026-12-13', 'system'),
  ('', 'pillow_cover','Pillow cover',  90, '2026-12-13', 'system'),
  ('', 'cushion',     'Cushion',      100, '2026-12-13', 'system'),
  ('', 'throw',       'Throw',        110, '2026-12-13', 'system'),
  ('', 'table_mat',   'Table mat',    120, '2026-12-13', 'system'),
  ('', 'bed_mat',     'Bed mat',      130, '2026-12-13', 'system'),
  ('', 'room_slipper','Room slippers',140, '2026-12-13', 'system'),
  ('', 'mirror',      'Mirror',       150, '2026-12-13', 'system');
