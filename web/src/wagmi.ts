import { type Config, createConfig, fallback, http } from 'wagmi';
import { coinbaseWallet, injected } from 'wagmi/connectors';
import { type Chain, defineChain, numberToHex } from 'viem';
import { type Runtime, SITE_NAME } from './config';
import { isRejection } from './lib/errors';

export function toChain({ network }: Runtime): Chain {
  return defineChain({
    id: network.chainId,
    name: network.name,
    testnet: network.testnet,
    nativeCurrency: network.nativeCurrency,
    rpcUrls: { default: { http: network.rpcUrls } },
    blockExplorers: { default: { name: 'Etherscan', url: network.explorer } },
  });
}

/** Reads use the public RPCs in order, moving to the next when one fails. Signing stays with the wallet. */
export function createWagmi(runtime: Runtime): Config {
  const chain = toChain(runtime);
  return createConfig({
    chains: [chain],
    multiInjectedProviderDiscovery: true,
    connectors: [
      injected(),
      coinbaseWallet({ appName: SITE_NAME, preference: { options: 'all', telemetry: false } }),
    ],
    transports: {
      [chain.id]: fallback(runtime.network.rpcUrls.map((url) => http(url, { batch: true, timeout: 10_000, retryCount: 0 })), { retryCount: 0 }),
    },
  }) as unknown as Config;
}

interface Provider { request(args: { method: string; params?: unknown }): Promise<unknown> }

/** Switch, and when the wallet cannot (it usually has no test networks), offer the chain and switch again. */
export async function switchChain(connector: { getProvider(): Promise<unknown> }, runtime: Runtime) {
  const provider = await connector.getProvider() as Provider;
  const target = { method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(runtime.network.chainId) }] };
  try {
    await provider.request(target);
  } catch (error) {
    if (isRejection(error)) throw error;
    await provider.request({ method: 'wallet_addEthereumChain', params: [runtime.walletAddChain] });
    await provider.request(target);
  }
}
