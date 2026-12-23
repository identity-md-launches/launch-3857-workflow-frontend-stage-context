import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { shortAddress } from '../lib/place';

export function External({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  return <a href={href} target="_blank" rel="noreferrer" aria-label={label}>{children}</a>;
}

export function Copy({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <button type="button" className="quiet" onClick={() => void copy()}>
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Not copied' : 'Copy'}</span>
      <span className="visually-hidden"> {label}</span>
    </button>
  );
}

export function AddressLink({ address, explorer, name, note }: { address: string; explorer: string; name: string; note?: string }) {
  return (
    <span className="address">
      <External href={`${explorer}/address/${address}`} label={`${name} ${shortAddress(address)} on Etherscan`}>
        <span className="mono" title={address}>{shortAddress(address)}</span>
      </External>
      <Copy value={address} label={`${name.toLowerCase()} address`} />
      {note && <span className="note">{note}</span>}
    </span>
  );
}

/** Native modal dialog: the browser supplies the focus trap, Escape and focus return. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={heading} onClose={onClose}
      onClick={(event) => { if (event.target === ref.current) onClose(); }}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id={heading}>{title}</h2>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}
