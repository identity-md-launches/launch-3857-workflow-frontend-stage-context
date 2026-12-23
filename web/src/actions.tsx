import { useQueryClient } from '@tanstack/react-query';
import { getConnection, getPublicClient, writeContract } from '@wagmi/core';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Address, Hex, PublicClient } from 'viem';
import { useConfig } from 'wagmi';
import type { Runtime } from './config';
import { PageError, describeError } from './lib/errors';
import { type Request, type Sent, contractCall, outcome } from './lib/outcome';
import { type PlaceState, readPlace, readRelease } from './lib/reads';

export type Action =
  | { phase: 'checking' | 'wallet'; request: Request }
  | { phase: 'pending'; request: Request; hash: Hex; slow: boolean }
  /** Mined, with its outcome read from the receipt. The place's SHA-256 receipt is still being checked. */
  | { phase: 'verifying'; request: Request; hash: Hex; message: string }
  | { phase: 'done'; request: Request; hash: Hex; message: string; place: PlaceState | null }
  | { phase: 'failed'; request: Request; hash?: Hex; message: string };

interface Actions {
  action: Action | null;
  /** True from the click until the receipt is read. Every transaction control is locked meanwhile. */
  busy: boolean;
  run(request: Request): Promise<void>;
  resume(): void;
  dismiss(): void;
}

const Context = createContext<Actions | null>(null);
export const useActions = () => useContext(Context)!;

const storageKey = (runtime: Runtime) => `pst.pending.${runtime.network.chainId}.${runtime.address}`;
const store = {
  get(key: string): Sent | null {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') as Sent | null; } catch { return null; }
  },
  set(key: string, value: Sent | null) {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch { /* Storage can be blocked. Only resuming after a reload is lost. */ }
  },
};

export function ActionsProvider({ runtime, onPlace, children }: { runtime: Runtime; onPlace(id: number): void; children: ReactNode }) {
  const config = useConfig();
  const queries = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const locked = useRef(false);
  const sent = useRef<Sent | null>(null);

  const track = useCallback(async (item: Sent) => {
    const client = getPublicClient(config) as PublicClient;
    const { request } = item;
    let { hash } = item;
    let cancelled = false;
    locked.current = true;
    sent.current = item;
    setAction({ phase: 'pending', request, hash, slow: false });
    try {
      const receipt = await client.waitForTransactionReceipt({
        hash, timeout: 180_000, pollingInterval: 4_000,
        onReplaced(replacement) {
          cancelled = replacement.reason === 'cancelled';
          hash = replacement.transaction.hash;
          setAction({ phase: 'pending', request, hash, slow: false });
        },
      });
      if (cancelled) throw new PageError('You cancelled the transaction in your wallet, so nothing changed.');
      const { id, message } = outcome(runtime, item, receipt);
      // The receipt has settled the outcome, so show it now. The pending record stays until the check below
      // ends: a reload meanwhile reads the same receipt again instead of losing the result.
      onPlace(id);
      setAction({ phase: 'verifying', request, hash, message });
      // A failed read only loses the extra check, never the result.
      const place = await readPlace(client, runtime, id, receipt.blockNumber).catch(() => null);
      store.set(storageKey(runtime), null);
      setAction({ phase: 'done', request, hash, message, place });
    } catch (error) {
      if (!(error instanceof PageError)) {
        // No receipt could be read in time, which says nothing about the transaction itself.
        setAction({ phase: 'pending', request, hash, slow: true });
        return;
      }
      store.set(storageKey(runtime), null);
      setAction({ phase: 'failed', request, hash, message: error.message });
    }
    locked.current = false;
    sent.current = null;
    await queries.invalidateQueries();
  }, [config, onPlace, queries, runtime]);

  const run = useCallback(async (request: Request) => {
    if (locked.current) return;
    locked.current = true;
    setAction({ phase: 'checking', request });
    try {
      const client = getPublicClient(config) as PublicClient;
      const { address: account, chainId } = getConnection(config);
      if (!account) throw new PageError('Connect a wallet first.');
      if (chainId !== runtime.network.chainId) throw new PageError(`Switch your wallet to ${runtime.network.name} first.`);
      const release = await readRelease(client, runtime);
      if (!release.trusted) throw new PageError('The live contract does not match this release, so transactions are off.');
      const parameters = { address: runtime.address, abi: runtime.abi, ...contractCall(runtime, request, account), account: account as Address, value: 0n };
      await client.simulateContract(parameters);
      const now = getConnection(config);
      if (now.address !== account || now.chainId !== chainId) throw new PageError('Your wallet changed account or network. Start again.');
      setAction({ phase: 'wallet', request });
      const hash = await writeContract(config, { ...parameters, chainId } as unknown as Parameters<typeof writeContract>[1]);
      const item = { request, account, hash };
      store.set(storageKey(runtime), item);
      await track(item);
    } catch (error) {
      setAction({ phase: 'failed', request, message: describeError(error, runtime.network.name) });
      locked.current = false;
      void queries.invalidateQueries();
    }
  }, [config, queries, runtime, track]);

  // A reload must not lose a transaction that is still on its way.
  useEffect(() => {
    const item = store.get(storageKey(runtime));
    if (item?.hash && item.request && !locked.current) void track(item);
  }, [runtime, track]);

  const value = useMemo<Actions>(() => ({
    action, run,
    busy: action?.phase === 'checking' || action?.phase === 'wallet' || action?.phase === 'pending' || action?.phase === 'verifying',
    resume() { if (sent.current) void track(sent.current); },
    /** Stops watching here. A transaction that was sent continues on chain. */
    dismiss() {
      store.set(storageKey(runtime), null);
      sent.current = null;
      locked.current = false;
      setAction(null);
    },
  }), [action, run, runtime, track]);
  return <Context value={value}>{children}</Context>;
}
