-- Resold bookings: the guest stays in a HOST's unit, so that booking's
-- messages must use the host's details, not our unit's. Pasting the host's
-- message (booking page → Messages) stores what was pasted, the unit facts
-- pulled out of it (address, Wi-Fi, check-in/out, entry, parking, rules) and
-- the rewritten guest message — one row per booking, shared by every device.
CREATE TABLE IF NOT EXISTS booking_facts (
  booking_row  INTEGER PRIMARY KEY,
  source       TEXT NOT NULL DEFAULT '',     -- the host's message as pasted
  facts        TEXT NOT NULL DEFAULT '{}',   -- JSON {address, map_link, wifi_name, …}
  message      TEXT NOT NULL DEFAULT '',     -- our rewritten guest message
  lang         TEXT NOT NULL DEFAULT 'en',
  updated_at   TEXT NOT NULL DEFAULT '',
  updated_by   TEXT NOT NULL DEFAULT ''
);
