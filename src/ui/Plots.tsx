'use client';
import { keyOf, locationsOf, possible } from '@/domain/facts';
import { usdShort } from '@/domain/normalize';
import type { Fact } from '@/domain/types';

/** The colour key of the old US fire insurance maps: walls are coloured by what they are made of. */
const WALLS: { test: RegExp; fill: string; name: string }[] = [
  { test: /fire.?resist/i, fill: 'var(--map-green)', name: 'Fire resistive' },
  { test: /masonry non|concrete|stone/i, fill: 'var(--map-blue)', name: 'Masonry' },
  { test: /joisted|brick|masonry/i, fill: 'var(--map-pink)', name: 'Brick and timber' },
  { test: /frame|wood|timber/i, fill: 'var(--map-yellow)', name: 'Timber' },
  { test: /non.?comb|steel|metal/i, fill: 'var(--map-grey)', name: 'Metal' },
];

export function Plots({ facts, active, onPick }: { facts: Fact[]; active: string; onPick: (place: string) => void }) {
  const places = locationsOf(facts);
  const get = (p: string, f: string) => facts.find((x) => x.key === keyOf('location', p, f));
  const values = (p: string) => possible(facts, keyOf('location', p, 'location_total'));
  const value = (p: string) => Math.max(0, ...values(p));
  const max = Math.max(1, ...places.map(value));
  if (!places.length) return null;
  return (
    <div className="plots" role="group" aria-label="Locations">
      {places.map((p) => {
        const side = 46 + 50 * Math.sqrt(value(p) / max);
        const built = get(p, 'construction'), year = get(p, 'year_built'), wet = get(p, 'sprinklers');
        const wall = built?.value ? WALLS.find((w) => w.test.test(built.value!)) : undefined;
        const x = 80 - side / 2 - 8, y = 112 - side, w = side + 16;
        const street = get(p, 'address')?.value?.split(',')[0];
        const problem = [built, year, wet, get(p, 'location_total')].some((f) => f && (f.state === 'missing' || f.state === 'conflict'));
        return (
          <button key={p} className="plot" aria-pressed={active === p} onClick={() => onPick(p)}
            aria-label={`${p}: ${built?.value ?? 'construction not found'}, ${year?.value ? `built ${year.value}` : 'year built not settled'}, sprinklers ${wet?.value?.toLowerCase() ?? 'not settled'}`}>
            <svg viewBox="0 0 160 142" aria-hidden="true">
              <defs><pattern id={`s-${p}`} width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="6.5" cy="6.5" r="1.5" fill="var(--ink)" /></pattern></defs>
              <rect x="0" y="118" width="160" height="17" fill="var(--street)" /><text x="80" y="130" textAnchor="middle" className="street">{street ?? 'Address not found'}</text>
              <rect x={x} y={y} width={w} height={side} fill={wall?.fill ?? 'none'} stroke="var(--ink)" strokeWidth="1.6" strokeDasharray={wall ? undefined : '4 3'} />
              {wet?.value === 'Yes' && <rect x={x + 3} y={y + 3} width={w - 6} height={side - 6} fill={`url(#s-${p})`} opacity=".55" />}
              {year?.value
                ? <><rect x="58" y={y + side / 2 - 11} width="44" height="21" fill="var(--paper)" /><text x="80" y={y + side / 2 + 4.5} textAnchor="middle" className="year">{year.value}</text></>
                : <><rect x="54" y={y + side / 2 - 12} width="52" height="23" fill="var(--paper)" stroke="var(--alert)" strokeWidth="1.4" strokeDasharray="4 3" /><text x="80" y={y + side / 2 + 4.5} textAnchor="middle" className="year gap">Year?</text></>}
            </svg>
            <span><b>{p}</b> {values(p).map(usdShort).join(' or ')}{problem && <i title="Something is not settled here" />}</span>
            <small>{built?.value ?? 'Construction not found'}</small>
          </button>
        );
      })}
      <p className="key">Each building is sized by insured value and coloured by construction. Dots mean sprinklers.</p>
    </div>
  );
}
