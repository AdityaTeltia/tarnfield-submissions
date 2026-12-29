'use client';
import { keyOf, locationsOf, possible } from '@/domain/facts';
import { usdShort } from '@/domain/normalize';
import type { Fact } from '@/domain/types';
import { Building, lotsOf } from './Building';

export function Plots({ facts, active, onPick }: { facts: Fact[]; active: string; onPick: (place: string) => void }) {
  const places = locationsOf(facts);
  const get = (p: string, f: string) => facts.find((x) => x.key === keyOf('location', p, f));
  const values = (p: string) => possible(facts, keyOf('location', p, 'location_total'));
  const lots = lotsOf(facts), max = Math.max(1, ...lots.map((l) => l.value));
  if (!places.length) return null;
  return (
    <div className="plots" role="group" aria-label="Locations">
      {places.map((p) => {
        const built = get(p, 'construction'), year = get(p, 'year_built'), wet = get(p, 'sprinklers'), lot = lots.find((x) => x.place === p)!;
        return (
          <button key={p} className="plot" aria-pressed={active === p} onClick={() => onPick(p)}
            aria-label={`${p}: ${built?.value ?? 'construction not found'}, ${year?.value ? `built ${year.value}` : 'year built not settled'}, sprinklers ${wet?.value?.toLowerCase() ?? 'not settled'}`}>
            <svg viewBox="0 0 160 142" aria-hidden="true"><Building lot={lot} max={max} id={`s-${p.replace(/\W/g, '-')}`} /></svg>
            <span><b>{p}{lot.unsettled && <i title="Something is not settled here" />}</b> {values(p).map(usdShort).join(' or ')}</span>
            <small>{built?.value ?? 'Construction not found'}</small>
          </button>
        );
      })}
      <p className="key">Each building is sized by insured value and coloured by construction. Dots mean sprinklers.</p>
    </div>
  );
}
