import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import type { PublicClient } from 'viem';
import { useConnection, usePublicClient } from 'wagmi';
import { ActionsProvider } from './actions';
import { ActionStatus } from './components/ActionStatus';
import { Claim } from './components/Claim';
import { Deployment } from './components/Deployment';
import { PlaceSearch, PlaceTicket } from './components/Place';
import { PlaceMap } from './components/PlaceMap';
import { WalletControl, useSwitch } from './components/Wallet';
import { type Runtime, TOTAL_PLACES } from './config';
import { describeError } from './lib/errors';
import { parsePlaceId } from './lib/place';
import { readAccount, readPlace, readRelease } from './lib/reads';

/** The looked-up place lives in the hash, so a link to one place works from any gateway path. */
const fromHash = () => parsePlaceId(location.hash.replace(/^#\/?(place\/)?/, ''), TOTAL_PLACES) ?? 1;

export function App({ runtime }: { runtime: Runtime }) {
  const { network } = runtime;
  const client = usePublicClient() as PublicClient;
  const { address, chainId } = useConnection();
  const [id, setId] = useState(fromHash);
  const [connecting, setConnecting] = useState(false);
  const switching = useSwitch(runtime);
  const select = useCallback((next: number) => {
    setId(next);
    history.replaceState(null, '', `#/place/${next}`);
  }, []);
  /** A pick on the map moves focus to the place it opened, scrolling only when the ticket is out of view. */
  const reveal = useCallback((next: number) => {
    select(next);
    requestAnimationFrame(() => {
      const heading = document.getElementById('place-title');
      const viewer = heading?.closest('.viewer');
      if (!heading || !viewer) return;
      heading.focus({ preventScroll: true });
      const { top } = heading.getBoundingClientRect();
      if (top < 0 || top > innerHeight - 80) viewer.scrollIntoView({ block: 'start' });
    });
  }, [select]);
  useEffect(() => {
    const onHash = () => setId(fromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const release = useQuery({
    queryKey: ['release'], queryFn: () => readRelease(client, runtime), refetchInterval: 30_000,
  });
  const account = useQuery({
    queryKey: ['account', address], queryFn: () => readAccount(client, runtime, address!),
    enabled: !!address && chainId === network.chainId, refetchInterval: 30_000,
  });
  const place = useQuery({
    queryKey: ['place', id], queryFn: () => readPlace(client, runtime, id), refetchInterval: 60_000,
  });

  return (
    <ActionsProvider runtime={runtime} onPlace={select}>
      <button type="button" className="skip" onClick={() => document.getElementById('main')?.focus()}>Skip to content</button>
      <header>
        <p className="brand"><img src="./favicon.svg" width="32" height="32" alt="" />P$T <span className="chain">{network.name}</span></p>
        <WalletControl runtime={runtime} open={connecting} setOpen={setConnecting} switching={switching} />
      </header>
      <main id="main" tabIndex={-1}>
        <div className="intro">
          <h1>Claim one of 3,000 places</h1>
          <p>Each place is a P$T token on {network.name}. Claiming is free; you pay only network gas.</p>
        </div>
        <Claim runtime={runtime} release={release.data} releaseFailed={release.isError}
          account={account.data} accountFailed={account.isError} onConnect={() => setConnecting(true)} switching={switching} />
        <div className="viewer">
          <PlaceSearch id={id} onSelect={select} />
          <PlaceTicket runtime={runtime} id={id} place={place.data}
            error={place.isError ? describeError(place.error, network.name) : null} onRetry={() => void place.refetch()} />
          <ActionStatus runtime={runtime} claims={false} />
        </div>
        <PlaceMap release={release.data} failed={release.isError} selected={id} onSelect={reveal} />
        <Deployment runtime={runtime} release={release.data} failed={release.isError} />
      </main>
    </ActionsProvider>
  );
}
