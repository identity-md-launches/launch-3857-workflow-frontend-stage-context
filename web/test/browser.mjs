// Drives the built export in Chromium against a local anvil fork of Sepolia, so every claim runs the
// deployed bytecode and nothing is broadcast. Needs anvil on PATH and Playwright's Chromium.
//   node test/browser.mjs [--shots DIR] [--only REGEX]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { encodeFunctionData, parseAbi } from 'viem';

const option = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;
const shots = option('--shots');
const only = option('--only');
if (shots) mkdirSync(shots, { recursive: true });

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const site = JSON.parse(readFileSync(join(dist, 'imd-deployment.json')));
const place = site.contracts[0].address;
const MEMBER = '0x4e0fA57Bde726079356537E2F34d671E9F41ADbc';
const FOUNDER = '0x293a101C65A367263141E0F354f1c6fCD190CEf3';
const STRANGER = '0x1111111111111111111111111111111111111111';
const anvilPort = 8600 + Math.floor(Math.random() * 300);
const anvilUrl = `http://127.0.0.1:${anvilPort}`;

// The site is served under a subpath, as a gateway would.
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^\/ipfs\/site\/?/, '');
  try {
    const body = readFileSync(join(dist, path || 'index.html'));
    response.writeHead(200, { 'content-type': types[extname(path || 'index.html')] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}/ipfs/site/`;

const anvil = spawn('anvil', ['--fork-url', site.network.rpcUrls[0], '--chain-id', String(site.chainId), '--port', String(anvilPort), '--silent'], { stdio: 'ignore' });
let nextId = 1;
async function chain(method, params = []) {
  const response = await fetch(anvilUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }) });
  const { result, error } = await response.json();
  if (error) throw Object.assign(new Error(error.message), error);
  return result;
}
for (let i = 0; ; i++) {
  try { await chain('eth_chainId'); break; } catch (error) { if (i > 80) throw error; await new Promise((r) => setTimeout(r, 250)); }
}
for (const account of [MEMBER, FOUNDER, STRANGER]) {
  await chain('anvil_impersonateAccount', [account]);
  await chain('anvil_setBalance', [account, '0xde0b6b3a7640000']);
}

const browser = await chromium.launch();
const word = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`;

/** A page with an EIP-6963 wallet whose behaviour the test controls. `wallet: null` means none is installed. */
async function open({ account = null, chainId = site.chainId, knowsChain = true, width = 1280, height = 900, hash = '', rpc = 'anvil', userAgent, routes = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, userAgent, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  const wallet = { account, chainId, knowsChain, authorized: false, reject: false, hijack: null, calls: [], gas: [] };
  const net = { rpc, hold: null, released: null };
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route((url) => url.origin !== new URL(base).origin, async (route) => {
    const url = route.request().url().replace(/\/$/, '');
    const index = site.network.rpcUrls.indexOf(url);
    if (index < 0 || net.rpc === 'down' || (net.rpc === 'first-down' && index === 0)) return route.abort();
    const body = route.request().postData() ?? '';
    if (net.hold && body.includes('"eth_call"') && body.includes(net.hold)) await net.released;
    const response = await fetch(anvilUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: route.request().postData() });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await response.text() });
  });
  for (const [glob, body] of Object.entries(routes)) await page.route(glob, (route) => route.fulfill({ contentType: 'application/json', body }));
  await page.exposeFunction('__wallet', async (method, params) => {
    wallet.calls.push({ method, params });
    const fail = (code, message) => ({ error: { code, message } });
    try {
      switch (method) {
        case 'eth_requestAccounts': wallet.authorized = true; return { result: [wallet.account.toLowerCase()] };
        case 'eth_accounts': return { result: wallet.authorized ? [wallet.account.toLowerCase()] : [] };
        case 'eth_chainId': return { result: `0x${wallet.chainId.toString(16)}` };
        case 'wallet_switchEthereumChain':
          if (wallet.reject) return fail(4001, 'User rejected the request.');
          if (!wallet.knowsChain) return fail(4902, 'Unrecognized chain ID.');
          wallet.chainId = Number(params[0].chainId);
          return { result: null, chain: params[0].chainId };
        case 'wallet_addEthereumChain': wallet.knowsChain = true; return { result: null };
        case 'eth_sendTransaction': {
          if (wallet.reject) return fail(4001, 'User rejected the request.');
          if (wallet.hijack) return { result: wallet.hijack };
          // Rainbow's rule: its own estimate times 1.1, whatever the page asked for.
          const { gas, ...tx } = params[0];
          const limit = BigInt(await chain('eth_estimateGas', [tx])) * 11n / 10n;
          wallet.gas.push(limit);
          return { result: await chain('eth_sendTransaction', [{ ...tx, gas: `0x${limit.toString(16)}` }]) };
        }
        case 'wallet_requestPermissions': case 'wallet_revokePermissions': return fail(4200, 'Unsupported');
        default: return { result: await chain(method, params ?? []) };
      }
    } catch (error) { return fail(error.code ?? -32603, error.message); }
  });
  if (account) {
    await page.addInitScript(() => {
      const listeners = {};
      const provider = {
        on: (name, fn) => { (listeners[name] ??= []).push(fn); return provider; },
        removeListener: (name, fn) => { listeners[name] = (listeners[name] ?? []).filter((x) => x !== fn); return provider; },
        async request({ method, params }) {
          const { result, error, chain } = await window.__wallet(method, params);
          if (error) throw Object.assign(new Error(error.message), { code: error.code });
          if (chain) for (const fn of listeners.chainChanged ?? []) fn(chain);
          return result;
        },
      };
      const icon = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"%3E%3Crect width="28" height="28" fill="%23555"/%3E%3C/svg%3E';
      const detail = Object.freeze({ info: { uuid: '0b7f2f9e-0000-4000-8000-000000000001', name: 'Test Wallet', icon, rdns: 'org.example.test' }, provider });
      const announce = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
      addEventListener('eip6963:requestProvider', announce);
      announce();
    });
  }
  await page.goto(base + hash);
  const button = (name) => page.getByRole('button', { name, exact: true });
  return {
    page, wallet, errors, button, net,
    hold(word) { let release; net.released = new Promise((r) => { release = r; }); net.hold = word; return () => { net.hold = null; release(); }; },
    pending: () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pst.pending.')).length),
    sees: (text, timeout = 15_000) => page.getByText(text).filter({ visible: true }).first().waitFor({ timeout }),
    connect: async () => { await button('Connect wallet').click(); await button('Test Wallet').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {}); },
    shot: (name, fullPage = false) => shots && page.screenshot({ path: join(shots, `${name}.png`), fullPage }),
    async flat(label) {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wide <= 0, `${label}: ${wide}px of sideways scroll`);
    },
    close: () => context.close(),
  };
}

const mineOff = () => chain('evm_setAutomine', [false]);
const mineOn = async () => { await chain('evm_mine'); await chain('evm_setAutomine', [true]); };

const tests = {
  async 'public lookup, receipt and download without a wallet'() {
    const t = await open();
    await t.sees('Receipt verified');
    await t.sees('$PLACE 1');
    await t.sees('Only 0x4e0fA57Bde726079356537E2F34d671E9F41ADbc can claim, once per group. Anyone can verify a place.');
    await t.page.getByRole('link', { name: `Holder ${FOUNDER} on Etherscan`, exact: true }).waitFor();
    await t.sees(FOUNDER);
    await t.page.getByRole('link', { name: new RegExp(`^Contract ${site.contracts[0].address} on Etherscan$`, 'i') }).waitFor();
    const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.getByRole('link', { name: 'Download original JSON' }).click()]);
    const digest = createHash('sha256').update(readFileSync(await download.path())).digest('hex');
    assert.equal(download.suggestedFilename(), 'place-1.json');
    const data = encodeFunctionData({ abi: parseAbi(['function receiptOf(uint256) view returns (bytes32)']), args: [1n] });
    assert.equal(`0x${digest}`, await chain('eth_call', [{ to: place, data }, 'latest']));
    assert.equal(digest, await t.page.locator('.digests dd').nth(1).textContent());
    await t.page.getByLabel(/Place ID/).fill('2');
    await t.button('Look up').click();
    await t.sees('Place #2');
    await t.sees('Receipt verified');
    await t.page.getByLabel(/Place ID/).fill('1');
    await t.button('Look up').click();
    await t.sees('Place #1');
    await t.button('Copy SHA-256').click();
    await t.button('Copied SHA-256').waitFor();
    const copied = await t.page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, await t.page.locator('.digests dd').first().textContent());
    await t.page.getByLabel(/Place ID/).fill('2');
    await t.button('Look up').click();
    await t.page.getByRole('heading', { name: 'Place #2' }).waitFor();
    assert.equal(await t.page.locator('.proof button').textContent(), 'Copy SHA-256', 'a cached place shows Copy, not the last result');
    assert.notEqual(await t.page.locator('.digests dd').first().textContent(), copied);
    await t.page.getByLabel(/Place ID/).fill('1531');
    await t.button('Look up').click();
    await t.sees('Place #1531');
    await t.sees('Unclaimed, held by the contract');
    assert.match(t.page.url(), /#\/place\/1531$/);
    await t.button('Next place').click();
    await t.sees('Place #1532');
    await t.page.getByLabel(/Place ID/).fill('3001');
    await t.page.keyboard.press('Enter');
    await t.sees('Enter a whole number from 1 to 3000.');
    assert.equal(await t.page.evaluate(() => document.activeElement.name), 'place');
    const box = await t.page.locator('canvas').boundingBox();
    await t.page.locator('canvas').click({ position: { x: 5 + (box.width - 10) / 60 * 0.5, y: 5 + (box.height - 10) / 50 * 1.5 } });
    await t.sees('Place #61');
    assert.equal(await t.page.locator('.checks .ok').count(), 5);
    assert.deepEqual(t.errors, []);
    await t.close();
  },

  async 'connect sheet works from the keyboard'() {
    const t = await open({ account: MEMBER });
    await t.sees('1,470');
    await t.button('Claim as individual').click();
    await t.page.locator('dialog[open]').waitFor();
    await t.button('Test Wallet').waitFor();
    assert.equal(await t.page.getByText(/injected/i).count(), 0);
    await t.shot('connect-sheet');
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await t.page.evaluate(() => document.activeElement.textContent), 'Claim as individual');
    assert.equal(t.wallet.calls.filter((c) => c.method === 'eth_sendTransaction').length, 0);
    await t.close();
  },

  async 'wrong chain offers switch, then add with the exact parameters'() {
    const t = await open({ account: MEMBER, chainId: 1, knowsChain: false });
    await t.connect();
    await t.button('Switch to Sepolia').waitFor();
    assert.ok(await t.button('Claim as individual').isDisabled());
    assert.ok(await t.button('Claim as organisation').isDisabled());
    await t.shot('wrong-chain');
    t.wallet.reject = true;
    await t.button('Switch to Sepolia').click();
    await t.sees('You declined the switch. Claims need Sepolia.');
    assert.ok(!t.wallet.calls.some((c) => c.method === 'wallet_addEthereumChain'));
    t.wallet.reject = false;
    await t.button('Switch to Sepolia').click();
    await t.page.getByText('You can claim one place.').first().waitFor();
    const calls = t.wallet.calls.filter((c) => c.method.startsWith('wallet_') && /Chain$/.test(c.method));
    assert.deepEqual(calls.slice(-3).map((c) => c.method), ['wallet_switchEthereumChain', 'wallet_addEthereumChain', 'wallet_switchEthereumChain']);
    assert.deepEqual(calls.at(-2).params, [site.walletAddChain]);
    await t.close();
  },

  async 'claim as individual: rejection, pending, reload, and the ID from the mined event'() {
    const t = await open({ account: MEMBER });
    await t.connect();
    await t.page.getByText('You can claim one place.').first().waitFor();
    await t.shot('eligible');
    t.wallet.reject = true;
    await t.button('Claim as individual').click();
    await t.sees('You declined the request in your wallet, so nothing was sent.');
    t.wallet.reject = false;
    await mineOff();
    await t.button('Claim as individual').click();
    await t.sees('Transaction sent.');
    assert.ok(await t.button('Claiming…').isDisabled());
    assert.ok(await t.button('Claim as organisation').isDisabled());
    await t.shot('pending');
    const { params: [tx] } = t.wallet.calls.find((c) => c.method === 'eth_sendTransaction');
    assert.equal(BigInt(tx.value ?? 0), 0n);
    assert.equal(tx.gas, undefined);
    assert.equal(tx.to.toLowerCase(), place);
    // Reloading must pick the same transaction up again.
    await t.page.reload();
    await t.sees('Transaction sent.');
    // Move the pool on after the simulation saw #61: only the mined event can say which place was awarded.
    assert.equal(BigInt(await chain('eth_getStorageAt', [place, '0x2', 'latest'])), 61n);
    await chain('anvil_setStorageAt', [place, '0x2', word(70)]);
    await mineOn();
    await t.sees('You claimed place #70');
    await t.sees(/The place’s SHA-256 receipt is verified at block/);
    await t.page.getByRole('heading', { name: 'Place #70' }).waitFor();
    await t.sees('You', 5000);
    await t.sees('This wallet has already claimed here.');
    assert.ok(await t.button('Claim as individual').isDisabled());
    await t.shot('claimed', true);
    assert.deepEqual(t.errors, []);
    await t.close();
  },

  async 'claim as organisation with a wallet-chosen gas limit also creates the account'() {
    const t = await open({ account: MEMBER, width: 390, height: 844 });
    await t.connect();
    await t.page.getByText('You can claim one place.').first().waitFor();
    await t.button('Claim as organisation').click();
    await t.sees('You claimed place #1531');
    await t.page.getByText('Active', { exact: true }).waitFor();
    assert.equal(t.wallet.gas.length, 1);
    await t.flat('claimed at 390');
    await t.shot('claimed-390', true);
    await t.close();
  },

  async 'a claim that reverts when mined, and a success without the event, are not reported as claims'() {
    const t = await open({ account: MEMBER });
    await t.connect();
    await t.page.getByText('You can claim one place.').first().waitFor();
    await mineOff();
    await t.button('Claim as individual').click();
    await t.sees('Transaction sent.');
    await chain('anvil_setStorageAt', [place, '0x2', word(1531)]);
    await mineOn();
    await t.sees(/was mined but reverted, so nothing changed/);
    await chain('anvil_setStorageAt', [place, '0x2', word(61)]);
    await t.button('Dismiss').click();
    await t.page.waitForFunction(() => [...document.querySelectorAll('.group.individual button')].some((b) => !b.disabled), null, { timeout: 40_000 });
    t.wallet.hijack = await chain('eth_sendTransaction', [{ from: STRANGER, to: STRANGER, value: '0x0' }]);
    await t.button('Claim as individual').click();
    await t.sees(/holds no Claimed event for this wallet/);
    await t.close();
  },

  async 'a wallet outside the lists can look but not claim'() {
    const t = await open({ account: STRANGER, width: 390, height: 844 });
    await t.connect();
    await t.page.getByText('This wallet is not on the list.').first().waitFor();
    assert.ok(await t.button('Claim as individual').isDisabled());
    assert.ok(await t.button('Claim as organisation').isDisabled());
    await t.sees('Only 0x4e0fA57Bde726079356537E2F34d671E9F41ADbc can claim, once per group. Anyone can verify a place.');
    await t.flat('not listed at 390');
    await t.shot('not-listed-390');
    await t.page.getByRole('button', { name: /^Wallet 0x/ }).click();
    await t.sees(STRANGER);
    await t.flat('wallet sheet');
    await t.button('Disconnect').click();
    await t.button('Connect wallet').waitFor();
    await t.close();
  },

  async 'the holder can activate an account and send a place'() {
    const t = await open({ account: FOUNDER, hash: '#/place/5' });
    await t.connect();
    await t.sees('Manage your place');
    await t.button('Activate account').click();
    await t.sees('The account for place #5 is active');
    assert.equal(await t.page.locator('.claim .status').count(), 0, 'holder actions report beside the ticket');
    await t.page.getByText('Active', { exact: true }).waitFor();
    await t.page.getByLabel('Send to address').fill('0x1234');
    await t.button('Send place #5').click();
    await t.sees('Enter a full address: 0x followed by 40 characters.');
    await t.page.getByLabel('Send to address').fill(place);
    await t.button('Send place #5').click();
    await t.sees(/cannot be sent to that address/);
    await t.shot('manage', true);
    await t.page.getByLabel('Send to address').fill(STRANGER);
    await t.button('Send place #5').click();
    await t.sees('Place #5 was sent');
    await t.sees('Receipt verified');
    await t.page.getByText('Manage your place').waitFor({ state: 'detached' });
    await t.close();
  },

  async 'changed contract code turns claims off'() {
    const code = await chain('eth_getCode', [place, 'latest']);
    await chain('anvil_setCode', [place, `${code}00`]);
    const t = await open({ account: MEMBER });
    await t.connect();
    await t.sees(/does not match this release, so claims are off/);
    assert.ok(await t.button('Claim as individual').isDisabled());
    await t.close();
  },

  async 'RPC failure falls back, then explains itself and recovers'() {
    const fallback = await open({ rpc: 'first-down' });
    await fallback.sees('Receipt verified', 25_000);
    await fallback.close();
    const t = await open({ rpc: 'down' });
    await t.sees('Unable to reach Sepolia. Check your connection and try again.', 15_000);
    await t.button('Try again').waitFor();
    await t.sees('Pick a square to look it up. Claim status unavailable. The place ID field looks up any place.');
    const label = await t.page.locator('canvas').getAttribute('aria-label');
    assert.match(label, /Claim status unavailable/);
    assert.doesNotMatch(label, /Claimed so far/);
    await t.shot('rpc-down');
    await t.close();
  },

  async 'a mined claim shows its ID at once and survives a reload while its receipt is verified'() {
    const t = await open({ account: MEMBER, width: 390, height: 844, hash: '#/place/1' });
    await t.connect();
    await t.page.getByText('You can claim one place.').first().waitFor();
    await mineOff();
    await t.button('Claim as individual').click();
    await t.sees('Transaction sent.');
    // Every read about place 61 waits until released, so verification cannot finish.
    const release = t.hold(word(61).slice(2));
    await mineOn();
    await t.sees('You claimed place #61. Verifying its SHA-256 receipt…', 10_000);
    await t.page.getByRole('heading', { name: 'Place #61' }).waitFor();
    assert.equal(await t.pending(), 1, 'the pending record is kept until verification ends');
    await t.shot('verifying-390');
    await t.page.reload();
    await t.page.getByRole('heading', { name: /^Place #/ }).waitFor();
    assert.equal(await t.pending(), 1, 'a reload during verification keeps the record');
    release();
    await t.sees('You claimed place #61.');
    await t.sees(/The place’s SHA-256 receipt is verified at block/);
    assert.equal(await t.pending(), 0);
    await t.close();
  },

  async 'a failed refresh marks the last read as stale and holds claims until a fresh read'() {
    const t = await open({ account: MEMBER });
    await t.connect();
    await t.page.getByText('You can claim one place.').first().waitFor();
    assert.equal(await t.page.locator('.checks .ok').count(), 5);
    const block = (await t.page.getByText(/^Read at block \d+\.$/).textContent()).match(/\d+/)[0];
    t.net.rpc = 'down';
    const stale = `Last read at block ${block}. Refresh failed; retrying.`;
    await t.page.locator('.claim .alert', { hasText: stale }).waitFor({ timeout: 45_000 });
    await t.page.locator('.deployment .alert', { hasText: stale }).waitFor();
    await t.page.locator('.map .alert', { hasText: stale }).waitFor();
    assert.ok(await t.button('Claim as individual').isDisabled());
    assert.ok(await t.button('Claim as organisation').isDisabled());
    await t.sees('1,470');
    await t.shot('stale');
    t.net.rpc = 'anvil';
    await t.page.waitForFunction(() => !document.querySelector('.claim .alert'), null, { timeout: 45_000 });
    await t.page.waitForFunction(() => [...document.querySelectorAll('.group button')].every((b) => !b.disabled), null, { timeout: 45_000 });
    await t.close();
  },

  async 'a map pick on a phone brings the place into view and focus'() {
    const t = await open({ width: 390, height: 844, hash: '#/place/3000' });
    await t.sees('Receipt verified');
    await t.page.locator('canvas').scrollIntoViewIfNeeded();
    const box = await t.page.locator('canvas').boundingBox();
    await t.page.locator('canvas').click({ position: { x: 5 + (box.width - 10) / 60 * 0.5, y: 5 + (box.height - 10) / 50 * 1.5 } });
    await t.page.getByRole('heading', { name: 'Place #61' }).waitFor();
    await t.page.waitForFunction(() => document.activeElement?.id === 'place-title');
    const top = await t.page.evaluate(() => document.getElementById('place-title').getBoundingClientRect().top);
    assert.ok(top >= 0 && top < 844, `heading at ${top}px`);
    await t.close();
    // On a wide screen with the ticket in view, a pick does not scroll.
    const wide = await open({ width: 1440, height: 900, hash: '#/place/3000' });
    await wide.sees('Receipt verified');
    const before = await wide.page.evaluate(() => scrollY);
    const map = await wide.page.locator('canvas').boundingBox();
    await wide.page.mouse.click(map.x + 5 + (map.width - 10) / 60 * 0.5, map.y + 5 + (map.height - 10) / 50 * 1.5);
    await wide.page.getByRole('heading', { name: 'Place #61' }).waitFor();
    assert.equal(await wide.page.evaluate(() => scrollY), before);
    await wide.close();
  },

  async 'a phone lists a wallet announced by EIP-6963 without window.ethereum'() {
    const userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
    const t = await open({ account: MEMBER, width: 390, height: 844, userAgent });
    await t.button('Connect wallet').click();
    await t.page.getByRole('link', { name: 'Open in MetaMask' }).waitFor();
    await t.button('Test Wallet').waitFor();
    assert.equal(await t.button('Browser wallet').count(), 0);
    await t.shot('sheet-6963-390');
    await t.button('Test Wallet').click();
    await t.page.getByText('You can claim one place.').first().waitFor();
    await t.close();
  },

  async 'a tampered ABI stops the page'() {
    const t = await open({ routes: { '**/abi/Place.json': '[]' } });
    await t.sees('Unable to load the contract details');
    await t.sees(/does not match its recorded hash/);
    await t.close();
  },

  async 'phones get wallet links, and nothing overflows at 320, 390, 700 or 1440'() {
    const userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
    for (const width of [320, 390, 700, 1440]) {
      const t = await open({ width, height: 844, userAgent: width < 700 ? userAgent : undefined, hash: '#/place/3000' });
      await t.sees('Receipt verified');
      await t.page.getByText('Show metadata').click();
      await t.flat(`page at ${width}`);
      await t.shot(`page-${width}`, true);
      await t.page.evaluate(() => scrollTo(0, 0));
      await t.shot(`first-screen-${width}`);
      if (width < 700) {
        const claim = await t.button('Claim as organisation').boundingBox();
        assert.ok(claim.y + claim.height <= 844, 'both claim buttons are on the first screen');
        await t.button('Connect wallet').click();
        for (const name of ['MetaMask', 'Coinbase Wallet', 'Phantom']) await t.page.getByRole('link', { name: `Open in ${name}` }).waitFor();
        await t.button('Coinbase Smart Wallet').waitFor();
        assert.match(await t.page.getByRole('link', { name: 'Open in MetaMask' }).getAttribute('href'), /^https:\/\/link\.metamask\.io\/dapp\/127\.0\.0\.1:\d+\/ipfs\/site\//);
        await t.flat(`sheet at ${width}`);
        await t.shot(`sheet-${width}`);
      }
      assert.deepEqual(t.errors, []);
      await t.close();
    }
  },
};

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  if (only && !new RegExp(only).test(name)) continue;
  const snapshot = await chain('evm_snapshot');
  const started = Date.now();
  try {
    await test();
    console.log(`ok    ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(error.stack).split('\n').slice(0, 6).join('\n      ')}`);
    for (const context of browser.contexts()) {
      if (shots) await context.pages()[0]?.screenshot({ path: join(shots, `fail-${failed}.png`), fullPage: true }).catch(() => {});
      await context.close();
    }
  }
  await chain('evm_setAutomine', [true]);
  await chain('evm_revert', [snapshot]);
}
await browser.close();
server.close();
anvil.kill();
console.log(failed ? `${failed} failed` : 'all browser checks passed');
process.exit(failed ? 1 : 0);
