import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { FOUNDER_LAST, GROUPS, TOTAL_PLACES, groupOf } from '../config';
import { count } from '../lib/place';
import type { Release } from '../lib/reads';
import { staleNote } from './ui';

const COLUMNS = 60;
const ROWS = TOTAL_PLACES / COLUMNS;
/** Room at the edges for the enlarged selected square. */
const INSET = 5;
const PAINT = {
  Founder: ['--group-founder', '--group-founder'],
  Individuals: ['--group-individual', '--group-individual-soft'],
  Organisations: ['--group-organisation', '--group-organisation-soft'],
} as const;

/** Every place in ID order, 60 to a row, so the first row is the founder's. Claims fill each group from its start. */
export function PlaceMap({ release, failed, selected, onSelect }: { release?: Release; failed: boolean; selected: number; onSelect(id: number): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  // Without a release read nothing is known about claims, so cells keep their group but show no status.
  const known = !!release;
  const nextIndividual = release?.next.individual ?? GROUPS.individual.first;
  const nextOrganisation = release?.next.organisation ?? GROUPS.organisation.first;
  const taken = (id: number) => id <= FOUNDER_LAST || id < (id <= GROUPS.individual.last ? nextIndividual : nextOrganisation);

  useEffect(() => {
    const element = canvas.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext('2d');
    if (!width || !context) return;
    const styles = getComputedStyle(element);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const scale = window.devicePixelRatio || 1;
    const cell = (width - INSET * 2) / COLUMNS;
    const size = cell - Math.max(1, cell * 0.16);
    element.width = Math.round(width * scale);
    element.style.height = `${cell * ROWS + INSET * 2}px`;
    element.height = Math.round((cell * ROWS + INSET * 2) * scale);
    context.scale(scale, scale);
    const corner = (id: number) => [INSET + ((id - 1) % COLUMNS) * cell, INSET + Math.floor((id - 1) / COLUMNS) * cell] as const;
    for (let id = 1; id <= TOTAL_PLACES; id++) {
      const unknown = !known && id > FOUNDER_LAST;
      context.fillStyle = token(unknown ? '--map-unknown' : PAINT[groupOf(id)][taken(id) ? 0 : 1]);
      context.fillRect(...corner(id), size, size);
      if (unknown) {
        // The group still shows, as a bar in its color, but neither solid nor pale.
        context.fillStyle = token(PAINT[groupOf(id)][0]);
        context.fillRect(corner(id)[0], corner(id)[1] + size * 0.6, size, size * 0.4);
      }
    }
    // The selected square is larger than its neighbours, so shape as well as color marks it.
    for (const id of hover ? [hover, selected] : [selected]) {
      const [x, y] = corner(id);
      const grow = Math.max(2, cell * 0.35);
      context.fillStyle = token('--highlight');
      context.strokeStyle = token('--text');
      context.lineWidth = 2;
      context.fillRect(x - grow, y - grow, size + grow * 2, size + grow * 2);
      context.strokeRect(x - grow, y - grow, size + grow * 2, size + grow * 2);
    }
  }, [width, selected, hover, known, nextIndividual, nextOrganisation]);

  const locate = (event: MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const column = Math.floor(((event.clientX - box.left - INSET) / (box.width - INSET * 2)) * COLUMNS);
    const row = Math.floor(((event.clientY - box.top - INSET) / (box.height - INSET * 2)) * ROWS);
    return column >= 0 && column < COLUMNS && row >= 0 && row < ROWS ? row * COLUMNS + column + 1 : null;
  };
  const shown = hover ?? selected;
  const claimed = {
    individual: count(nextIndividual - GROUPS.individual.first),
    organisation: count(nextOrganisation - GROUPS.organisation.first),
  };
  const status = known ? `Claimed so far: ${claimed.individual} of 1,470 for individuals and ${claimed.organisation} of 1,470 for organisations. The place ID field looks up any of them.`
    : failed ? 'Claim status unavailable. The place ID field looks up any place.'
      : 'Reading claim status. The place ID field looks up any place.';
  return (
    <section className="map" aria-labelledby="map-title">
      <h2 id="map-title">All 3,000 places</h2>
      <p>Pick a square to look it up. {known ? 'Solid squares have been given out; pale ones are still to be claimed.' : status}</p>
      {known && failed && <p className="alert">{staleNote(release.block)}</p>}
      <canvas ref={canvas} role="img"
        aria-label={`Map of every place. The founder received 60. ${status}`}
        onMouseMove={(event) => setHover(locate(event))} onMouseLeave={() => setHover(null)}
        onClick={(event) => { const id = locate(event); setHover(null); if (id) onSelect(id); }} />
      <p className="map-caption" aria-hidden="true">
        #{shown}, {groupOf(shown)}{!release ? '' : shown <= FOUNDER_LAST ? ', allocated' : taken(shown) ? ', claimed' : ', unclaimed'}
      </p>
      <ul className="legend">
        <li><span className="swatch founder" />Founder, 1–60</li>
        <li><span className="swatch individual" />Individuals, 61–1530{release && `: ${claimed.individual} claimed`}</li>
        <li><span className="swatch organisation" />Organisations, 1531–3000{release && `: ${claimed.organisation} claimed`}</li>
      </ul>
    </section>
  );
}
