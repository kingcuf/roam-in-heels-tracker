-- Booking intake from forwarded OTA email.
--
-- Idempotent on purpose: this D1 keeps no applied-migrations ledger, so every
-- statement here must survive being run twice.
--
-- ota_ref is APPENDED to bookings, never inserted: both clients address
-- booking cells by index (cells[18] is the Booking ID), so inserting a column
-- would silently shift every field after it.

ALTER TABLE bookings   ADD COLUMN ota_ref         TEXT;
ALTER TABLE properties ADD COLUMN airbnb_room_id  TEXT;

-- One row per email we accepted or rejected. Doubles as the dedupe key: a
-- re-forwarded reservation finds its confirmation code here and is skipped.
CREATE TABLE IF NOT EXISTS email_intake (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at   TEXT NOT NULL,
  resend_id     TEXT,                 -- Resend's received-email id
  channel       TEXT,                 -- 'Airbnb'
  ota_ref       TEXT,                 -- confirmation code, when we found one
  subject       TEXT,
  outcome       TEXT NOT NULL,        -- added | duplicate | unmatched | ignored | error
  booking_row   INTEGER,              -- bookings.id when outcome = 'added'
  note          TEXT,
  payload       TEXT                  -- the parsed fields, for inspection
);
CREATE UNIQUE INDEX IF NOT EXISTS email_intake_resend ON email_intake(resend_id);
CREATE INDEX        IF NOT EXISTS email_intake_ref    ON email_intake(ota_ref);
CREATE INDEX        IF NOT EXISTS bookings_ota_ref    ON bookings(ota_ref);
