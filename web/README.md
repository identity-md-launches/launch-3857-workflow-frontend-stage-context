# P$T places: claim website

A static Vite, React and TypeScript page for the deployed `Place` contract on Sepolia. It looks up any place, verifies its SHA-256 receipt, and claims from either group. The built site is committed at the repository root in `dist/`. No server, API key or project ID is involved.

Design reference: [docs/DESIGN.md](../docs/DESIGN.md). Test record: [docs/frontend-validation.md](../docs/frontend-validation.md).

## Use

Requires Node 22 or later. Run these from `web/`:

```sh
npm ci
npm run build        # typecheck, build into ../dist, then write ../dist/imd-deployment.json
npm run preview      # serve ../dist locally
npm run verify       # check ../dist against the handoff; add `-- --live` to read the chain too
npm test             # unit tests
npm run test:browser # Chromium against a local anvil fork of Sepolia
```

`npm run dev` serves the source with hot reload. It reads the deployment files from `../dist`, so run `npm run build` once first.

`test:browser` needs `anvil` on the PATH, network access to a public Sepolia RPC for the fork, and Chromium (`npx playwright install chromium`). It broadcasts nothing. Options: `--shots DIR` saves screenshots and `--only REGEX` picks tests.

To publish, serve `dist/` as plain files from any path. After any change under `dist/`, run `npm run build` again, because the manifest hashes every file.

## Configuration

The page loads `imd-deployment.json` at start and takes the chain, RPC URLs, explorer, contract address and ABI path from it. There is no second address map in the source.

| Input | Purpose |
| --- | --- |
| `release/deployment.json` | The deployment handoff, copied unchanged |
| `release/network.json` | The network block and `wallet_addEthereumChain` parameters, copied unchanged |
| `release/deployment-receipt.json` | The mined deployment receipt; `node scripts/fetch-receipt.mjs` rereads it and requires all three RPCs to agree |
| `../docs/abi/Place.json` | The contract ABI; the build refuses it if its canonical Keccak-256 differs from the handoff |
| `../tools/tree/sepolia-groups.json` | Both groups' roots and proofs |
| `src/config.ts` | Loads and checks the above; holds the pool boundaries and the expected runtime code hash |
| `src/wagmi.ts` | Wallet connectors, RPC order and network switching |

## Behaviour worth knowing

- Place ID, holder, metadata and `receiptOf` are read at one block. The digest covers the exact decoded bytes, which are also what the download contains.
- Before each transaction the page rechecks chain, code, roots and founder, simulates the call with zero value, and then asks the wallet. It sets no gas limit.
- Results come from the mined receipt: `Claimed`, `AccountActivated` or `Transfer`. A mined transaction without the expected event is reported as having done nothing.
- A sent transaction is remembered in `localStorage` until its receipt is read, so a reload resumes it.
- On this test release only `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` is on the lists. Other wallets can look up and verify.
- `#/place/61` links straight to a place.

## Layout

- `src/lib/place.ts`: proofs, receipt verification and event decoding, all pure
- `src/lib/reads.ts`: contract reads; `src/lib/outcome.ts`: calls and what a receipt proves
- `src/actions.tsx`: the transaction flow; `src/components/`: the interface
- `scripts/`: manifest, export check, receipt fetch and share image

Fonts in `src/fonts` are under the SIL Open Font License, included beside them. The MetaMask and Phantom marks come from RainbowKit (MIT).
