# Design of the P$T website

Describes the implementation in `web/src`. Tokens and all styles live in `web/src/styles.css`. The file sits in `docs/` because the assignment's write scope excludes the repository root.

## Overview

The page serves people who want to claim a place or check one. It reads like a printed ticket next to a counter: claiming on one side, one place with its proof on the other. Pale green page, white panels, dark green text, and lime for "this is the place you are looking at".

Two pieces are drawn from contract data and carry the identity:

- **Receipt bars** (`Bars` in `components/Place.tsx`): 32 bars, one per digest byte. The hash computed on the page is above the line, the contract's below. Matching receipts mirror each other. Text states the verdict too.
- **Place map** (`components/PlaceMap.tsx`): all 3,000 places, 60 to a row, so the founder's allocation is exactly the first row and claims fill each group from its start.

## Colors

Light theme only, in hex. Primitives (`--green-800`) are declared once and used only by role tokens. Components use roles.

| Role | Value | Use |
| --- | --- | --- |
| `--bg-page`, `--bg-surface`, `--bg-muted`, `--bg-pressed` | `#edf2ec`, `#ffffff`, `#dfe8e0`, `#b4c6ba` | Page, panels, notices and disabled controls, pressed controls |
| `--text`, `--text-muted` | `#10332c`, `#47605a` | Body, secondary text and labels |
| `--border`, `--border-control` | `#b4c6ba`, `#6b8278` | Quiet outlines, control outlines |
| `--action`, `--action-hover`, `--action-pressed`, `--action-text` | `#14604f`, `#0e4a3d`, `#10332c`, `#ffffff` | The filled button: whatever the visitor can do next |
| `--highlight` | `#d9f06c` | Selected place, ticket head, completed transaction |
| `--danger`, `--danger-bg` | `#9c2a1b`, `#fbe6e1` | Errors and failed checks |
| `--focus` | `#10332c` | 2px focus ring, 2px offset |
| `--group-founder`, `--group-individual`, `--group-organisation` | `#10332c`, `#14604f`, `#6a45a8` | Group markers; `-soft` variants mark unclaimed places |

Contrast computed from the hex values: text on page 12.1, muted on page 6.0, muted on disabled 5.4, white on action 7.5, text on highlight 10.9, danger on its background 6.3, control outline on page 3.6.

## Typography

- **Schibsted Grotesk**, variable 400 to 900, for everything except data. Weights used: 400, 600, and 800 for the `h1` only.
- **DM Mono** 400 for addresses, digests and JSON, through `.mono`. It has one weight, so never set it bold.

Both are bundled Latin `woff2` files in `web/src/fonts`, with system fallbacks.

| Token | Size | Use |
| --- | --- | --- |
| `--type-small` | 14px | Labels, notes, mono data |
| `--type-body` | 16px | Body, buttons, fields |
| `--type-lead` | 18px | `h3`, brand |
| `--type-title` | 24px | `h2` |
| `--type-display` | 32 to 56px, fluid | `h1` |

Body line height is 1.5, headings 1.05 to 1.3. Paragraphs stop at 62 characters. Only headings have negative tracking.

## Layout

- `header` and `main` share a 1160px frame with 16px side padding and safe-area insets.
- One column by default, ordered: introduction, claim, place, map, deployment. Source order matches reading order.
- From 60rem: two columns (5 to 6) with a 64px gap. Claim and map are on the left, place and deployment on the right.
- Below 30rem: claim buttons move under their group and fill the width.
- Below 22rem: definition lists stack and the network name leaves the header.
- Gaps are 8 or 12px inside a group and 24 or 32px between sections. Long hex wraps with `overflow-wrap: anywhere`.

## Elevation and shape

Flat. Panels separate by tone, never by shadow or outline. The only overlay is the native dialog with `--backdrop`.

Radii: 8px controls, 12px panels, 16px ticket and dialogs. Squares without a radius are reserved for places: map cells, legend swatches and group markers. The dashed line under the ticket head is the only decorative rule.

## Components

| Component | Source | Notes |
| --- | --- | --- |
| Buttons | `styles.css` | Plain, `.primary` (filled) and `.quiet` (32px, for minor actions). 44px minimum otherwise. Hover only on hover-capable devices, 0.96 press scale only without reduced motion |
| Group row | `Claim.tsx`, `.group` | Marker, stock, button, verdict. The button is plain until the wallet can claim, then filled |
| Ticket | `Place.tsx`, `.ticket` | Loading, error with retry, and loaded states |
| Holder controls | `Manage` in `Place.tsx` | Rendered only for the connected holder |
| Transaction status | `ActionStatus.tsx`, `.status` | Checking, wallet, pending, slow, done, failed. Placed beside the controls that started it, in a polite live region |
| Notice and alert | `.notice`, `.alert` | Neutral facts; errors with a stated fix, next to their field |
| `Sheet` | `ui.tsx` | Native modal dialog. Bottom sheet below 40rem, centered above |
| `AddressLink`, `Copy`, `External` | `ui.tsx` | Short checksummed address, explorer link and copy button |
| Wallet control | `Wallet.tsx` | Connect, Switch to Sepolia, or the address |

## Do and don't

- Use role tokens. Add a role rather than borrowing one that has the right value today.
- Fill a button only when it is the next step. Keep peers plain.
- Pair every color state with words.
- Keep lime for the selected place and completed work.
- Write in sentence case, start buttons with a verb, and say how to fix an error.
- Never present the simulation's result as an outcome.

To add a section, place a `<section aria-labelledby>` in `main`, set its grid column in the 60rem query, open with an `h2`, and use `dl` rows for facts and `.row` for actions.
