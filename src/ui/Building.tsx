import { keyOf, locationsOf, possible } from '@/domain/facts';
import type { Fact } from '@/domain/types';

/** The colour key of the old US fire insurance maps: walls are coloured by what they are made of. */
const WALLS: { test: RegExp; fill: string }[] = [
  { test: /fire.?resist/i, fill: 'var(--map-green)' },
  { test: /masonry non|concrete|stone/i, fill: 'var(--map-blue)' },
  { test: /joisted|brick|masonry/i, fill: 'var(--map-pink)' },
  { test: /frame|wood|timber/i, fill: 'var(--map-yellow)' },
  { test: /non.?comb|steel|metal/i, fill: 'var(--map-grey)' },
];
export type Lot = { place: string; street: string | null; fill: string | null; year: string | null; wet: boolean; value: number; unsettled: boolean };

/** One lot for each location on a file, with only what is needed to draw it. */
export function lotsOf(facts: Fact[]): Lot[] {
  return locationsOf(facts).map((place) => {
    const get = (f: string) => facts.find((x) => x.key === keyOf('location', place, f)), built = get('construction')?.value;
    return {
      place, street: get('address')?.value?.split(',')[0] ?? null, fill: (built && WALLS.find((w) => w.test.test(built))?.fill) || null, year: get('year_built')?.value ?? null, wet: get('sprinklers')?.value === 'Yes',
      value: Math.max(0, ...possible(facts, keyOf('location', place, 'location_total'))), unsettled: ['construction', 'year_built', 'sprinklers', 'location_total'].some((f) => ['missing', 'conflict'].includes(get(f)?.state ?? '')),
    };
  });
}

/** A building standing on its street, in a box 160 wide and 135 high. Its area follows its insured value. */
export function Building({ lot, max, id }: { lot: Lot; max: number; id: string }) {
  const side = 46 + 50 * Math.sqrt(lot.value / Math.max(1, max)), x = 80 - side / 2 - 8, y = 112 - side, w = side + 16, mid = y + side / 2;
  return <>
    <defs><pattern id={id} width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="6.5" cy="6.5" r="1.5" fill="var(--ink)" /></pattern></defs>
    <rect x="0" y="118" width="160" height="17" fill="var(--street)" /><text x="80" y="130" textAnchor="middle" className="street">{lot.street ?? 'Address not found'}</text>
    <rect x={x} y={y} width={w} height={side} fill={lot.fill ?? 'none'} stroke="var(--ink)" strokeWidth="1.6" strokeDasharray={lot.fill ? undefined : '4 3'} />
    {lot.wet && <rect x={x + 3} y={y + 3} width={w - 6} height={side - 6} fill={`url(#${id})`} opacity=".55" />}
    {lot.year
      ? <><rect x="58" y={mid - 11} width="44" height="21" fill="var(--paper)" /><text x="80" y={mid + 4.5} textAnchor="middle" className="year">{lot.year}</text></>
      : <><rect x="54" y={mid - 12} width="52" height="23" fill="var(--paper)" stroke="var(--alert)" strokeWidth="1.4" strokeDasharray="4 3" /><text x="80" y={mid + 4.5} textAnchor="middle" className="year gap">Year?</text></>}
  </>;
}

/** The same buildings, small enough for a row in the queue. */
export function Footprints({ lots }: { lots: Lot[] }) {
  if (!lots.length) return <span />;
  const max = Math.max(1, ...lots.map((l) => l.value)), shown = lots.slice(0, 5); let x = 1;
  const open = lots.filter((l) => l.unsettled).length;
  const drawn = shown.map((l) => { const s = 9 + 10 * Math.sqrt(l.value / max), at = x; x += s + 6; return <rect key={l.place} x={at} y={24 - s} width={s + 2} height={s} fill={l.fill ?? 'none'} stroke={l.unsettled ? 'var(--alert)' : 'var(--ink)'} strokeWidth="1.2" strokeDasharray={l.unsettled ? '2.5 2' : undefined} />; });
  const more = lots.length - shown.length, wide = x + (more ? 20 : 0);
  return (
    <svg className="footprints" width={wide} height="26" viewBox={`0 0 ${wide} 26`} role="img" aria-label={`${lots.length} building${lots.length === 1 ? '' : 's'}${open ? `, ${open} with something not settled` : ''}`}>
      {drawn}
      {more > 0 && <text x={x + 1} y="23" className="street">+{more}</text>}
    </svg>
  );
}

/** A lot with nothing on it, for pages where there is nothing to show. */
export const EmptyLot = () => (
  <svg className="empty-lot" viewBox="0 0 160 142" aria-hidden="true"><rect x="0" y="118" width="160" height="17" fill="var(--street)" /><rect x="34" y="28" width="92" height="84" fill="none" stroke="var(--ink)" strokeWidth="1.6" strokeDasharray="4 3" /></svg>
);
