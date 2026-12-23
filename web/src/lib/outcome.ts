import type { Address, Hex } from 'viem';
import { GROUPS, type GroupKey, type Runtime, proofFor } from '../config';
import { PageError } from './errors';
import { type Log, findEvent, sameAddress } from './place';

export type Request =
  | { kind: 'claim'; group: GroupKey }
  | { kind: 'activate'; id: number }
  | { kind: 'transfer'; id: number; to: Address };
export interface Sent { request: Request; account: Address; hash: Hex }

export function contractCall(runtime: Runtime, request: Request, account: Address): { functionName: string; args: unknown[] } {
  switch (request.kind) {
    case 'claim': return { functionName: GROUPS[request.group].claim, args: [proofFor(runtime, request.group, account)] };
    case 'activate': return { functionName: 'activateAccount', args: [BigInt(request.id)] };
    case 'transfer': return { functionName: 'safeTransferFrom', args: [account, request.to, BigInt(request.id)] };
  }
}

/** What the mined receipt proves. A successful transaction without the expected event did nothing for this wallet. */
export function outcome(
  runtime: Runtime, { request, account }: Sent, receipt: { status: string; logs: readonly Log[] },
): { id: number; message: string } {
  if (receipt.status !== 'success') {
    throw new PageError('The transaction was mined but reverted, so nothing changed. Refresh and try again.');
  }
  const event = (name: string, where: (args: Record<string, unknown>) => boolean) =>
    findEvent(runtime.abi, receipt.logs, runtime.address, name, where);
  if (request.kind === 'claim') {
    const group = GROUPS[request.group];
    const claimed = event('Claimed', (a) => sameAddress(a.account, account)
      && Number(a.tokenId) >= group.first && Number(a.tokenId) <= group.last);
    if (!claimed) throw new PageError('The transaction was mined, but it holds no Claimed event for this wallet. No place was awarded.');
    return { id: Number(claimed.tokenId), message: `You claimed place #${claimed.tokenId}` };
  }
  if (request.kind === 'activate') {
    if (!event('AccountActivated', (a) => a.tokenId === BigInt(request.id))) {
      throw new PageError('The transaction was mined, but it holds no AccountActivated event. The account was not created.');
    }
    return { id: request.id, message: `The account for place #${request.id} is active` };
  }
  if (!event('Transfer', (a) => a.tokenId === BigInt(request.id) && sameAddress(a.from, account) && sameAddress(a.to, request.to))) {
    throw new PageError('The transaction was mined, but it holds no Transfer event for this place. It was not sent.');
  }
  return { id: request.id, message: `Place #${request.id} was sent` };
}
