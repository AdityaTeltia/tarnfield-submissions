import { Building, type Lot } from './Building';

const ACROSS = 6;
/** Every building in the sample submissions on one sheet, drawn the way insurers once mapped a town. */
export function Town({ lots }: { lots: Lot[] }) {
  const max = Math.max(1, ...lots.map((l) => l.value)), bare = lots.filter((l) => !l.year).length, rows = Math.ceil(lots.length / ACROSS);
  return (
    <figure className="town">
      <svg viewBox={`0 0 ${ACROSS * 160} ${rows * 150}`} role="img" aria-label={`A map of ${lots.length} buildings from the sample submissions`}>
        {lots.map((l, i) => <g key={l.place + i} transform={`translate(${(i % ACROSS) * 160} ${Math.floor(i / ACROSS) * 150})`}><Building lot={l} max={max} id={`t-${i}`} /></g>)}
      </svg>
      <figcaption>The {lots.length} buildings in the sample submissions, sized by insured value and coloured by construction. {bare > 0 && `${bare} have no year, because nobody has told us.`}</figcaption>
    </figure>
  );
}
