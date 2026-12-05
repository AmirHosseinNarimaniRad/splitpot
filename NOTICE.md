# Third-party notices

SplitPot is MIT licensed (see [LICENSE](LICENSE)).

## Aevum Starter Kit

SplitPot is based on [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) by PQA Labs,
MIT licensed, at commit [`e87bcff`](https://github.com/qday-io/aevum-starter-kit/commit/e87bcff10fbaffcc920df658b2fdf79b4586b277).
This repository keeps the kit's git history. Its copyright notice is kept in [LICENSE](LICENSE), and every
file adapted from the kit names its original path in a header comment.

Kept from the kit, unchanged or adapted: the Foundry setup (`contracts/foundry.toml`, `MockUSD8.sol`,
`script/Deploy.s.sol`), `tools/check-shanghai.mjs`, the `Makefile`, the CI workflow, `packages/aevum`
(chain config, `getLogsChunked`, anvil accounts) and the web app's wallet and network plumbing.

## Solidity libraries (`contracts/lib`, git submodules)

| Project | Version | License | Source |
|---|---|---|---|
| forge-std | v1.9.6 | MIT or Apache-2.0 | https://github.com/foundry-rs/forge-std |
| OpenZeppelin Contracts | v5.1.0 | MIT | https://github.com/OpenZeppelin/openzeppelin-contracts |

## JavaScript packages (direct dependencies)

| Package | Version | License | Used in |
|---|---|---|---|
| next | 16.4.5 | MIT | web |
| react, react-dom | 19.2.0 | MIT | web |
| @rainbow-me/rainbowkit | 2.2.11 | MIT | web |
| wagmi | 2.19.5 | MIT | web |
| @tanstack/react-query | 5.90.2 | MIT | web |
| viem | 2.57.12 | MIT | web, packages/aevum |
| typescript | 5.9.3 | Apache-2.0 | all (dev) |

Their own dependencies carry their own licenses. To list them all, run `pnpm licenses list` in the repo root.
