// Reads the mined deployment receipt from every configured RPC, requires them to agree, and stores it.
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const { contracts: [{ txHash, address, blockNumber }] } = JSON.parse(readFileSync(at('../release/deployment.json')));
const { network } = JSON.parse(readFileSync(at('../release/network.json')));
const sort = (v) => Array.isArray(v) ? v.map(sort)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;

const receipts = await Promise.all(network.rpcUrls.map(async (url) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [txHash] }),
  });
  const { result } = await response.json();
  if (result?.status !== '0x1') throw new Error(`${url}: no successful receipt`);
  if (Number(result.blockNumber) !== blockNumber) throw new Error(`${url}: unexpected block`);
  if (!result.logs.some((log) => log.address.toLowerCase() === address)) throw new Error(`${url}: no logs from Place`);
  // Fields outside the standard receipt differ between nodes.
  const standard = ['blockHash', 'blockNumber', 'contractAddress', 'cumulativeGasUsed', 'effectiveGasPrice', 'from',
    'gasUsed', 'logs', 'logsBloom', 'status', 'to', 'transactionHash', 'transactionIndex', 'type'];
  const receipt = Object.fromEntries(standard.map((k) => [k, result[k] ?? null]));
  receipt.logs = receipt.logs.map(({ blockTimestamp, ...log }) => log);
  return JSON.stringify(sort(receipt), null, 2);
}));
if (new Set(receipts).size !== 1) throw new Error('RPCs disagree about the deployment receipt');
writeFileSync(at('../release/deployment-receipt.json'), `${receipts[0]}\n`);
console.log(`deployment receipt agreed by ${receipts.length} RPCs`);
