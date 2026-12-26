# Freelens Marketplace

[![Home](https://img.shields.io/badge/%F0%9F%8F%A0-freelens.app-02a7a0)](https://freelens.app)
[![GitHub](https://img.shields.io/github/stars/freelensapp/freelens?style=flat&label=GitHub%20%E2%AD%90)](https://github.com/freelensapp/freelens)
[![Build extensions.json](https://github.com/freelensapp/freelens-marketplace/actions/workflows/build-extensions.yaml/badge.svg?branch=v1)](https://github.com/freelensapp/freelens-marketplace/actions/workflows/build-extensions.yaml)
[![Trunk Check](https://github.com/freelensapp/freelens-marketplace/actions/workflows/trunk-check.yaml/badge.svg?branch=v1)](https://github.com/freelensapp/freelens-marketplace/actions/workflows/trunk-check.yaml)

<picture>
  <img alt="Freelens logo" src="docs/images/logo.svg" width="110" align="left">
</picture>

The list of extensions that the marketplace of Freelens offers.

Each extension has an entry, a Kubernetes-style manifest of
`apiVersion: freelens.app/v1` and `kind: MarketplaceExtension`, in its own
directory under `extensions/`. The manifests are validated against JSON
Schemas and generate `extensions.json`, a `MarketplaceExtensionList` that
Freelens reads.

The branch is named after the version of the API: `v1` holds the manifests
of `freelens.app/v1`, and Freelens reads the list of that version from
<https://raw.githubusercontent.com/freelensapp/freelens-marketplace/v1/extensions.json>.

To add or update an extension, see [docs/extensions.md](docs/extensions.md).

<br clear="left">

## Layout

- `extensions/<name>/extension.yaml`: the manifest of an entry, where `<name>`
  is its `metadata.name`
- `extensions/<name>/<icon>.png`: the icon of an entry, optional
- `schemas/marketplace-extension-v1.schema.json`: JSON Schema of a manifest
- `schemas/marketplace-extension-list-v1.schema.json`: JSON Schema of the list
- `scripts/build-extensions.mjs`: validates the manifests and writes the list
- `scripts/verify-packages.mjs`: checks the packages against the manifests
- `scripts/sign-extensions.mjs`, `scripts/index-signature.mjs`: the signature
  of the list
- `extensions.json`: the list, generated, read by Freelens
- `docs/extensions.md`: the documentation for authors of extensions

## A manifest

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/freelensapp/freelens-marketplace/v1/schemas/marketplace-extension-v1.schema.json
apiVersion: freelens.app/v1
kind: MarketplaceExtension
metadata:
  name: example
spec:
  displayName: Example
  summary: Example of a Freelens extension.
  tier: official
  package: "@freelensapp/example-extension"
  versions:
  - version: 2.2.0
    freelens: ^2.2.0
    sha256: f74960b4248e531991b066e43ecd178f10dc68acbf0c4a42815a8f3f0ee244c2
    provenance: true
  - version: 2.1.0
    freelens: ^2.0.0
    sha256: 2e7513063a69636b762c0e4b9d0658e2182dc7afd8318b2ab951d97a2cc9f44f
    provenance: true
  homepage: https://github.com/freelensapp/freelens-example-extension
  repository: https://github.com/freelensapp/freelens-example-extension
  license: MIT
```

Freelens offers the newest item of `versions` whose `freelens` range matches
the running Freelens. Here 2.2.0 requires Freelens 2.2, so 2.1.0 stays for
Freelens 2.0 and 2.1. An item without `url` is installed from npm; an item
with `url` from that tarball. Either is installed only when its digest is
`sha256`, and `provenance: true` marks one whose build provenance is attested
for `repository`.

## CI

- **Validate manifests** (`build-extensions.yaml`, `pnpm build`): checks every
  manifest offline, against the schema and the rules of
  [docs/extensions.md](docs/extensions.md), and the generated list against its
  schema. On `v1`, it also verifies the items the previous list lacks, signs
  the list and commits the regenerated `extensions.json`.
- **Verify packages** (`verify-packages.yaml`, `pnpm verify`): on a pull
  request that changes `extensions/`, downloads the package of every added or
  changed item of `versions`, from npm or from its `url`, and checks its
  `sha256`, its provenance, its name and version, and its `engines.freelens`.
- **Renovate** bumps the first item of `versions` of an entry when it comes
  from npm, and `sha256-update.yaml` updates its `sha256` on the branch, and
  its `freelens` range when the new version needs a newer Freelens, keeping
  the item it replaced for the older one. For an item from a GitHub release,
  Renovate bumps `version`, `url` and `sha256` itself.

Trunk and Biome check the formatting of every file, the manifests included.

## Local development

The tools are pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install
pnpm install
pnpm build
```

`pnpm build` validates the manifests and regenerates `extensions.json`.
`pnpm verify` downloads and checks the packages of every item, or with
`pnpm verify --base v1` those that `v1` lacks. It checks provenance with
[`gh`](https://cli.github.com), logged in.

Before opening a PR, check and fix the formatting:

```sh
pnpm trunk:fix
pnpm lint:fix
```
