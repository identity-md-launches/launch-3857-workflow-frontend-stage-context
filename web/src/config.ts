import type { Abi, Address, Hex } from 'viem';
import { getAddress, isAddressEqual, keccak256, stringToHex } from 'viem';
import { foldProof, parseAllocation } from './lib/place';

/**
 * Everything the page knows about the deployment comes from imd-deployment.json, loaded beside index.html:
 * chain, RPCs, explorer, contract address and ABI path. The constants below are properties of the
 * reviewed source, not a second address map.
 */
export const SITE_NAME = 'P$T places';

/** Keccak-256 of the deployed runtime code: the build of the handoff's source commit with its immutables filled in. */
export const PLACE_CODE_HASH = '0x527932bee4b154c4ec1445b43d05462dfe7cfa04f8397e03dccd3009ca6970cf';

/** Fixed in src/Place.sol. */
export const TOTAL_PLACES = 3000;
export const FOUNDER_LAST = 60;
export const GROUPS = {
  individual: { key: 'individual', list: 'individuals', label: 'Individuals', first: 61, last: 1530, claim: 'claimIndividual' },
  organisation: { key: 'organisation', list: 'organisations', label: 'Organisations', first: 1531, last: 3000, claim: 'claimOrganisation' },
} as const;
export type GroupKey = keyof typeof GROUPS;
export type Group = (typeof GROUPS)[GroupKey];

export interface Network {
  chainId: number;
  name: string;
  testnet: boolean;
  rpcUrls: string[];
  explorer: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  faucets: string[];
}
export interface WalletAddChain {
  chainId: Hex;
  chainName: string;
  rpcUrls: string[];
  nativeCurrency: { name: string; symbol: string; decimals: number };
  blockExplorerUrls: string[];
}
interface Manifest {
  version: number;
  chainId: number;
  sourceCommit: string;
  contracts: { name: string; address: Address; abiHash: string; abiPath: string }[];
  network: Network;
  walletAddChain: WalletAddChain;
}
type Tree = { root: Hex; proofs: Record<string, Hex[]> };
export interface DeploymentReceipt {
  transactionHash: Hex;
  blockNumber: Hex;
  status: Hex;
  logs: { address: Address; topics: Hex[]; data: Hex }[];
}
export interface Runtime {
  network: Network;
  walletAddChain: WalletAddChain;
  sourceCommit: string;
  address: Address;
  abi: Abi;
  trees: Record<GroupKey, Tree>;
  receipt: DeploymentReceipt;
  founder: Address;
}

const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]))
    : v;
export const abiHash = (abi: unknown) => keccak256(stringToHex(JSON.stringify(sorted(abi)))).slice(2);

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

async function file<T>(path: string): Promise<T> {
  const response = await fetch(new URL(path, document.baseURI));
  check(response.ok, `${path} could not be loaded`);
  return response.json() as Promise<T>;
}

export function assemble(manifest: Manifest, abi: Abi, proofs: { individuals: Tree; organisations: Tree }, receipt: DeploymentReceipt): Runtime {
  const place = manifest.contracts.find((c) => c.name === 'Place');
  check(manifest.version === 1 && place, 'imd-deployment.json does not describe Place');
  check(manifest.network.chainId === manifest.chainId && Number(manifest.walletAddChain.chainId) === manifest.chainId,
    'imd-deployment.json mixes two chains');
  check(abiHash(abi) === place.abiHash, 'The contract ABI does not match its recorded hash');
  for (const tree of [proofs.individuals, proofs.organisations]) {
    for (const [member, proof] of Object.entries(tree.proofs)) {
      check(foldProof(getAddress(member), proof) === tree.root, 'proofs.json holds a proof that does not reach its root');
    }
  }
  const address = getAddress(place.address);
  check(receipt.status === '0x1', 'The deployment receipt is not a successful one');
  const founder = parseAllocation(receipt.logs, address, FOUNDER_LAST, TOTAL_PLACES);
  check(founder && !isAddressEqual(founder, address), 'The deployment receipt does not show the place allocation');
  return {
    network: manifest.network,
    walletAddChain: manifest.walletAddChain,
    sourceCommit: manifest.sourceCommit,
    address, abi, receipt, founder,
    trees: { individual: proofs.individuals, organisation: proofs.organisations },
  };
}

export async function loadRuntime(): Promise<Runtime> {
  const manifest = await file<Manifest>('imd-deployment.json');
  const abiPath = manifest.contracts.find((c) => c.name === 'Place')?.abiPath;
  check(abiPath, 'imd-deployment.json does not describe Place');
  const [abi, proofs, receipt] = await Promise.all([
    file<Abi>(abiPath),
    file<{ individuals: Tree; organisations: Tree }>('proofs.json'),
    file<DeploymentReceipt>('deployment-receipt.json'),
  ]);
  return assemble(manifest, abi, proofs, receipt);
}

export const proofFor = (runtime: Runtime, group: GroupKey, account: Address): Hex[] =>
  runtime.trees[group].proofs[account.toLowerCase()] ?? [];

export const groupOf = (id: number): 'Founder' | Group['label'] => id <= FOUNDER_LAST ? 'Founder'
  : id <= GROUPS.individual.last ? GROUPS.individual.label : GROUPS.organisation.label;
