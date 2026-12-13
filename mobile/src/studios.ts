/* The four studios — what each one is for, and what sits inside it.

   One table, read by three places: the hub tiles (src/screens/StudioHome),
   each studio's own tab bar (App.tsx), and the two shell studios
   (src/screens/MarketingStudio, src/screens/ContentStudio). Adding a section
   to a studio is a line here plus the pane that renders it — which is the
   point of splitting the app this way as the business grows.

   `built: false` marks a section that is named and navigable but has no work
   behind it yet. Nothing in the app invents a figure for one: a shell section
   says what it will hold, and where that work already exists elsewhere it
   opens the real screen instead of imitating it. */

import { AnaSeg, ConSeg, MktSeg, Studio, Tab } from './store';

export type StudioMeta = {
  key: Studio;
  name: string;      // tile title
  short: string;     // header title, when the room is tight
  blurb: string;     // one line on the tile
  shell: boolean;    // true until the studio has work of its own behind it
};

export const STUDIOS: Record<Studio, StudioMeta> = {
  ops: {
    key: 'ops',
    name: 'Operations Studio',
    short: 'Operations',
    blurb: 'Running the flats — arrivals, the calendar, the books and the team.',
    shell: false,
  },
  analytics: {
    key: 'analytics',
    name: 'Analytics Studio',
    short: 'Analytics',
    blurb: 'What the numbers say — the report, the ledger, the calendar, and the books behind them.',
    shell: false,
  },
  marketing: {
    key: 'marketing',
    name: 'Marketing Studio',
    short: 'Marketing',
    blurb: 'Where demand comes from — campaigns, enquiries, channels and rates.',
    shell: false,
  },
  content: {
    key: 'content',
    name: 'Content Studio',
    short: 'Content',
    blurb: 'What we publish — reels and posts, unit photos, guest messages.',
    shell: true,
  },
  /* The blurb is the only sentence a caretaker reads on the way in, so it says
     what they are about to do, not what the studio is for. */
  caretaker: {
    key: 'caretaker',
    name: 'Caretaker Studio',
    short: 'Caretaker',
    blurb: 'Today\u2019s cleaning \u2014 take the photos, check what is missing.',
    shell: false,
  },
};

/* Caretaker sits first: for the two roles that have it, it is the only tile on
   the hub, and for everyone else it is the room they visit least. */
export const STUDIO_ORDER: Studio[] = ['caretaker', 'ops', 'analytics', 'marketing', 'content'];

/* The Operations tab bar. Labels stay as they were: these are the same four
   screens the bottom bar carried before the studios existed. */
export const OPS_TABS: { key: Tab; label: string }[] = [
  { key: 'action', label: 'Action' },
  { key: 'cal', label: 'Calendar' },
  { key: 'add', label: 'Add' },
  { key: 'team', label: 'Team' },
];

/* The Analytics tab bar. The Report is the studio's front room; the Ledger
   says where the money actually is, the Calendar is the same stays the
   figures were earned from, laid out in time, and the two logs are the books
   every figure is read from. Gated per tab in App.tsx: a person who may not
   see cash does not get the Ledger, and the rest follow the same metric
   rights the Report's own cards do.

   The Calendar is the same screen Operations carries, mounted a second time
   here rather than shared: its view, month and unit are all local state, so
   two copies keep their own place — Operations stays on this week's arrivals
   while Analytics sits on the month being read about. */
export const ANA_TABS: { key: AnaSeg; label: string; right: string }[] = [
  { key: 'report', label: 'Report', right: '' },
  { key: 'ledger', label: 'Ledger', right: 'metric.cash' },
  { key: 'cal', label: 'Calendar', right: 'metric.bookings' },
  { key: 'blog', label: 'Bookings', right: 'metric.bookings' },
  { key: 'elog', label: 'Expenses', right: 'metric.expenses' },
];

/* The Marketing tab bar. Campaigns is the one room with work behind it; the
   other three are the shells below. Listed separately from MKT_SECTIONS
   because a built section has no `plan` to state and no shell to render. */
export const MKT_TABS: { key: MktSeg; label: string }[] = [
  { key: 'camp', label: 'Campaigns' },
  { key: 'enq', label: 'Enquiries' },
  { key: 'chan', label: 'Channels' },
  { key: 'price', label: 'Pricing' },
];

export type ShellSection<K extends string> = {
  key: K;
  label: string;        // tab bar
  title: string;        // pane heading
  lead: string;         // what this section is for
  plan: string[];       // what it will hold
  /* An existing screen that already does part of this, named for the button
     that opens it. Handled by the pane; `undefined` = nothing to open yet. */
  opens?: { label: string; note: string; to: 'enquiries' | 'photos' | 'messages' };
};

export const MKT_SECTIONS: ShellSection<MktSeg>[] = [
  {
    key: 'enq',
    label: 'Enquiries',
    title: 'Enquiries',
    lead: 'Every enquiry from roam-in-heels.com, from first message to booked or closed.',
    plan: [
      'Response time per enquiry, and who answered it',
      'Conversion from new → contacted → booked, by month',
      'Which units get asked for and which get ignored',
      'Enquiries that nobody has answered in 24 hours',
    ],
    opens: {
      label: 'Open the enquiry queue',
      note: 'The live queue already runs in Operations → Action. This opens it there.',
      to: 'enquiries',
    },
  },
  {
    key: 'chan',
    label: 'Channels',
    title: 'Channels',
    lead: 'Airbnb, Booking.com, the website, resold stays and walk-ins — what each one actually brings in.',
    plan: [
      'Revenue and nights by channel, month on month',
      'Commission paid per channel, against the net it earns',
      'Lead time and length of stay by channel',
      'Channel mix per unit, so a quiet flat can be aimed somewhere new',
    ],
  },
  {
    key: 'price',
    label: 'Pricing',
    title: 'Pricing',
    lead: 'What we charge, what the nights were worth, and where the rate is leaving money behind.',
    plan: [
      'Average nightly rate and occupancy, by unit and by month',
      'Empty nights with the rate that was being asked for them',
      'Weekday against weekend, and the festival and season peaks',
      'A rate change log, so a price move can be judged afterwards',
    ],
  },
];

export const CON_SECTIONS: ShellSection<ConSeg>[] = [
  {
    key: 'social',
    label: 'Social',
    title: 'Social',
    lead: 'The reel and post pipeline for @roam_in_heels — planned, shot, edited, approved, published.',
    plan: [
      'A calendar of what goes out this week, per channel',
      'Briefs that carry the shot list and the caption',
      'An approval step before anything publishes',
      'Reach and saves per post, read back against the week it ran',
    ],
  },
  {
    key: 'photo',
    label: 'Photos',
    title: 'Unit photos',
    lead: 'Each flat’s album — the pictures sent to a guest who asks, and the ones the listings use.',
    plan: [
      'A cover shot per unit, and a running order for the rest',
      'Which photos are stale, by the date the room last changed',
      'Albums split by room, so “the balcony” is one tap',
    ],
    opens: {
      label: 'Open unit photos',
      note: 'The albums are already live. This opens the same gallery used from the home header.',
      to: 'photos',
    },
  },
  {
    key: 'tpl',
    label: 'Templates',
    title: 'Guest messages',
    lead: 'The WhatsApp templates a guest or a host receives, and the words every unit sends.',
    plan: [
      'Templates versioned, so a wording change can be undone',
      'Which template is sent at which point of the stay',
      'A pre-arrival and a post-checkout sequence per unit',
    ],
    opens: {
      label: 'Open the message library',
      note: 'The library already runs in Operations → Add → Messages. This opens it there.',
      to: 'messages',
    },
  },
];
