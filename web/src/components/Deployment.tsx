import type { Runtime } from '../config';
import type { Release } from '../lib/reads';
import { AddressLink, External, staleNote } from './ui';

export function Deployment({ runtime, release, failed }: { runtime: Runtime; release?: Release; failed: boolean }) {
  const { network, receipt, address, founder, sourceCommit } = runtime;
  return (
    <section className="deployment" aria-labelledby="deployment-title">
      <h2 id="deployment-title">Deployment</h2>
      <p>The P$T contract is live on {network.name}, a test network. Transfers carry no collection fee. Marketplaces are asked for a 2% royalty.</p>
      <dl>
        <div><dt>Contract</dt><dd><AddressLink address={address} explorer={network.explorer} name="Contract" /></dd></div>
        <div><dt>Founder</dt><dd><AddressLink address={founder} explorer={network.explorer} name="Founder" /></dd></div>
        <div><dt>Mined in block</dt><dd>{Number(receipt.blockNumber)}</dd></div>
        <div><dt>Source commit</dt><dd className="mono">{sourceCommit.slice(0, 10)}</dd></div>
      </dl>
      <div className="row">
        <External href={`${network.explorer}/tx/${receipt.transactionHash}`}>View deployment transaction</External>
        <a href="./deployment-receipt.json" download>Download deployment receipt</a>
      </div>
      <h3>Live checks</h3>
      {release ? (
        <>
          <ul className="checks">
            {release.checks.map((c) => <li key={c.label} className={c.ok ? 'ok' : 'bad'}><strong>{c.ok ? 'Pass' : 'Fail'}</strong> {c.label}</li>)}
          </ul>
          {failed ? <p className="alert">{staleNote(release.block)}</p> : <p className="note">Read at block {String(release.block)}.</p>}
        </>
      ) : failed ? <p className="alert">Unable to reach {network.name}. This page retries by itself.</p> : <p className="note">Waiting for {network.name}…</p>}
    </section>
  );
}
