import { type Address, type Hex, type PublicClient, getAddress, isAddressEqual, keccak256 } from 'viem';
import { GROUPS, type GroupKey, PLACE_CODE_HASH, type Runtime, proofFor } from '../config';
import { type Receipt, type Standing, standing, verifyReceipt } from './place';

function reader(client: PublicClient, runtime: Runtime, blockNumber: bigint) {
  return <T>(functionName: string, ...args: unknown[]) => client.readContract({
    address: runtime.address, abi: runtime.abi, functionName, args, blockNumber,
  }) as Promise<T>;
}

/** A node behind a load balancer can lag the block it was just told about, so a failed pass is repeated. */
async function atBlock<T>(client: PublicClient, blockNumber: bigint | undefined, read: (block: bigint) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(blockNumber ?? await client.getBlockNumber({ cacheTime: 0 }));
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
}

export interface Release {
  block: bigint;
  next: Record<GroupKey, number>;
  /** Each comparison of the live contract with the release this page was built for. */
  checks: { label: string; ok: boolean }[];
  trusted: boolean;
}

export const readRelease = (client: PublicClient, runtime: Runtime) => atBlock<Release>(client, undefined, async (block) => {
  const read = reader(client, runtime, block);
  const [chainId, code, individualsRoot, organisationsRoot, founder, nextIndividual, nextOrganisation] = await Promise.all([
    client.getChainId(),
    client.getCode({ address: runtime.address, blockNumber: block }),
    read<Hex>('individualsRoot'), read<Hex>('organisationsRoot'), read<Address>('founder'),
    read<bigint>('nextIndividualId'), read<bigint>('nextOrganisationId'),
  ]);
  const checks = [
    { label: `Chain ID is ${runtime.network.chainId}`, ok: chainId === runtime.network.chainId },
    { label: 'Contract code matches the reviewed build', ok: !!code && keccak256(code) === PLACE_CODE_HASH },
    { label: 'Individuals list matches the bundled proofs', ok: individualsRoot === runtime.trees.individual.root },
    { label: 'Organisations list matches the bundled proofs', ok: organisationsRoot === runtime.trees.organisation.root },
    { label: 'Founder matches the deployment receipt', ok: isAddressEqual(founder, runtime.founder) },
  ];
  return {
    block, checks, trusted: checks.every((c) => c.ok),
    next: { individual: Number(nextIndividual), organisation: Number(nextOrganisation) },
  };
});

export interface AccountState {
  block: bigint;
  balance: bigint;
  standing: Record<GroupKey, Standing>;
}

export const readAccount = (client: PublicClient, runtime: Runtime, account: Address) =>
  atBlock<AccountState>(client, undefined, async (block) => {
    const read = reader(client, runtime, block);
    const group = async (key: GroupKey, nextId: string, claimedBy: string, isListed: string) => {
      const [next, claimed, listed] = await Promise.all([
        read<bigint>(nextId), read<boolean>(claimedBy, account), read<boolean>(isListed, account, proofFor(runtime, key, account)),
      ]);
      return standing({ next: Number(next), last: GROUPS[key].last, claimed, listed });
    };
    const [balance, individual, organisation] = await Promise.all([
      client.getBalance({ address: account, blockNumber: block }),
      group('individual', 'nextIndividualId', 'claimedIndividual', 'isIndividual'),
      group('organisation', 'nextOrganisationId', 'claimedOrganisation', 'isOrganisation'),
    ]);
    return { block, balance, standing: { individual, organisation } };
  });

export interface PlaceState {
  id: number;
  block: bigint;
  /** Null while the collection itself holds the place for a claim. */
  holder: Address | null;
  claimant: Address | null;
  account: Address;
  accountActive: boolean;
  receipt: Receipt;
}

/** Holder, metadata and receiptOf come from one block, so a transfer in between cannot look like a mismatch. */
export const readPlace = (client: PublicClient, runtime: Runtime, id: number, blockNumber?: bigint) =>
  atBlock<PlaceState>(client, blockNumber, async (block) => {
    const read = reader(client, runtime, block);
    const token = BigInt(id);
    const [owner, claimedBy, uri, onchain, account, accountActive] = await Promise.all([
      read<Address>('ownerOf', token), read<Address>('claimantOf', token), read<string>('tokenURI', token),
      read<Hex>('receiptOf', token), read<Address>('accountOf', token), read<boolean>('isAccountActive', token),
    ]);
    const holder = isAddressEqual(owner, runtime.address) ? null : getAddress(owner);
    const claimant = BigInt(claimedBy) === 0n ? null : getAddress(claimedBy);
    return {
      id, block, holder, claimant, account, accountActive,
      receipt: verifyReceipt(uri, onchain, { id, chainId: runtime.network.chainId, collection: runtime.address, holder, claimant }),
    };
  });
