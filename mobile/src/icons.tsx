import React from 'react';
import Svg, { Rect, Path, Circle, Line } from 'react-native-svg';

const INACTIVE = '#A8A7AE';
const TEAL = '#16161A';
const TEAL_LIGHT = '#E3A857';
const G_WHITE = '#FFFFFF';

type IconProps = { active: boolean; size?: number };

/* Dashboard: 4-tile grid, top-right tile accented when active */
export function DashboardIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x={3.5} y={3.5} width={7.5} height={7.5} rx={2} fill={TEAL} />
        <Rect x={13} y={3.5} width={7.5} height={7.5} rx={2} fill={TEAL_LIGHT} />
        <Rect x={3.5} y={13} width={7.5} height={7.5} rx={2} fill={TEAL} />
        <Rect x={13} y={13} width={7.5} height={7.5} rx={2} fill={TEAL} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={4} width={6.5} height={6.5} rx={1.8} stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
      <Rect x={13.5} y={4} width={6.5} height={6.5} rx={1.8} stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
      <Rect x={4} y={13.5} width={6.5} height={6.5} rx={1.8} stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
      <Rect x={13.5} y={13.5} width={6.5} height={6.5} rx={1.8} stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
    </Svg>
  );
}

/* Add: circle with plus, emphasized central action */
export function AddIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12} r={9.5} fill={TEAL} />
        <Circle cx={12} cy={12} r={9.5} stroke={TEAL_LIGHT} strokeWidth={1.5} />
        <Line x1={12} y1={7.6} x2={12} y2={16.4} stroke="#FFFFFF" strokeWidth={2.1} strokeLinecap="round" />
        <Line x1={7.6} y1={12} x2={16.4} y2={12} stroke="#FFFFFF" strokeWidth={2.1} strokeLinecap="round" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8.8} stroke={INACTIVE} strokeWidth={1.8} />
      <Line x1={12} y1={8} x2={12} y2={16} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={8} y1={12} x2={16} y2={12} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/* Logs: ledger document with entry lines */
export function LogsIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M6.5 2.75h8.1c.48 0 .94.19 1.28.53l3.09 3.09c.34.34.53.8.53 1.28V19.5a1.75 1.75 0 0 1-1.75 1.75H6.5a1.75 1.75 0 0 1-1.75-1.75v-15c0-.97.78-1.75 1.75-1.75Z"
          fill={TEAL}
        />
        <Line x1={8.4} y1={9.2} x2={15.6} y2={9.2} stroke={TEAL_LIGHT} strokeWidth={1.7} strokeLinecap="round" />
        <Line x1={8.4} y1={12.8} x2={15.6} y2={12.8} stroke={TEAL_LIGHT} strokeWidth={1.7} strokeLinecap="round" />
        <Line x1={8.4} y1={16.4} x2={12.8} y2={16.4} stroke={TEAL_LIGHT} strokeWidth={1.7} strokeLinecap="round" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.75 3.4h7.7c.35 0 .68.14.92.38l2.85 2.85c.24.24.38.57.38.92V19.3c0 .72-.58 1.3-1.3 1.3H6.75c-.72 0-1.3-.58-1.3-1.3V4.7c0-.72.58-1.3 1.3-1.3Z"
        stroke={INACTIVE}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Line x1={8.6} y1={9.4} x2={15.4} y2={9.4} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={8.6} y1={12.9} x2={15.4} y2={12.9} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={8.6} y1={16.4} x2={12.6} y2={16.4} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/* Inventory: isometric box, lid seam accented when active */
export function InventoryIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7L12 2.5Z" fill={TEAL} />
        <Path d="M3.5 7 12 11.5 20.5 7" stroke={TEAL_LIGHT} strokeWidth={1.6} strokeLinejoin="round" />
        <Line x1={12} y1={11.5} x2={12} y2={21.5} stroke={TEAL_LIGHT} strokeWidth={1.6} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z" stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
      <Path d="M4 7.5 12 12l8-4.5" stroke={INACTIVE} strokeWidth={1.8} strokeLinejoin="round" />
      <Line x1={12} y1={12} x2={12} y2={21} stroke={INACTIVE} strokeWidth={1.8} />
    </Svg>
  );
}


/* Action: checklist — a ticked line above two pending lines */
export function ActionIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path d="M3.5 7.2l2 2 3.2-3.4" stroke={TEAL_LIGHT} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        <Rect x={11} y={6.1} width={9.5} height={2.1} rx={1.05} fill={TEAL} />
        <Rect x={3.5} y={12.2} width={17} height={2.1} rx={1.05} fill={TEAL} />
        <Rect x={3.5} y={17.2} width={12} height={2.1} rx={1.05} fill={TEAL} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3.5 7.2l2 2 3.2-3.4" stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1={11.5} y1={7.2} x2={20.5} y2={7.2} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={3.5} y1={13.2} x2={20.5} y2={13.2} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={3.5} y1={18.2} x2={15.5} y2={18.2} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/* Calendar: a month grid with a booked stay running across it */
export function CalendarIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x={3} y={5} width={18} height={16} rx={3} fill={TEAL} />
        <Line x1={7.5} y1={2.8} x2={7.5} y2={6} stroke={TEAL} strokeWidth={2} strokeLinecap="round" />
        <Line x1={16.5} y1={2.8} x2={16.5} y2={6} stroke={TEAL} strokeWidth={2} strokeLinecap="round" />
        <Rect x={6} y={11.4} width={9} height={2.6} rx={1.3} fill={TEAL_LIGHT} />
        <Rect x={6} y={16} width={5.5} height={2.6} rx={1.3} fill="#FFFFFF" opacity={0.55} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.6} y={5.6} width={16.8} height={14.8} rx={2.8} stroke={INACTIVE} strokeWidth={1.8} />
      <Line x1={3.6} y1={9.6} x2={20.4} y2={9.6} stroke={INACTIVE} strokeWidth={1.8} />
      <Line x1={7.8} y1={3.4} x2={7.8} y2={6.2} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={16.2} y1={3.4} x2={16.2} y2={6.2} stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Rect x={6.6} y={12.6} width={8} height={2.2} rx={1.1} fill={INACTIVE} />
    </Svg>
  );
}

/* Team: two people, the one in front accented when active */
export function TeamIcon({ active, size = 24 }: IconProps) {
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx={16.2} cy={7.6} r={2.9} fill={TEAL_LIGHT} />
        <Path d="M11.6 19.5c.3-3.2 2.2-5.3 4.6-5.3s4.3 2.1 4.6 5.3H11.6Z" fill={TEAL_LIGHT} />
        <Circle cx={9} cy={8} r={3.5} fill={TEAL} />
        <Path d="M2.8 20.5c.3-4 2.9-6.6 6.2-6.6s5.9 2.6 6.2 6.6H2.8Z" fill={TEAL} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={9} cy={8} r={3.3} stroke={INACTIVE} strokeWidth={1.8} />
      <Path d="M3.4 20c.4-3.6 2.7-5.9 5.6-5.9s5.2 2.3 5.6 5.9" stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
      <Circle cx={16.4} cy={8.4} r={2.6} stroke={INACTIVE} strokeWidth={1.8} />
      <Path d="M17.2 14.3c2.1.4 3.4 2.4 3.6 5.2" stroke={INACTIVE} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/* ── Marketing studio sections ─────────────────────────────────────────── */

/* Enquiries: an envelope, flap accented when active */
export function MailIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={2.8} y={5.4} width={18.4} height={13.2} rx={2.6} fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} />
      <Path d="M3.6 7.6 12 13.4l8.4-5.8" stroke={active ? TEAL_LIGHT : c} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

/* Campaigns: a message going out — a paper plane over its trail */
export function CampaignIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20.6 4.2 3.9 10.4c-.7.3-.7 1.3 0 1.5l6.2 2.1 2.1 6.2c.2.7 1.2.7 1.5 0L20.6 4.2Z"
        fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} strokeLinejoin="round" />
      <Path d="M20.6 4.2 10.1 14" stroke={active ? TEAL_LIGHT : c} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/* Channels: where the booking came from — three sources feeding one bar */
export function ChannelsIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.4} y={13.6} width={4.4} height={7} rx={1.4} fill={c} />
      <Rect x={9.8} y={9.2} width={4.4} height={11.4} rx={1.4} fill={active ? TEAL_LIGHT : c} />
      <Rect x={16.2} y={4.4} width={4.4} height={16.2} rx={1.4} fill={c} />
    </Svg>
  );
}

/* Pricing: a price tag with its hole */
export function PriceIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12.4 2.9h6.1c1.4 0 2.6 1.2 2.6 2.6v6.1c0 .7-.3 1.4-.8 1.9l-6.8 6.8a2.6 2.6 0 0 1-3.7 0l-6.1-6.1a2.6 2.6 0 0 1 0-3.7l6.8-6.8c.5-.5 1.2-.8 1.9-.8Z"
        fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} strokeLinejoin="round" />
      <Circle cx={16.9} cy={7.1} r={1.9} fill={active ? TEAL_LIGHT : 'none'} stroke={active ? TEAL_LIGHT : c} strokeWidth={1.8} />
    </Svg>
  );
}

/* ── Analytics studio sections ─────────────────────────────────────────── */

/* Ledger: a ruled book, with the running balance line picked out in gold */
export function LedgerIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5.2 3.4h11.4c1.2 0 2.2 1 2.2 2.2v12.8c0 1.2-1 2.2-2.2 2.2H5.2V3.4Z"
        fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} strokeLinejoin="round" />
      <Line x1={5.2} y1={3.4} x2={5.2} y2={20.6} stroke={active ? G_WHITE : c} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={8.6} y1={8.4} x2={15.4} y2={8.4} stroke={active ? G_WHITE : c} strokeWidth={1.6} strokeLinecap="round" />
      <Line x1={8.6} y1={12} x2={15.4} y2={12} stroke={active ? TEAL_LIGHT : TEAL_LIGHT} strokeWidth={1.6} strokeLinecap="round" />
      <Line x1={8.6} y1={15.6} x2={12.6} y2={15.6} stroke={active ? G_WHITE : c} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}

/* ── Content studio sections ───────────────────────────────────────────── */

/* Social: a reel frame with a play mark */
export function SocialIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={4.2} width={18} height={15.6} rx={4} fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} />
      <Path d="M10.2 9.1 15.4 12l-5.2 2.9V9.1Z" fill={active ? TEAL_LIGHT : c} />
    </Svg>
  );
}

/* Photos: a picture with a sun and a hill */
export function PhotoIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={4.6} width={18} height={14.8} rx={3.2} fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} />
      <Circle cx={8.6} cy={9.6} r={1.9} fill={active ? TEAL_LIGHT : c} />
      <Path d="M4.4 17.4 10 12l4 3.6 2.6-2.4 3 3.4" stroke={active ? '#FFFFFF' : c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={active ? 0.9 : 1} />
    </Svg>
  );
}

/* Templates: a message bubble over a stacked copy */
export function TemplateIcon({ active, size = 24 }: IconProps) {
  const c = active ? TEAL : INACTIVE;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={6.6} y={3.2} width={14.2} height={11} rx={3} fill={active ? TEAL_LIGHT : 'none'} stroke={active ? TEAL_LIGHT : c} strokeWidth={1.8} />
      <Path d="M3.2 8.4c0-1.7 1.3-3 3-3h8.2c1.7 0 3 1.3 3 3v5.4c0 1.7-1.3 3-3 3H9.1l-4 3.3v-3.4a3 3 0 0 1-1.9-2.9V8.4Z"
        fill={active ? c : G_WHITE} stroke={c} strokeWidth={1.8} strokeLinejoin="round" />
    </Svg>
  );
}

export const TAB_ICONS = {
  action: ActionIcon, cal: CalendarIcon, dash: DashboardIcon, add: AddIcon, team: TeamIcon,
  logs: LogsIcon, inv: InventoryIcon,
  camp: CampaignIcon, enq: MailIcon, chan: ChannelsIcon, price: PriceIcon,
  report: DashboardIcon, ledger: LedgerIcon, blog: LogsIcon, elog: PriceIcon,
  social: SocialIcon, photo: PhotoIcon, tpl: TemplateIcon,
};

/* ── the four studio marks ─────────────────────────────────────────────────
   Drawn on the home tiles, not in a tab bar, so these take a colour rather
   than an active flag: the tile owns the accent. */
type MarkProps = { size?: number; color?: string; accent?: string };

/* Operations: the building we run, with a key line through it */
export function OpsMark({ size = 28, color = TEAL, accent = TEAL_LIGHT }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Path d="M4.5 13.8 16 5l11.5 8.8" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7.2 14.4v10.4c0 1.2 1 2.2 2.2 2.2h13.2c1.2 0 2.2-1 2.2-2.2V14.4" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x={13.2} y={17.6} width={5.6} height={9.4} rx={1.4} fill={accent} />
    </Svg>
  );
}

/* Analytics: a rising line over its axis, with the last point marked */
export function AnalyticsMark({ size = 28, color = TEAL, accent = TEAL_LIGHT }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Path d="M5 5v20.5c0 .8.7 1.5 1.5 1.5H27" stroke={color} strokeWidth={2.4} strokeLinecap="round" />
      <Path d="M9.5 21.5 14.5 15l4.5 3.5L26 9.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={26} cy={9.5} r={3.1} fill={accent} />
    </Svg>
  );
}

/* Marketing: a megaphone with its sound carrying */
export function MarketingMark({ size = 28, color = TEAL, accent = TEAL_LIGHT }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Path d="M4.5 13.2 21 7.2v17.6L4.5 18.8a1.6 1.6 0 0 1-1.1-1.5v-2.6c0-.7.5-1.3 1.1-1.5Z"
        fill={color} stroke={color} strokeWidth={2.2} strokeLinejoin="round" />
      <Path d="M8.6 18.2v6.2c0 1.1.9 2 2 2h1.2c1.1 0 2-.9 2-2v-4.6" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Path d="M24.8 11.4a7 7 0 0 1 0 9.2M27.8 8a11.4 11.4 0 0 1 0 16" stroke={accent} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/* Content: a camera aperture over a frame — the shoot, not the ledger */
export function ContentMark({ size = 28, color = TEAL, accent = TEAL_LIGHT }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Rect x={3.4} y={7.4} width={25.2} height={19.2} rx={4.4} stroke={color} strokeWidth={2.4} />
      <Path d="M11.2 7.4l1.9-2.6c.4-.5 1-.8 1.6-.8h2.6c.6 0 1.2.3 1.6.8l1.9 2.6" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={16} cy={17} r={5.4} fill={accent} />
      <Circle cx={16} cy={17} r={2.1} fill="#FFFFFF" opacity={0.85} />
    </Svg>
  );
}

/* A spray bottle. The one tile a caretaker ever sees, and the one icon in the
   app that has to carry its meaning without the word beside it being read. */
export function CaretakerMark({ size = 28, color = TEAL, accent = TEAL_LIGHT }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Path d="M12.2 11.6h6.6a3 3 0 013 3v10.8a2.6 2.6 0 01-2.6 2.6h-7.4a2.6 2.6 0 01-2.6-2.6V14.6a3 3 0 013-3z"
        stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M13.4 11.6V7.9c0-.7.6-1.3 1.3-1.3h2.6c.7 0 1.3.6 1.3 1.3v3.7" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M18.6 8.4h4.2l2.4-2.6" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x={11.9} y={17} width={7.2} height={5.6} rx={1.6} fill={accent} />
      <Circle cx={27.4} cy={10.6} r={1.5} fill={accent} />
      <Circle cx={24.4} cy={14.4} r={1.2} fill={accent} />
    </Svg>
  );
}

export const STUDIO_MARKS = {
  ops: OpsMark, analytics: AnalyticsMark, marketing: MarketingMark, content: ContentMark,
  caretaker: CaretakerMark,
};
