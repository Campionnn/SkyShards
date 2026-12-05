# SkyShards

[🌐 Live App](https://skyshards.com/)

SkyShards is a website for the Hypixel Skyblock attribute fusion system.

## Features
- Calculate the fastest/cheapest way to fuse attributes
- Automatic adjustment of fusion tree based on custom rates and current bazaar prices
- Clean and responsive design

## Getting Started
To run locally:
```sh
pnpm install
pnpm run dev
```

## Branches and releases
- `dev` is where work happens: open pull requests against `dev`.
- `master` is the live site. It only moves by **fast-forwarding to `dev`**, so the two share one
  history and never need catch-up merges. Run the **Release dev to master** workflow (Actions
  tab), or from a terminal: `git fetch origin && git push origin origin/dev:master`.
- Anything that still lands on `master` directly (fusion data releases, a hotfix) is merged into
  `dev` automatically by **Sync master into dev**, so the next release can still fast-forward.

### Fusion data
[SkyShards-Parser](https://github.com/Campionnn/SkyShards-Parser) publishes the data and sends it
here: its `dev` branch publishes an *alpha* that lands on `dev`, its `master` a *release* that
lands on `master` (and from there reaches `dev`). Each update also refreshes the test snapshots,
which are pinned to the shipped data. **Update Fusion Data** can be run by hand to re-apply a
parser release.

## Contributing
Contributions are welcome! Feel free to open issues or submit pull requests against `dev`.
