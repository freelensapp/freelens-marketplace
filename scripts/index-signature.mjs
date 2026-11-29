// The signature of extensions.json: a Sigstore bundle of the build provenance
// of the list without the bundle, embedded in the list itself, so that one
// file carries both and no cache serves one without the other.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const REPOSITORY = "freelensapp/freelens-marketplace";
// The subject of the certificate of the signature, which Freelens requires
// too: the workflow on the branch of the list.
export const SIGNER_IDENTITY = `https://github.com/${REPOSITORY}/.github/workflows/build-extensions.yaml@refs/heads/v1`;

// The text that is signed. Freelens prints it the same way from the parsed
// list, so it does not depend on how the file is formatted.
export function unsignedText({ apiVersion, kind, items }) {
  return `${JSON.stringify({ apiVersion, kind, items }, null, 2)}\n`;
}

export function signedText(list, bundle) {
  const { apiVersion, kind, items } = list;
  return `${JSON.stringify({ apiVersion, kind, items, sigstoreBundle: bundle }, null, 2)}\n`;
}

// Whether the bundle of a list verifies for the list, signed by the workflow
// of this repository. `gh attestation verify` checks the signature, the
// transparency log, that the subject is the digest of the text and the
// identity of the signer.
export function isSignedList(list) {
  if (!list?.sigstoreBundle) return false;
  const dir = mkdtempSync(join(tmpdir(), "index-signature-"));
  try {
    const file = join(dir, "extensions.unsigned.json");
    const bundleFile = join(dir, "bundle.jsonl");
    writeFileSync(file, unsignedText(list));
    writeFileSync(bundleFile, `${JSON.stringify(list.sigstoreBundle)}\n`);
    execFileSync(
      "gh",
      ["attestation", "verify", file, "--bundle", bundleFile, "--repo", REPOSITORY, "--cert-identity", SIGNER_IDENTITY],
      { stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 },
    );
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
