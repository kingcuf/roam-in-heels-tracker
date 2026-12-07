-- Campaigns: one message written once, then sent by hand to past guests over
-- WhatsApp, one chat at a time.
--
-- There is no guest table in this schema — a guest exists only as a name on a
-- booking row — so a campaign cannot hold a recipient list. The app builds the
-- list from the booking log (src/guests.tsx) and this table records only what
-- actually happened: which guest was messaged, by whom, when. The key is the
-- same normalised name the app's guest directory uses, so a tick survives the
-- guest's name being re-typed with different spacing or case on a later stay.
--
-- Nothing here sends anything. WhatsApp's click-to-chat link opens the chat
-- with the text ready; a person still presses send. That is deliberate: it is
-- the only way these messages stay within WhatsApp's rules for a business
-- writing to people it has hosted, and it keeps a bad campaign from reaching
-- 200 guests before anyone notices.
CREATE TABLE IF NOT EXISTS campaigns (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,                  -- what this campaign is, for us
  body        TEXT NOT NULL,                  -- the message; {first_name}/{name} filled per guest
  status      TEXT NOT NULL DEFAULT 'open',   -- open | done
  created_at  TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT '',
  updated_by  TEXT NOT NULL DEFAULT '',
  removed_at  TEXT NOT NULL DEFAULT ''
);

-- One row per guest actually messaged. PRIMARY KEY (campaign, guest) makes a
-- second send an update rather than a duplicate, so the count on screen is the
-- number of people reached, not the number of taps.
CREATE TABLE IF NOT EXISTS campaign_sends (
  campaign_id INTEGER NOT NULL,
  guest_key   TEXT NOT NULL,                  -- lower-cased, space-collapsed guest name
  guest_name  TEXT NOT NULL DEFAULT '',       -- as it read on the day, for the record
  phone       TEXT NOT NULL DEFAULT '',
  times       INTEGER NOT NULL DEFAULT 1,
  sent_by     TEXT NOT NULL DEFAULT '',
  sent_at     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (campaign_id, guest_key)
);
CREATE INDEX IF NOT EXISTS campaign_sends_campaign ON campaign_sends (campaign_id);
