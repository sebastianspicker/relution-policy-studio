# Brand

The mark is a P built from three stacked layers, the way a policy is built up from a baseline.
The files are in [`apps/workbench/public/brand`](../../apps/workbench/public/brand).

| File | Use |
| --- | --- |
| `lockup.svg` | Mark and name on light backgrounds |
| `lockup-dark.svg` | Mark and name on dark backgrounds |
| `mark.svg` | Mark alone; also the favicon. It switches to the light teal in dark mode |
| `mark-mono.svg` | One colour: inherits the text colour when inlined, black otherwise |
| `social-preview.png` (here) | 1280 × 640 preview image for the repository page |

## Rules

- **Name.** "Policy Studio" is large, "for Relution" is small. The project is independent of Relution
  GmbH, so the lockup never puts "Relution" first or uses the vendor's lime green or its logo.
- **Clear space.** Keep the height of one layer (a quarter of the mark) free on every side.
- **Smallest size.** The mark at 16 px, the lockup at 28 px height. Below that, use the mark alone.
- **Do not** add a tick, shield or lock, a gradient, a shadow or a slogan. The studio prepares and
  checks policies; it never approves a deployment, and the logo must not suggest that it does.

## Colours

| Role | Light | Dark |
| --- | --- | --- |
| Mark, links, current item | `#00646e` | `#2cc0b4` |
| Filled button | `#00646e` | `#016874` |
| Text | `#18222b` | `#eef2f5` |
| Secondary text | `#46535e` | `#b4c0c9` |
| Page | `#ffffff` | `#13181d` |
| Selected row | `#ecf5f6` | `#152b30` |

The full set is in [`tokens.css`](../../apps/workbench/src/tokens.css). A test keeps every text colour at
a contrast of at least 4.5:1 on every surface.

## Type

Figtree for the interface and the name, IBM Plex Mono for identifiers, paths and values. Both are
self-hosted under the SIL Open Font License; the licence files are next to the fonts.
