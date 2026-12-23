import { type FormEvent, useEffect, useId, useState } from 'react';
import { type Hex, getAddress, isAddress, isAddressEqual } from 'viem';
import { useConnection } from 'wagmi';
import { useActions } from '../actions';
import { FOUNDER_LAST, type Runtime, TOTAL_PLACES, groupOf } from '../config';
import { parsePlaceId } from '../lib/place';
import type { PlaceState } from '../lib/reads';
import { AddressLink, Copy, External } from './ui';

export function PlaceSearch({ id, onSelect }: { id: number; onSelect(id: number): void }) {
  const [text, setText] = useState(String(id));
  const [invalid, setInvalid] = useState(false);
  const field = useId();
  useEffect(() => { setText(String(id)); setInvalid(false); }, [id]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = parsePlaceId(text, TOTAL_PLACES);
    setInvalid(next === null);
    if (next === null) event.currentTarget.querySelector('input')?.focus();
    else onSelect(next);
  };
  return (
    <form className="search" onSubmit={submit} noValidate>
      <label htmlFor={field}>Place ID, 1–3000</label>
      <div className="search-row">
        <input id={field} name="place" inputMode="numeric" autoComplete="off" value={text} maxLength={7}
          aria-invalid={invalid} aria-describedby={invalid ? `${field}-error` : undefined}
          onChange={(event) => setText(event.target.value)} />
        <button type="submit">Look up</button>
        <button type="button" className="step" aria-label="Previous place" disabled={id <= 1} onClick={() => onSelect(id - 1)}><Arrow back /></button>
        <button type="button" className="step" aria-label="Next place" disabled={id >= TOTAL_PLACES} onClick={() => onSelect(id + 1)}><Arrow /></button>
      </div>
      {invalid && <p id={`${field}-error`} className="alert" role="alert">Enter a whole number from 1 to 3000.</p>}
    </form>
  );
}

const Arrow = ({ back }: { back?: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" style={back ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M3 9h11M9.5 4.5L14 9l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** One bar per digest byte: the page's own hash above the line, the contract's below. Equal digests mirror. */
function Bars({ computed, onchain }: { computed: Hex; onchain: Hex }) {
  const heights = (hex: Hex) => hex.slice(2).match(/../g)!.map((pair) => 3 + (parseInt(pair, 16) / 255) * 25);
  return (
    <svg className="bars" viewBox="0 0 320 60" preserveAspectRatio="none" aria-hidden="true">
      {heights(computed).map((height, i) => <rect key={i} x={i * 10 + 1} y={29 - height} width="8" height={height} />)}
      {heights(onchain).map((height, i) => <rect key={i} className="lower" x={i * 10 + 1} y={31} width="8" height={height} />)}
    </svg>
  );
}

function Download({ id, bytes }: { id: number; bytes: Uint8Array<ArrayBuffer> }) {
  const [href, setHref] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
    setHref(url);
    return () => URL.revokeObjectURL(url);
  }, [bytes]);
  return <a className="button" href={href} download={`place-${id}.json`}>Download original JSON</a>;
}

export function PlaceTicket({ runtime, id, place, error, onRetry }: {
  runtime: Runtime; id: number; place?: PlaceState; error: string | null; onRetry(): void;
}) {
  const { address, chainId } = useConnection();
  const { explorer, name } = runtime.network;
  const mine = !!place?.holder && !!address && isAddressEqual(place.holder, address) && chainId === runtime.network.chainId;
  return (
    <article className="ticket" aria-labelledby="place-title" aria-busy={!place && !error}>
      <div className="ticket-head">
        <h2 id="place-title" tabIndex={-1}>Place #{id}</h2>
        {place && <p>$PLACE {place.receipt.metadata.place_value}</p>}
      </div>
      {!place && !error && <p className="ticket-wait" role="status">Reading place #{id} from {name}…</p>}
      {!place && error && (
        <div className="ticket-wait" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Try again</button></div>
      )}
      {place && (
        <div className="ticket-body">
          <dl>
            <div><dt>Holder</dt><dd>{place.holder
              ? <AddressLink address={place.holder} explorer={explorer} name="Holder" note={mine ? 'You' : undefined} />
              : 'Unclaimed, held by the contract'}</dd></div>
            <div><dt>Group</dt><dd>{groupOf(id)}</dd></div>
            <div><dt>Claimed by</dt><dd>{place.claimant
              ? <AddressLink address={place.claimant} explorer={explorer} name="Claimant" />
              : id <= FOUNDER_LAST ? 'No claim, allocated at deployment' : 'Nobody yet'}</dd></div>
            <div><dt>Place account</dt><dd>
              <AddressLink address={place.account} explorer={explorer} name="Place account" note={place.accountActive ? 'Active' : 'Not active yet'} />
            </dd></div>
          </dl>
          <Proof place={place} />
          <div className="row">
            <Download id={id} bytes={place.receipt.bytes} />
            <External href={`${explorer}/nft/${runtime.address}/${id}`}>View place on Etherscan</External>
          </div>
          <details>
            <summary>Show metadata</summary>
            <pre className="mono">{place.receipt.text}</pre>
          </details>
          {mine && <Manage key={id} runtime={runtime} place={place} />}
        </div>
      )}
    </article>
  );
}

function Proof({ place: { id, block, receipt } }: { place: PlaceState }) {
  const [title, text] = !receipt.matches
    ? ['Receipt does not match', 'The metadata bytes do not hash to the contract’s receipt. Do not rely on them.']
    : !receipt.consistent
      ? ['Receipt matches, details differ', 'The metadata disagrees with the holder, claimant or collection the contract reports.']
      : ['Receipt verified', `The SHA-256 of this place’s metadata equals receiptOf(${id}) at block ${block}.`];
  return (
    <section className={`proof ${receipt.matches && receipt.consistent ? 'ok' : 'bad'}`} aria-labelledby="proof-title">
      <h3 id="proof-title">{title}</h3>
      <p>{text}</p>
      <Bars computed={receipt.computed} onchain={receipt.onchain} />
      <dl className="digests">
        <div><dt>Computed on this page</dt><dd className="mono break">{receipt.computed.slice(2)}</dd></div>
        <div><dt>Returned by the contract</dt><dd className="mono break">{receipt.onchain.slice(2)}</dd></div>
      </dl>
      <div><Copy value={receipt.computed.slice(2)} label="SHA-256" /></div>
    </section>
  );
}

/** Controls that only the connected holder of this place can use. */
function Manage({ runtime, place }: { runtime: Runtime; place: PlaceState }) {
  const { run, busy, action } = useActions();
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const field = useId();
  const running = busy ? action?.request.kind : null;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = to.trim();
    const problem = !isAddress(value) ? 'Enter a full address: 0x followed by 40 characters.'
      : BigInt(value) === 0n || isAddressEqual(value, runtime.address) ? 'A place cannot be sent to that address. Use a wallet address.'
        : isAddressEqual(value, place.account) ? 'A place cannot be sent to its own account. Use a wallet address.'
          : isAddressEqual(value, place.holder!) ? 'You already hold this place. Enter another address.' : '';
    setError(problem);
    if (problem) event.currentTarget.querySelector('input')?.focus();
    else void run({ kind: 'transfer', id: place.id, to: getAddress(value) });
  };
  return (
    <section className="manage" aria-labelledby="manage-title">
      <h3 id="manage-title">Manage your place</h3>
      {!place.accountActive && (
        <div>
          <p>Create this place’s own account, a wallet controlled by whoever holds the place.</p>
          <button type="button" disabled={busy} onClick={() => void run({ kind: 'activate', id: place.id })}>
            {running === 'activate' ? 'Activating…' : 'Activate account'}
          </button>
        </div>
      )}
      <form onSubmit={submit} noValidate>
        <label htmlFor={field}>Send to address</label>
        <input id={field} name="recipient" className="mono" autoComplete="off" spellCheck={false} placeholder="0x…" value={to}
          aria-invalid={!!error} aria-describedby={`${field}-help`} onChange={(event) => { setTo(event.target.value); setError(''); }} />
        <p id={`${field}-help`} className={error ? 'alert' : 'note'} role={error ? 'alert' : undefined}>
          {error || 'Whoever receives it also controls its account. You cannot undo a transfer.'}
        </p>
        <button type="submit" disabled={busy}>{running === 'transfer' ? 'Sending…' : `Send place #${place.id}`}</button>
      </form>
    </section>
  );
}
