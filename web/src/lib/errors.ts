import { BaseError, ContractFunctionRevertedError, HttpRequestError, InsufficientFundsError, TimeoutError, UserRejectedRequestError } from 'viem';

/** Errors the page raises itself carry text that is already fit to show. */
export class PageError extends Error {}

const REVERTS: Record<string, string> = {
  AlreadyClaimed: 'This wallet has already claimed from this group. Each wallet can claim once per group.',
  SoldOut: 'Every place in this group has been claimed.',
  InvalidProof: 'This wallet is not on this group’s list, so the contract refuses the claim.',
  ReentrantClaim: 'Another claim is running in the same transaction. Try again.',
  UnsafeReceiver: 'The receiving contract does not accept ERC-721 tokens. Use a different address.',
  Unauthorized: 'This wallet no longer holds the place. Refresh and check the holder.',
  InvalidAddress: 'A place cannot be sent to that address. Use a wallet address.',
  InvalidId: 'That place does not exist. Use an ID from 1 to 3000.',
  AccountAlreadyActive: 'This place’s account is already active.',
  InvalidAccountRecipient: 'A place cannot be sent to its own account, or to an account it controls.',
  AccountControlUnavailable: 'That account belongs to a token nobody holds, so it cannot receive a place.',
  AccountChainTooDeep: 'That address sits too deep in a chain of token accounts. Use a different address.',
  WrongAccountChain: 'The contract only creates accounts on the chain it was deployed to.',
};

function find<T>(error: unknown, test: (e: unknown) => boolean): T | null {
  for (let e = error, n = 0; e && n < 12; e = (e as { cause?: unknown }).cause, n++) if (test(e)) return e as T;
  return null;
}

export const isRejection = (error: unknown) => find(error, (e) =>
  e instanceof UserRejectedRequestError || (e as { code?: unknown }).code === 4001) !== null;

export function describeError(error: unknown, chainName: string): string {
  const own = find<PageError>(error, (e) => e instanceof PageError);
  if (own) return own.message;
  if (isRejection(error)) return 'You declined the request in your wallet, so nothing was sent.';
  const revert = find<ContractFunctionRevertedError>(error, (e) => e instanceof ContractFunctionRevertedError);
  if (revert) {
    const name = revert.data?.errorName;
    return (name && REVERTS[name]) ?? `The contract refused this call${name ? ` (${name})` : ''}. Nothing was sent.`;
  }
  if (find(error, (e) => e instanceof InsufficientFundsError || /insufficient funds/i.test((e as Error).message ?? ''))) {
    return `This wallet does not have enough ${chainName} ETH for network gas. Top it up and try again.`;
  }
  if (find(error, (e) => e instanceof HttpRequestError || e instanceof TimeoutError)) {
    return `Unable to reach ${chainName}. Check your connection and try again.`;
  }
  const message = error instanceof BaseError ? error.shortMessage : error instanceof Error ? error.message : '';
  return message ? message.slice(0, 200) : 'The request failed. Try again.';
}
