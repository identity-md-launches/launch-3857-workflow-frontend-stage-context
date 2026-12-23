import { readFileSync } from 'node:fs';
import { type Abi, type Address, type Hex, encodeAbiParameters, encodeEventTopics, hexToBytes, sha256 } from 'viem';
import { describe, expect, it } from 'vitest';
import { type Runtime, PLACE_CODE_HASH, assemble, groupOf, proofFor } from '../src/config';
import { PageError, describeError, isRejection } from '../src/lib/errors';
import { type Sent, contractCall, outcome } from '../src/lib/outcome';
import { decodeTokenUri, foldProof, parsePlaceId, standing, verifyReceipt } from '../src/lib/place';

const root = new URL('../../', import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const handoff = json('web/release/deployment.json');
const { network, walletAddChain } = json('web/release/network.json');
const abi = json('docs/abi/Place.json') as Abi;
const proofs = json('tools/tree/sepolia-groups.json');
const receipt = json('web/release/deployment-receipt.json');
const manifest = { version: 1, chainId: handoff.chainId, sourceCommit: handoff.sourceCommit, contracts: handoff.contracts.map((c: object) => ({ ...c, abiPath: 'abi/Place.json' })), network, walletAddChain };
const runtime: Runtime = assemble(manifest, abi, proofs, receipt);
const member = '0x4e0fA57Bde726079356537E2F34d671E9F41ADbc' as Address;
const other = '0x1111111111111111111111111111111111111111' as Address;
const hash = `0x${'ab'.repeat(32)}` as Hex;

const log = (eventName: string, indexed: Record<string, unknown>, address: Address = runtime.address, data: Hex = '0x') => ({
  address, data, topics: encodeEventTopics({ abi, eventName, args: indexed } as never) as Hex[],
});
const claim = (group: 'individual' | 'organisation'): Sent => ({ request: { kind: 'claim', group }, account: member, hash });

describe('deployment configuration', () => {
  it('assembles from the handoff and takes the founder from the mined receipt', () => {
    expect(runtime.address.toLowerCase()).toBe(handoff.contracts[0].address);
    expect(runtime.founder).toBe('0x293a101C65A367263141E0F354f1c6fCD190CEf3');
    expect(PLACE_CODE_HASH).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it('refuses a changed ABI, a mixed chain, a bad proof and a foreign receipt', () => {
    expect(() => assemble(manifest, abi.slice(1), proofs, receipt)).toThrow(/ABI/);
    expect(() => assemble({ ...manifest, chainId: 1 }, abi, proofs, receipt)).toThrow(/two chains/);
    expect(() => assemble(manifest, abi, { ...proofs, individuals: { ...proofs.individuals, root: hash } }, receipt)).toThrow(/proof/);
    expect(() => assemble(manifest, abi, proofs, { ...receipt, logs: receipt.logs.slice(1) })).toThrow(/allocation/);
    expect(() => assemble(manifest, abi, proofs, { ...receipt, status: '0x0' })).toThrow(/successful/);
  });
});

describe('merkle proofs', () => {
  it('matches the repository vectors under sorted-pair hashing', () => {
    const five = json('tools/tree/five-member.json');
    for (const [account, proof] of Object.entries(five.proofs)) expect(foldProof(account as Address, proof as Hex[])).toBe(five.root);
    expect(foldProof(other, [])).not.toBe(runtime.trees.individual.root);
  });
  it('gives an unlisted wallet an empty proof for the contract to refuse', () => {
    expect(proofFor(runtime, 'individual', other)).toEqual([]);
  });
});

describe('place IDs and groups', () => {
  it('accepts 1 to 3000 only', () => {
    expect([' 1 ', '#61', '3000', '007'].map((t) => parsePlaceId(t, 3000))).toEqual([1, 61, 3000, 7]);
    expect(['', '0', '3001', '-1', '1.5', '1e3', 'abc', '99999999'].map((t) => parsePlaceId(t, 3000))).toEqual(Array(8).fill(null));
  });
  it('labels the boundaries', () => {
    expect([1, 60, 61, 1530, 1531, 3000].map(groupOf)).toEqual(['Founder', 'Founder', 'Individuals', 'Individuals', 'Organisations', 'Organisations']);
  });
  it('names the same reason the contract would revert with', () => {
    const base = { next: 61, last: 1530, claimed: false, listed: true };
    expect(standing(base)).toBe('ready');
    expect(standing({ ...base, claimed: true, next: 1531, listed: false })).toBe('claimed');
    expect(standing({ ...base, next: 1531, listed: false })).toBe('sold-out');
    expect(standing({ ...base, next: 1530 })).toBe('ready');
    expect(standing({ ...base, listed: false })).toBe('not-listed');
  });
});

describe('receipts', () => {
  const text = `{"id":61,"chainId":11155111,"collection":"${runtime.address.toLowerCase()}","name":"place #61","tile_id":null,"holder_address":"${member.toLowerCase()}","words":null,"place_value":1,"bound_key":"${member.toLowerCase()}"}`;
  const uri = `data:application/json;base64,${Buffer.from(text).toString('base64')}`;
  const digest = sha256(new TextEncoder().encode(text));
  const expected = { id: 61, chainId: 11155111, collection: runtime.address, holder: member, claimant: member };

  it('hashes the exact decoded bytes', () => {
    const result = verifyReceipt(uri, digest, expected);
    expect(result).toMatchObject({ matches: true, consistent: true, computed: digest, text });
    expect(Buffer.from(result.bytes).toString()).toBe(text);
  });
  it('reports a digest that differs, including for reformatted JSON', () => {
    expect(verifyReceipt(uri, hash, expected).matches).toBe(false);
    const spaced = `data:application/json;base64,${Buffer.from(`${text} `).toString('base64')}`;
    expect(verifyReceipt(spaced, digest, expected).matches).toBe(false);
  });
  it('reports metadata that disagrees with the contract state', () => {
    expect(verifyReceipt(uri, digest, { ...expected, holder: other }).consistent).toBe(false);
    expect(verifyReceipt(uri, digest, { ...expected, claimant: null }).consistent).toBe(false);
    expect(verifyReceipt(uri, digest, { ...expected, id: 62 }).consistent).toBe(false);
  });
  it('refuses another URI scheme', () => {
    expect(() => decodeTokenUri('https://example.org/61.json')).toThrow(/unexpected format/);
    expect(hexToBytes(digest)).toHaveLength(32);
  });
});

describe('transaction outcomes come from the mined receipt', () => {
  it('reads the awarded ID from Claimed', () => {
    const logs = [log('Claimed', { account: other, tokenId: 63n }), log('Claimed', { account: member, tokenId: 64n })];
    expect(outcome(runtime, claim('individual'), { status: 'success', logs })).toEqual({ id: 64, message: 'You claimed place #64' });
  });
  it('does not accept a claim from another contract, account, group or an empty receipt', () => {
    const refuse = (logs: ReturnType<typeof log>[]) => expect(() => outcome(runtime, claim('individual'), { status: 'success', logs })).toThrow(/no Claimed event/);
    refuse([]);
    refuse([log('Claimed', { account: member, tokenId: 64n }, other)]);
    refuse([log('Claimed', { account: other, tokenId: 64n })]);
    refuse([log('Claimed', { account: member, tokenId: 1531n })]);
  });
  it('reports a reverted transaction even if logs were supplied', () => {
    expect(() => outcome(runtime, claim('individual'), { status: 'reverted', logs: [log('Claimed', { account: member, tokenId: 61n })] })).toThrow(/reverted/);
  });
  it('checks activation and transfer events', () => {
    const activated = log('AccountActivated', { tokenId: 1n, account: other, claimant: other }, runtime.address,
      encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'address' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
        [1n, other, 1n, other, other, hash, hash, 1n]));
    const activate: Sent = { request: { kind: 'activate', id: 1 }, account: member, hash };
    expect(outcome(runtime, activate, { status: 'success', logs: [activated] }).id).toBe(1);
    expect(() => outcome(runtime, { ...activate, request: { kind: 'activate', id: 2 } }, { status: 'success', logs: [activated] })).toThrow(/not created/);
    const transfer: Sent = { request: { kind: 'transfer', id: 5, to: other }, account: member, hash };
    expect(outcome(runtime, transfer, { status: 'success', logs: [log('Transfer', { from: member, to: other, tokenId: 5n })] }).id).toBe(5);
    expect(() => outcome(runtime, transfer, { status: 'success', logs: [log('Transfer', { from: member, to: member, tokenId: 5n })] })).toThrow(/not sent/);
  });
  it('builds each call for the connected account', () => {
    expect(contractCall(runtime, { kind: 'claim', group: 'organisation' }, member)).toEqual({ functionName: 'claimOrganisation', args: [[]] });
    expect(contractCall(runtime, { kind: 'transfer', id: 5, to: other }, member)).toEqual({ functionName: 'safeTransferFrom', args: [member, other, 5n] });
  });
});

describe('errors', () => {
  it('recognises a rejection nested by a wallet', () => {
    const nested = new Error('outer', { cause: { code: 4001, message: 'User rejected' } });
    expect(isRejection(nested)).toBe(true);
    expect(describeError(nested, 'Sepolia')).toMatch(/declined/);
    expect(isRejection(new Error('no'))).toBe(false);
  });
  it('keeps page errors and explains missing gas money', () => {
    expect(describeError(new PageError('Exact text.'), 'Sepolia')).toBe('Exact text.');
    expect(describeError(new Error('insufficient funds for gas * price + value'), 'Sepolia')).toMatch(/enough Sepolia ETH/);
  });
});
