// The handoff's ABI hash: Keccak-256 of the ABI as JSON with every object's keys sorted and no whitespace.
import { keccak256, stringToHex } from 'viem';

const sort = (v) => Array.isArray(v) ? v.map(sort)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;

export const canonicalKeccak = (value) => keccak256(stringToHex(JSON.stringify(sort(value)))).slice(2);
