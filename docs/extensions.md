# Marketplace extensions

An entry of the Freelens marketplace is a YAML file,
`extensions/<name>/extension.yaml`, in this repository. To offer an extension
in the marketplace, add such a file in a pull request; the marketplace of
Freelens reads the list of all entries, `extensions.json`, which is generated
from them.

## A manifest

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/freelensapp/freelens-marketplace/v1/schemas/marketplace-extension-v1.schema.json
apiVersion: freelens.app/v1
kind: MarketplaceExtension
metadata:
  name: my-extension
spec:
  displayName: My Extension
  summary: Shows what my extension does, in one line.
  description: |
    Markdown shown in the details view.

    - What it adds to Freelens
    - What it needs in the cluster
  tier: community
  package: "@jane-doe/my-extension"
  versions:
  - version: 2.1.0
    freelens: ^2.0.0
    sha256: 3f9c2b8e7d4a1f6e5c0b9a8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f
    provenance: true
  homepage: https://github.com/jane-doe/freelens-my-extension
  repository: https://github.com/jane-doe/freelens-my-extension
  license: MIT
  icon: icon.png
  authors:
  - name: Jane Doe
    url: https://github.com/jane-doe
```

The file has the shape of a Kubernetes object, as the
[themes of Freelens](https://github.com/freelensapp/freelens/blob/main/docs/themes.md)
do:

- `apiVersion` is `freelens.app/v1` and `kind` is `MarketplaceExtension`.
- `metadata.name` identifies the entry. It takes lowercase letters, digits
  and `-`, starts and ends with a letter or a digit, is at most 63 characters
  long, and is the name of the directory of the file. It is free: it need not
  match the name of the npm package. `metadata` may also have `labels` and
  `annotations`, which the marketplace does not interpret, except the
  annotation `freelens.app/unlisted: "true"`, which keeps the entry out of the
  list: it is checked and updated as any other, but Freelens does not offer
  it. The entry `example` has it, to test the checks and the updates on the
  example extension.
- `spec` describes the extension.

The comment on the first line lets an editor with the YAML language server
validate the file and complete its fields.

## The fields of `spec`

| Field         | Required | Shown in Freelens                 | Rules                                                                                            |
| ------------- | -------- | --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `displayName` | yes      | the card, the details             | the short name, one line; see [Name](#name)                                                      |
| `summary`     | yes      | the card                          | plain text, one line, at most 160 characters                                                     |
| `description` | no       | the details, rendered as Markdown | without it, the details show `summary`                                                           |
| `tier`        | yes      | the card                          | `official` for the extensions of the Freelens organization, `community` for every other one      |
| `package`     | yes      | matching installed extensions     | the `name` in the `package.json` of the package, by which Freelens identifies extensions         |
| `versions`    | yes      | install, compatibility filter     | newest first; see [Versions](#versions)                                                          |
| `homepage`    | no       | the card under the icon, details  | an `https:` URL                                                                                  |
| `license`     | no       | the card, the details             | an [SPDX](https://spdx.org/licenses/) identifier, such as `MIT` or `Apache-2.0`                  |
| `icon`        | no       | the card                          | a PNG file in the directory of the entry; see [Icon](#icon)                                      |
| `repository`  | no       | the details                       | an `https:` URL                                                                                  |
| `authors`     | no       | the details                       | each with `name`, the full name, and optionally `email` and `url`, as a person in `package.json` |

Two entries cannot have the same `package`.

## Name

`displayName` is the name of the entry in the marketplace, not the full name of
the extension. Keep it short: the name of the project the extension supports,
as that project writes it, such as `KEDA` or `cert-manager`, or what the
extension does, such as `Resource Map`. Leave out "Freelens" and "extension",
as every entry is one.

When the name is a trademark of a company or a project that does not make the
extension, say so in `description`, such as "Not an official Example product."

## Versions

Each item of `versions` is a version of the package that the marketplace may
install:

- `version` is the version of the package, as in its `package.json`.
- `freelens` is the [semver range](https://github.com/npm/node-semver#ranges)
  of the Freelens versions it works with. Take it from `engines.freelens` of
  its `package.json`; it may be narrower, but not wider.
- `url` is the URL of the tarball of the package, for a package that is not
  on npm, such as an asset of a GitHub release. Without `url`, the version is
  installed from npm as `<package>@<version>`.
- `sha256` is the SHA-256 of the tarball, in lowercase hex, whether it comes
  from npm or from `url`. Freelens installs only a tarball with this digest.
- `provenance: true` says that the build provenance of the tarball is
  attested for the repository of `repository`: on npm for a version from npm
  (`npm publish --provenance`), on GitHub for a `url` of a GitHub release
  (`actions/attest-build-provenance`). Freelens marks such a version as built
  from its repository. It needs `repository` of the form
  `https://github.com/<owner>/<repo>`, and a `url`, if any, of a GitHub
  release.

The keys of an item are in this order: `version`, `freelens`, `url`,
`sha256`, `provenance`. Renovate depends on the order (see
[Updating an extension](#updating-an-extension)), so the build refuses
another.

The items are listed newest first, and each version once. Freelens offers the
newest item whose `freelens` range matches the running Freelens, and does not
offer an entry with no such item. An entry therefore keeps one item for each
range of Freelens it still supports, typically the newest version for each
major version of Freelens. Only Freelens 2.0.0 and newer have the marketplace,
so the build refuses an item whose range admits none of them. It also refuses
an item whose range admits no such Freelens beyond the ranges of the newer
items, as that item would never be offered:

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
versions:
- version: 7.0.0
  freelens: ^3.0.0
  sha256: 9b2e…
- version: 6.2.0
  freelens: ^2.0.0
  sha256: 4c7a…
```

Items from npm and from a URL can be mixed in one entry. An item from a URL:

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
versions:
- version: 1.0.0
  freelens: ^2.0.0
  url: https://github.com/jane-doe/freelens-my-extension/releases/download/v1.0.0/jane-doe-my-extension-1.0.0.tgz
  sha256: b3a3e9b0aea4b967f2c34238dfe362818b9d0972fe8dfb108e580ce43e7156fe
  provenance: true
```

To compute `sha256` of a version on npm or of a URL:

```sh
curl -sSL "$(npm view "$PACKAGE@$VERSION" dist.tarball)" | sha256sum
curl -sSL "$URL" | sha256sum
```

GitHub shows the same digest of a release asset as `sha256:<hex>`, and the
release workflow of freelensapp/freelens-example-extension publishes it as the
`.tgz.sha256` file next to the tarball. A package published to npm from the
same workflow is the same tarball, with the same digest.

To check the provenance before you claim it:

```sh
npm view "$PACKAGE@$VERSION" dist.attestations   # from npm
gh attestation verify package.tgz --repo "$OWNER/$REPO"   # from a GitHub release
```

A range that starts with `>` or `*` is quoted, as YAML reads these
characters differently at the start of a value. Other ranges, such as `^2.0.0`
or `<3.0.0`, stay unquoted:

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
- version: 1.0.0
  freelens: ">=2.0.0 <4.0.0"
```

Freelens still checks `engines.freelens` of the package when it installs it,
so a wrong range in the manifest ends in a failed install, never in an
incompatible extension.

## Icon

`icon` is the name of a PNG file in the directory of the entry, next to
`extension.yaml`, such as `icon.png`. The file:

- is a PNG: SVG is not accepted, as `raw.githubusercontent.com` serves it in
  a way that an image does not render;
- is square, at least 128x128 pixels;
- has at most 64 KiB.

Icons come from this repository only, so that they are reviewed with the
rest of the entry, and Freelens loads them from the same place as the list:
`extensions/<metadata.name>/<icon>`, relative to `extensions.json`. An entry
without `icon` gets the default icon of Freelens.

## Adding an extension

1. Publish the package, on npm or as an asset of a release, with
   `engines.freelens` in its `package.json`.
2. Create `extensions/<name>/extension.yaml` as above, and the icon next to
   it.
3. Check it locally, if you can (see [README.md](../README.md#local-development)):

   ```sh
   pnpm build
   pnpm verify
   pnpm trunk:fix
   ```

4. Open a pull request with the new directory only. `extensions.json` is
   regenerated after the merge; leave it out of the pull request.

Two checks run on the pull request:

- **Validate manifests** checks every manifest offline: the schema, the name
  of the directory, unique names and packages, the order and uniqueness of
  `versions`, the order of the keys of an item, and the icon. It must pass.
- **Verify packages** downloads the tarball of every item the pull request
  adds or changes, from npm or from its `url`, and checks its `sha256`, the
  provenance it claims, that `name` and `version` of its `package.json` are
  `package` and `version`, and that its `engines.freelens` admits every
  Freelens version of `freelens`.

## Updating an extension

Renovate watches the first item of `versions`, when it comes from npm: after
a new version of the package is published on npm, it opens a pull request
that bumps that `version`, and a workflow updates its `sha256` on the same
branch. A version that no longer has provenance fails **Verify packages** until
`provenance: true` is removed from it.

It also watches a first item whose `url` is an asset of a GitHub release: after
a new release of that repository, the pull request bumps `version`, `url` and
`sha256` together. The manifest needs nothing more for it, but the asset has to
keep its name, `<name>-<version>.tgz`, as `npm pack` names it, and the tag has
to be the version, with or without a leading `v`. Otherwise, and for any other
`url`, the item is updated by hand, as are the items after the first.

When a new version needs another range of Freelens, such as a major version
that moves to `^3.0.0`, Renovate keeps the old range, and for a package on npm
the same workflow fixes it: the new version takes `engines.freelens` of its
package as its range, and the item it replaced comes back under it, as it
still serves the older Freelens 2.x. An item from a URL and a pull request of
an author are fixed the same way by hand:

<!-- biome-ignore format: indentless sequences, as in the manifests -->

```yaml
versions:
- version: 7.0.0
  freelens: ^3.0.0
  sha256: 9b2e…
- version: 6.2.0
  freelens: ^2.0.0
  sha256: 4c7a…
```

An item is removed when its range of Freelens is no longer to be offered.

## Previewing a draft in Freelens

1. Run `pnpm build` in a temporary copy of the checkout that includes your
   edits. Serve the resulting `extensions.json` and any icons you want to
   preview from a temporary directory, keeping the [icon paths](#icon)
   relative to the index. The generated index can be unsigned.
2. Serve that directory over HTTPS. For example, with Python 3.14 or newer
   and a trusted certificate for `127.0.0.1`:

   ```sh
   python3 -m http.server 8443 --bind 127.0.0.1 --directory "$preview_dir" \
     --tls-cert "$preview_cert" --tls-key "$preview_key"
   ```

   Keep the certificate and key outside the served directory.
3. In Freelens, set **Preferences → Marketplace → Extension Marketplace Index**
   to `https://127.0.0.1:8443/extensions.json`. Open **Extensions → Marketplace**,
   refresh, and find the entry. Check its summary and icon on the card, then
   expand the card to check its description.
4. Restore the previous index URL (leave it blank for the official index)
   and stop the server when done.

If the card appears with the default icon, check the icon URL as well as the
certificate. The main process downloads the index, but Chromium loads the
icon separately. `NODE_EXTRA_CA_CERTS` can make the index load without
establishing trust in Chromium.

## The list

`extensions.json` is generated by `pnpm build` from the manifests, and
committed by the CI on `v1`, the branch of `freelens.app/v1`, from which Freelens
reads it. It is a list of the entries, each as its full manifest, the official
ones first, then by `displayName`, the order in which Freelens shows them:

```json
{
  "apiVersion": "freelens.app/v1",
  "kind": "MarketplaceExtensionList",
  "items": [
    {
      "apiVersion": "freelens.app/v1",
      "kind": "MarketplaceExtension",
      "metadata": { "name": "example" },
      "spec": { "displayName": "Example", "...": "..." }
    }
  ],
  "sigstoreBundle": { "...": "..." }
}
```

The list is signed. Before the CI commits it, it verifies every item that the
previous signed list does not have, as **Verify packages** does, and attests
the build provenance of the list without `sigstoreBundle`, as
`JSON.stringify(list, null, 2)` prints it, with a newline at the end. `sigstoreBundle` holds
that attestation. Freelens refuses the list unless the bundle verifies for
that text and was signed by `build-extensions.yaml` of this repository on
`v1`, so the `sha256` and `provenance` of every item are those this
workflow checked. A list from another URL, set in the preferences of
Freelens, is not verified, and its `provenance` is not shown.

To check the list by hand:

```sh
curl -sSL https://raw.githubusercontent.com/freelensapp/freelens-marketplace/v1/extensions.json > extensions.json
jq '{apiVersion, kind, items}' extensions.json > extensions.unsigned.json  # jq prints the same as JSON.stringify(…, null, 2)
jq -c .sigstoreBundle extensions.json > bundle.jsonl
gh attestation verify extensions.unsigned.json --bundle bundle.jsonl --repo freelensapp/freelens-marketplace \
  --cert-identity https://github.com/freelensapp/freelens-marketplace/.github/workflows/build-extensions.yaml@refs/heads/v1
```

## Schemas

- [`schemas/marketplace-extension-v1.schema.json`](../schemas/marketplace-extension-v1.schema.json):
  a manifest.
- [`schemas/marketplace-extension-list-v1.schema.json`](../schemas/marketplace-extension-list-v1.schema.json):
  the list, whose items refer to the schema of a manifest.

Both are JSON Schema, draft 2020-12.
