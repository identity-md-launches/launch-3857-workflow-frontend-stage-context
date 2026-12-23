import { useConnection, useDisconnect } from 'wagmi';
import { getAddress } from 'viem';
import { useActions } from '../actions';
import { GROUPS, type GroupKey, type Runtime } from '../config';
import { type Standing, count, shortAddress } from '../lib/place';
import type { AccountState, Release } from '../lib/reads';
import type { Switching } from './Wallet';
import { ActionStatus } from './ActionStatus';
import { External, staleNote } from './ui';

const VERDICT: Record<Standing, string> = {
  ready: 'You can claim one place.',
  claimed: 'This wallet has already claimed here.',
  'not-listed': 'This wallet is not on the list.',
  'sold-out': 'Every place here has been claimed.',
};

export function Claim({ runtime, release, releaseFailed, account, accountFailed, onConnect, switching }: {
  runtime: Runtime; release?: Release; releaseFailed: boolean; account?: AccountState; accountFailed: boolean;
  onConnect(): void; switching: Switching;
}) {
  const { address, chainId, isConnected } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const { action, busy, run } = useActions();
  const { network } = runtime;
  const wrongChain = isConnected && chainId !== network.chainId;
  const ready = isConnected && !wrongChain;
  const untrusted = release && !release.trusted;
  const members = [...new Set(Object.values(runtime.trees).flatMap((tree) => Object.keys(tree.proofs)))];
  const unlisted = account && Object.values(account.standing).every((s) => s === 'not-listed');

  const row = (key: GroupKey) => {
    const group = GROUPS[key];
    const next = release?.next[key];
    const left = next === undefined ? null : group.last - next + 1;
    const standing = ready ? account?.standing[key] : undefined;
    const mine = busy && action?.request.kind === 'claim' && action.request.group === key;
    const verdict = !ready ? null
      : standing ? (accountFailed ? `Last checked: ${VERDICT[standing]} Refresh failed; retrying.` : VERDICT[standing])
        : accountFailed ? 'Eligibility could not be read. Retrying…' : 'Checking eligibility…';
    // Disconnected, the button opens the wallet list. Connected, it can only send once every check has passed
    // on the latest read: a failed refresh leaves the last numbers up but not the action.
    const fresh = !releaseFailed && !accountFailed;
    const enabled = isConnected ? ready && fresh && !!release?.trusted && standing === 'ready' && !busy : !untrusted;
    return (
      <li key={key} className={`group ${key}`}>
        <h3>{group.label}</h3>
        <p className="stock">
          <span className="number">{left === null ? '…' : count(left)}</span> of {count(group.last - group.first + 1)} left
          {left !== null && left > 0 && <span className="next">, next is #{next}</span>}
        </p>
        <button type="button" disabled={!enabled} className={isConnected && enabled ? 'primary' : undefined}
          aria-describedby={verdict ? `${key}-verdict` : undefined}
          onClick={() => (isConnected ? void run({ kind: 'claim', group: key }) : onConnect())}>
          {mine ? 'Claiming…' : `Claim as ${key}`}
        </button>
        {verdict && <p id={`${key}-verdict`} className={`verdict ${standing ?? ''}`}>{verdict}</p>}
      </li>
    );
  };

  return (
    <section className="claim" aria-label="Claim a place">
      <ul className="groups">{(Object.keys(GROUPS) as GroupKey[]).map(row)}</ul>
      {members.length === 1 && (!ready || unlisted) && (
        <p className="notice">Only <span className="mono break">{getAddress(members[0]!)}</span> can claim, once per group. Anyone can verify a place.</p>
      )}
      {releaseFailed && (release
        ? <p className="alert" role="alert">{staleNote(release.block)}</p>
        : <p className="alert" role="alert">Unable to reach {network.name}. Check your connection. This page retries by itself.</p>)}
      {untrusted && <p className="alert" role="alert">The live contract does not match this release, so claims are off. See Deployment below.</p>}
      {wrongChain && (
        <div className="notice">
          <p>{shortAddress(address!)} is on another network. Switch to {network.name} to check eligibility.</p>
          {switching.error && <p className="alert" role="alert">{switching.error}</p>}
          <button type="button" className="quiet" onClick={() => disconnect({})}>Disconnect</button>
        </div>
      )}
      {ready && account && !unlisted && account.balance === 0n && (
        <p className="notice">This wallet holds no {network.name} ETH for gas. <External href={network.faucets[0]!}>Get test ETH from a faucet</External></p>
      )}
      <ActionStatus runtime={runtime} claims />
      <p className="note">You receive your group’s next free place. No proof reserves a particular one.</p>
    </section>
  );
}
