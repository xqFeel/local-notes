# Third-party licenses

The local-notes project itself is licensed under the MIT License (see `LICENSE`).
Third-party components remain under their respective licenses listed below.

local-notes is a local-first application that bundles third-party software.
This file lists the main runtime dependencies and their licenses. It is not a
substitute for the license texts shipped inside each package.

## BlockSuite / AFFiNE editor

| Package | Version | License |
|---|---|---|
| `@blocksuite/affine` | 0.22.4 | MIT |
| `@blocksuite/std` | 0.22.4 | MIT |
| `@blocksuite/store` | 0.22.4 | MIT |
| `@blocksuite/affine-shared` | 0.22.4 | MIT |
| `@blocksuite/affine-model` | 0.22.4 | MIT |
| `@blocksuite/affine-block-table` | 0.22.4 | MIT |
| `@blocksuite/affine-ext-loader` | 0.22.4 | MIT |
| `@blocksuite/data-view` | 0.22.4 | MIT |
| `@blocksuite/sync` | 0.22.4 | MIT |
| `@toeverything/theme` | 1.1.23 | MPL-2.0 |

BlockSuite 0.22.4 packages are MIT-licensed. `@toeverything/theme` remains
MPL-2.0; keep its license notice when redistributing.

### Build-time Chinese localization

`web/scripts/patch-blocksuite-dist.mjs` transpiles and applies the dictionary
in `web/vite-plugins/blocksuite-zh-dict.ts` to the installed BlockSuite dist
files. The transform is deterministic and reproducible from the pinned npm
packages plus the script and dictionary. Keep both files available when
distributing builds.

## Frontend

| Package | Version | License |
|---|---|---|
| `vue` | 3.5.x | MIT |
| `vue-router` | 4.6.x | MIT |
| `pinia` | 3.0.x | MIT |
| `lit` | 3.3.x | BSD-3-Clause |
| `mermaid` | 11.x | MIT |
| `katex` | 0.16.x | MIT |
| `markdown-it` | 15.x | MIT |
| `force-graph` | 1.52.x | MIT |
| `floating-vue` | 5.x | MIT |
| `vue-cmdk-palette` | 1.x | MIT |

## Backend

| Package | Version | License |
|---|---|---|
| `fastapi` | 0.166.0 | MIT |
| `uvicorn` | 0.56.0 | BSD-3-Clause |
| `watchdog` | 7.1.1 | Apache-2.0 |
| `markdown-it-py` | 4.3.0 | MIT |
| `python-frontmatter` | 1.3.0 | MIT |
| `PyYAML` | 6.0.4 | MIT |
| `pydantic-settings` | 2.16.4 | MIT |
| `python-multipart` | 0.0.34 | Apache-2.0 |

SQLite is in the public domain.

## Development-only

`vite`, `typescript`, `vue-tsc`, `vitest`, `eslint`, `@vitejs/plugin-vue`,
`pytest`, `httpx`, and `ruff` are used only for building/testing and are not
required at runtime. Their licenses are available in their respective packages.

## Brand logo glyphs

The five-bamboo-slip brand mark includes outlined glyphs derived from:

| Source | License |
|---|---|
| 鏡原甲骨文字庫 / Oracular — https://oracular.azurewebsites.net/ | SIL OFL 1.1 |
| Kaiyuan Small Seal Font / ShuowenSeal — https://github.com/frankslin/kaiyuan-small-seal-font | SIL OFL 1.1 |

License texts are stored in `packages/ui/src/assets/licenses/` and are included
in desktop builds under `resources/licenses/`.
