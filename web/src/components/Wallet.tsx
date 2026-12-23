import { useEffect, useState } from 'react';
import { type Connector, useConnect, useConnection, useConnectors, useDisconnect } from 'wagmi';
import type { Runtime } from '../config';
import { describeError, isRejection } from '../lib/errors';
import { shortAddress } from '../lib/place';
import { OPEN_IN, isMobileBrowser } from '../open-in';
import { switchChain } from '../wagmi';
import { WALLET_ICONS } from '../wallet-icons';
import { Copy, External, Sheet } from './ui';

const Mark = ({ src }: { src?: string }) => (
  <span className="wallet-mark">{src && <img width={28} height={28} src={src} alt="" />}</span>
);

export function useSwitch(runtime: Runtime) {
  const { connector } = useConnection();
  const [state, setState] = useState<{ pending: boolean; error: string }>({ pending: false, error: '' });
  return {
    ...state,
    async switchNow() {
      if (!connector) return;
      setState({ pending: true, error: '' });
      try {
        await switchChain(connector, runtime);
        setState({ pending: false, error: '' });
      } catch (error) {
        setState({
          pending: false,
          error: isRejection(error)
            ? `You declined the switch. Claims need ${runtime.network.name}.`
            : `Your wallet could not switch. Choose ${runtime.network.name} in the wallet itself.`,
        });
      }
    },
  };
}
export type Switching = ReturnType<typeof useSwitch>;

export function WalletControl({ runtime, open, setOpen, switching }: {
  runtime: Runtime; open: boolean; setOpen(open: boolean): void; switching: Switching;
}) {
  const { address, chainId, isConnected } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: connect, isPending, variables, error, reset } = useConnect();
  const connectors = useConnectors();
  const mobile = isMobileBrowser();
  const [details, setDetails] = useState(false);

  useEffect(() => { if (isConnected) setOpen(false); }, [isConnected, setOpen]);

  // EIP-6963 names each installed extension. The generic row only stands in when discovery found none.
  const named = connectors.some((c) => c.type === 'injected' && c.id !== 'injected');
  // A phone without window.ethereum has nothing behind the generic row, but a wallet that announced itself still connects.
  const extensions = connectors.filter((c) => c.type === 'injected' && !((named || mobile) && c.id === 'injected'));
  const listed = [...extensions, ...connectors.filter((c) => c.type !== 'injected')];
  const label = (c: Connector) => c.id === 'injected' ? 'Browser wallet'
    : c.id === 'coinbaseWalletSDK' && mobile ? 'Coinbase Smart Wallet' : c.name;
  const icon = (c: Connector) => c.icon ?? (c.id === 'coinbaseWalletSDK' ? WALLET_ICONS.coinbase : undefined);

  if (isConnected && address) {
    if (chainId !== runtime.network.chainId) {
      return (
        <button type="button" className="primary" disabled={switching.pending} onClick={() => void switching.switchNow()}>
          {switching.pending ? 'Switching…' : `Switch to ${runtime.network.name}`}
        </button>
      );
    }
    return (
      <>
        <button type="button" aria-haspopup="dialog" onClick={() => setDetails(true)}>
          <span className="visually-hidden">Wallet </span><span className="mono">{shortAddress(address)}</span>
        </button>
        <Sheet open={details} title="Your wallet" onClose={() => setDetails(false)}>
          <p className="mono break">{address}</p>
          <div className="row">
            <Copy value={address} label="wallet address" />
            <External href={`${runtime.network.explorer}/address/${address}`}>View wallet on Etherscan</External>
          </div>
          <button type="button" onClick={() => { setDetails(false); disconnect({}); }}>Disconnect</button>
        </Sheet>
      </>
    );
  }
  return (
    <>
      <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>Connect wallet</button>
      <Sheet open={open} title="Connect a wallet" onClose={() => { setOpen(false); if (!isPending) reset(); }}>
        <ul className="wallets">
          {mobile && OPEN_IN.map((wallet) => (
            <li key={wallet.id}>
              <a className="wallet" href={wallet.href(location.href)}><Mark src={WALLET_ICONS[wallet.id]} />Open in {wallet.name}</a>
            </li>
          ))}
          {listed.map((c) => (
            <li key={c.uid}>
              <button type="button" className="wallet" disabled={isPending} onClick={() => connect({ connector: c })}>
                <Mark src={icon(c)} />
                {label(c)}{isPending && variables?.connector === c ? ', waiting for approval…' : ''}
              </button>
            </li>
          ))}
        </ul>
        <p className="note" role="status">
          {!error ? '' : isRejection(error) ? 'You declined the connection. Pick a wallet to try again.'
            : /provider not found/i.test(error.message) ? 'No browser wallet was found. Install one, or use Coinbase Wallet.'
              : describeError(error, runtime.network.name)}
        </p>
      </Sheet>
    </>
  );
}
