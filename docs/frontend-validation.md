# Frontend validation

Date: 2026-12-23. Contract: `0x55353bd27aa85f6a925217e4deb8588caaa0ccfd` on Sepolia, from commit `c3e8c341`. These are the builder's own results on the final export, not an independent review. No transaction was broadcast to a public network.

## Results

| Check | Result |
| --- | --- |
| `npm run build` (typecheck, Vite, manifest) | Passed, 13 listed assets, 855,222 bytes |
| `npm run verify -- --live` | Passed: handoff fields, network block, ABI hash, every asset hash. Chain ID and code hash agree on all three RPCs |
| Runtime code against a local `forge build` of the source | Equal outside immutables, which hold both roots, the founder and chain ID 11155111 |
| `npm test` | 18 of 18 passed |
| `npm run test:browser` | 12 of 12 passed, run in three groups |
| Design probe `taste.mjs` | 16 of 16 passed at 320, 390 and 1440, reading live Sepolia through the public RPC |

The browser suite serves `dist/` from a gateway-like subpath in headless Chromium 161. Page RPC calls go to a local `anvil` fork of Sepolia, so claims run the deployed bytecode. A mock EIP-6963 wallet signs through account impersonation.

| Flow | What was exercised |
| --- | --- |
| Lookup without a wallet | Places 1, 61, 1531, 1532 and 3000, an out-of-range ID, the map, and a download whose SHA-256 equals `receiptOf` |
| Connect | Wallet listed by name, Escape closes, focus returns to the button, nothing sent |
| Wrong network | Claims disabled, declined switch, then 4902, add with the exact `walletAddChain`, and switch again |
| Claim as individual | Declined request, pending state, no gas limit and zero value in the request, reload while pending |
| ID from the event | The pool was moved from 61 to 70 after the simulation; the page reported 70 from the mined `Claimed` event and verified its receipt |
| Claim as organisation | At 390 wide, with the wallet's own estimate times 1.1: place 1531 awarded and its account active |
| False successes | A claim that reverted when mined, and a successful transaction with no `Claimed` event, were both reported as awarding nothing |
| Not on the lists | Both claims disabled with the reason; disconnect |
| Holder controls | Account activation, two refused recipients, and a completed transfer |
| Failures | Changed contract code turns claims off; first RPC down falls back; all RPCs down shows an error with retry; a tampered ABI stops the page |
| Phones | Wallet links at 320 and 390; both claim buttons on the first 844px; no sideways scroll at 320, 390, 700 or 1440 |

## Gas behaviour

The contract's cycle check makes bounded 50,000-gas static calls, but only when a recipient has code. For an ordinary wallet, the deployed code on the fork completed both claims and created the place account at the estimate times 1.1. No skipped effect was seen. A contract wallet as claimant was not tested here.

## Better Interface review

| Domain | Status | Evidence |
| --- | --- | --- |
| Accessibility | Checked | Native controls and dialog, labels, live regions, Escape and focus return in the browser, target spacing by the probe |
| Layout | Checked | Screenshots at 320, 390, 700, 1280 and 1440 |
| Writing | Checked | Source read: labels, errors and terms |
| Typography | Checked | Screenshots and probe: two families, three weights, five sizes |
| Colors | Checked | Ratios computed from tokens (listed in `DESIGN.md`) and measured by the probe |
| UI | Checked | Screenshots of idle, eligible, pending, done, error and dialog states |

Findings, all fixed and rechecked:

| Severity | Finding | Fix |
| --- | --- | --- |
| High | Activation and transfer progress appeared in the claim panel, off screen for a phone user at the ticket | Status now sits beside the controls that started it: `web/src/App.tsx:66`, `web/src/components/ActionStatus.tsx` |
| Medium | With every RPC down, stacked retries delayed the error: the RPC test took 27 seconds, and now takes 5 | One retry layer: `web/src/wagmi.ts`, `web/src/main.tsx:14` |
| Medium | At 390 the group name wrapped away from its marker; at 320 the connect button broke over two lines | Phone rules in `web/src/styles.css` |
| Low | The selected square was clipped at the map's edges | `INSET` in `web/src/components/PlaceMap.tsx` |
| Low | Tabular figures widened commas; mono text was synthetically bolded; the listed address lacked its checksum | `web/src/styles.css`, `web/src/components/Claim.tsx` |

Not applicable: right-to-left layout, a dark theme, and localization. The product has none.

## Not verified

- **Live claims.** None were sent, as requested. The listed test wallet had no Sepolia ETH when checked, so it needs some before it can claim.
- **Real wallets.** MetaMask, Rabby, Phantom, Coinbase Wallet and Coinbase Smart Wallet were not run, on desktop or phone. Wallet links were checked for their address only.
- **Assistive technology and devices.** No screen reader, physical phone, 200% browser zoom, forced-colors mode, Firefox or Safari.
- **Published site.** URL, CID and gateway behaviour belong to the publishing step.

## Limitations and deviations

- **`DESIGN.md` is at `docs/DESIGN.md`.** The criteria ask for the repository root, but the allowed paths exclude it.
- **Root `README.md` still calls the Sepolia deployment pending.** It is also outside the allowed paths.
- **`og:image` is a relative path** because the final domain is not known. Some services only accept an absolute URL.
- **"Open in Rabby" is missing** on phones. The supplied guide mentions a link format but does not give it, and no official documentation was found.
- **`approve` and `setApprovalForAll` have no control.** They exist for marketplaces. Claims, activation and transfer do.
- **No dollar values.** Claims cost nothing and Sepolia ETH has no market price. Addresses are shown checksummed, without ENS names.
- **Public RPC replies are trusted.** The page compares metadata with `receiptOf` from the same provider. That proves consistency, not that the provider is honest.
