import { type Address, type Hex, decodeEventLog, type Abi, getAddress, hexToBigInt, isAddressEqual, keccak256, concat, pad, sha256, bytesToHex, toEventSelector, trim } from 'viem';

export type Log = { address: Address; topics: readonly Hex[]; data: Hex };

/** Leaf is keccak256 of the packed 20-byte address; each pair is hashed smaller first. */
export function foldProof(account: Address, proof: readonly Hex[]): Hex {
  return proof.reduce<Hex>(
    (h, p) => keccak256(BigInt(h) < BigInt(p) ? concat([h, p]) : concat([p, h])),
    keccak256(account),
  );
}

const CONSECUTIVE_TRANSFER = toEventSelector('ConsecutiveTransfer(uint256,uint256,address,address)');

/** Reads the constructor's two allocations out of the deployment receipt and returns the founder. */
export function parseAllocation(logs: readonly Log[], collection: Address, founderLast: number, total: number): Address | null {
  const mints = logs
    .filter((l) => isAddressEqual(l.address, collection) && l.topics[0] === CONSECUTIVE_TRANSFER)
    .map((l) => ({
      first: Number(BigInt(l.topics[1]!)), last: Number(hexToBigInt(l.data)),
      from: BigInt(l.topics[2]!), to: getAddress(pad(trim(l.topics[3]!), { size: 20 })),
    }));
  const [own, pool] = mints;
  if (mints.length !== 2 || !own || !pool || own.from !== 0n || pool.from !== 0n) return null;
  if (own.first !== 1 || own.last !== founderLast || pool.first !== founderLast + 1 || pool.last !== total) return null;
  return isAddressEqual(pool.to, collection) ? own.to : null;
}

export function parsePlaceId(input: string, total: number): number | null {
  const text = input.trim().replace(/^#/, '');
  if (!/^\d{1,6}$/.test(text)) return null;
  const id = Number(text);
  return id >= 1 && id <= total ? id : null;
}

const PREFIX = 'data:application/json;base64,';

/** The exact bytes the contract encoded, untouched by any parsing or reformatting. */
export function decodeTokenUri(uri: string): Uint8Array<ArrayBuffer> {
  if (!uri.startsWith(PREFIX)) throw new Error('This place returned metadata in an unexpected format.');
  const binary = atob(uri.slice(PREFIX.length));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export interface PlaceMetadata {
  id: number;
  chainId: number;
  collection: string;
  name: string;
  tile_id: unknown;
  holder_address: string | null;
  words: unknown;
  place_value: number;
  bound_key: string | null;
}

export interface Receipt {
  bytes: Uint8Array<ArrayBuffer>;
  text: string;
  metadata: PlaceMetadata;
  computed: Hex;
  onchain: Hex;
  /** The digest of the decoded bytes equals receiptOf at the same block. */
  matches: boolean;
  /** The metadata agrees with ownerOf, claimantOf, the chain and the collection at that block. */
  consistent: boolean;
}

export function verifyReceipt(
  uri: string, onchain: Hex,
  expected: { id: number; chainId: number; collection: Address; holder: Address | null; claimant: Address | null },
): Receipt {
  const bytes = decodeTokenUri(uri);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const metadata = JSON.parse(text) as PlaceMetadata;
  const computed = bytesToHex(sha256(bytes, 'bytes'));
  const same = (a: string | null, b: Address | null) => (a?.toLowerCase() ?? null) === (b?.toLowerCase() ?? null);
  return {
    bytes, text, metadata, computed, onchain,
    matches: computed === onchain.toLowerCase(),
    consistent: metadata.id === expected.id && metadata.chainId === expected.chainId && metadata.place_value === 1
      && same(metadata.collection, expected.collection) && same(metadata.holder_address, expected.holder)
      && same(metadata.bound_key, expected.claimant),
  };
}

/** The one event of this name the collection emitted that satisfies `where`. Null when absent or ambiguous. */
export function findEvent(
  abi: Abi, logs: readonly Log[], collection: Address, eventName: string,
  where: (args: Record<string, unknown>) => boolean,
): Record<string, unknown> | null {
  const found = logs.flatMap((log) => {
    if (!isAddressEqual(log.address, collection)) return [];
    try {
      const event = decodeEventLog({ abi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      const args = event.args as unknown as Record<string, unknown>;
      return event.eventName === eventName && where(args) ? [args] : [];
    } catch {
      return [];
    }
  });
  return found.length === 1 ? found[0]! : null;
}

export const sameAddress = (a: unknown, b: Address) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

export type Standing = 'sold-out' | 'claimed' | 'not-listed' | 'ready';

/** The contract's own order of refusal, so the page names the reason a claim would revert. */
export function standing(s: { next: number; last: number; claimed: boolean; listed: boolean }): Standing {
  if (s.claimed) return 'claimed';
  if (s.next > s.last) return 'sold-out';
  return s.listed ? 'ready' : 'not-listed';
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const count = (n: number) => n.toLocaleString('en-US');
