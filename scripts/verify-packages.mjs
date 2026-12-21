#!/usr/bin/env node
// It reads the tarballs as data and runs nothing from them: it runs on pull
// requests from forks, whose manifests may point at any package.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { load } from "js-yaml";
import semver from "semver";
import { isOffered, MARKETPLACE_FREELENS } from "./freelens-range.mjs";
import { isSignedList } from "./index-signature.mjs";
import { isUnlisted } from "./unlisted.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "..");
const MANIFEST = "extension.yaml";
const NPM_REGISTRY = "https://registry.npmjs.org";
const MAX_TARBALL_BYTES = 64 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const ANNOTATE = process.env.GITHUB_ACTIONS === "true";
const SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";

// An item is identified by everything that is checked, so a change of any of
// these fields verifies the item again.
function itemKey(spec, item) {
  return JSON.stringify([
    spec.package,
    spec.repository ?? null,
    item.version,
    item.freelens,
    item.url ?? null,
    item.sha256 ?? null,
    item.provenance ?? null,
  ]);
}

function parseArgs(argv) {
  const args = { base: undefined, baseIndex: undefined, updateSha256: false, updateFreelens: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base" && i + 1 < argv.length) {
      args.base = argv[++i];
    } else if (argv[i] === "--base-index" && i + 1 < argv.length) {
      args.baseIndex = argv[++i];
    } else if (argv[i] === "--update-sha256") {
      args.updateSha256 = true;
    } else if (argv[i] === "--update-freelens") {
      args.updateFreelens = true;
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  if (args.updateFreelens && args.base === undefined) {
    throw new Error("--update-freelens needs --base, whose first item it restores");
  }
  return args;
}

function git(...args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function headManifests() {
  const dir = join(REPO_ROOT, "extensions");
  const out = [];
  for (const dirent of readdirSync(dir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const path = `extensions/${dirent.name}/${MANIFEST}`;
    try {
      out.push({ path, doc: load(readFileSync(join(REPO_ROOT, path), "utf8")) });
    } catch {
      // A missing or unparsable manifest is the business of the build.
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// The keys of the items in the manifests of the base revision. A manifest of
// an older format has no spec.versions and contributes nothing.
function baseKeys(base) {
  const keys = new Set();
  const paths = git("ls-tree", "-r", "--name-only", base, "--", "extensions/")
    .split("\n")
    .filter((path) => path.endsWith(`/${MANIFEST}`));
  for (const path of paths) {
    let doc;
    try {
      doc = load(git("show", `${base}:${path}`));
    } catch {
      continue;
    }
    const spec = doc?.spec;
    if (typeof spec?.package !== "string" || !Array.isArray(spec.versions)) continue;
    for (const item of spec.versions) {
      if (item && typeof item === "object") keys.add(itemKey(spec, item));
    }
  }
  return keys;
}

// The keys of the items of a signed extensions.json. Its signature says that
// the commit job verified every item of it before it signed it, so they are
// not verified again; an unsigned or forged list vouches for nothing.
function baseIndexKeys(path) {
  let list;
  try {
    list = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return new Set();
  }
  if (!isSignedList(list)) {
    console.log(`${path} is not signed by the commit job, so every item is verified`);
    return new Set();
  }
  const keys = new Set();
  for (const { spec } of list.items ?? []) {
    for (const item of spec?.versions ?? []) {
      keys.add(itemKey(spec, item));
    }
  }
  return keys;
}

async function fetchBytes(url) {
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`GET ${url}: HTTP ${response.status}`);
  }
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_TARBALL_BYTES) {
    throw new Error(`GET ${url}: ${length} bytes, more than ${MAX_TARBALL_BYTES}`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_TARBALL_BYTES) {
      throw new Error(`GET ${url}: more than ${MAX_TARBALL_BYTES} bytes`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function fetchJson(url) {
  return JSON.parse((await fetchBytes(url)).toString("utf8"));
}

// Checks data against a Subresource Integrity string. Of several hashes, as
// SRI allows, every one with a known algorithm must match.
function checkIntegrity(data, integrity) {
  const hashes = integrity
    .trim()
    .split(/\s+/)
    .map((token) => /^(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(token))
    .filter(Boolean);
  if (hashes.length === 0) {
    return `no supported hash in integrity ${integrity}`;
  }
  for (const [, algorithm, expected] of hashes) {
    const actual = createHash(algorithm).update(data).digest("base64");
    if (actual !== expected) {
      return `integrity mismatch: expected ${algorithm}-${expected}, got ${algorithm}-${actual}`;
    }
  }
  return undefined;
}

function tarString(block, start, length) {
  const end = block.indexOf(0, start);
  return block.toString("utf8", start, end === -1 || end > start + length ? start + length : end);
}

// Returns the package.json at the top directory of a tarball, which npm
// names package/ but may have any name. Reads ustar, pax and GNU long names.
function readPackageJson(tgz) {
  const tar = gunzipSync(tgz, { maxOutputLength: MAX_UNPACKED_BYTES });
  let offset = 0;
  let nextPath;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = Number.parseInt(tarString(header, 124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0) {
      throw new Error("unreadable tarball");
    }
    const type = String.fromCharCode(header[156]);
    const data = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;

    if (type === "x") {
      const match = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString("utf8"));
      if (match) nextPath = match[1];
      continue;
    }
    if (type === "L") {
      nextPath = tarString(data, 0, data.length);
      continue;
    }
    let path = tarString(header, 0, 100);
    if (tarString(header, 257, 5) === "ustar") {
      const prefix = tarString(header, 345, 155);
      if (prefix) path = `${prefix}/${path}`;
    }
    if (nextPath !== undefined) {
      path = nextPath;
      nextPath = undefined;
    }
    if ((type === "0" || type === "\0") && /^[^/]+\/package\.json$/.test(path.replace(/^\.\//, ""))) {
      return JSON.parse(data.toString("utf8"));
    }
  }
  throw new Error("no package.json in the top directory of the tarball");
}

function npmVersionUrl(spec, item) {
  return `${NPM_REGISTRY}/${spec.package.replace("/", "%2f")}/${encodeURIComponent(item.version)}`;
}

// The tarball of an item, checked against what its source vouches for: npm
// against its dist.integrity, a url against nothing, as sha256 of the item is
// the only checksum of it.
async function fetchTarball(spec, item) {
  if (item.url !== undefined) {
    return fetchBytes(item.url);
  }
  const meta = await fetchJson(npmVersionUrl(spec, item));
  if (typeof meta?.dist?.tarball !== "string" || typeof meta.dist.integrity !== "string") {
    throw new Error(`${spec.package}@${item.version}: no tarball or integrity on npm`);
  }
  const tgz = await fetchBytes(meta.dist.tarball);
  const error = checkIntegrity(tgz, meta.dist.integrity);
  if (error) {
    throw new Error(`${meta.dist.tarball}: ${error}`);
  }
  return tgz;
}

// `gh attestation verify` checks the Sigstore signature, that the attestation
// names the digest of the tarball, and that it was built in the repository.
// A version from npm is checked against the bundle that npm publishes, signed
// with SHA-512 of the tarball; a url of a GitHub release against the
// attestations that GitHub keeps of the repository.
async function checkProvenance(spec, item, tgz) {
  const repository = spec.repository?.replace(/^https:\/\/github\.com\//, "");
  const dir = mkdtempSync(join(tmpdir(), "verify-packages-"));
  try {
    const file = join(dir, "package.tgz");
    writeFileSync(file, tgz);
    const args = ["attestation", "verify", file, "--repo", repository];
    if (item.url === undefined) {
      const url = `${NPM_REGISTRY}/-/npm/v1/attestations/${spec.package.replace("/", "%2f")}@${encodeURIComponent(item.version)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok && response.status !== 404) {
        throw new Error(`GET ${url}: HTTP ${response.status}`);
      }
      const { attestations } = response.ok ? await response.json() : {};
      const bundle = attestations?.find(({ predicateType }) => predicateType === SLSA_PROVENANCE)?.bundle;
      if (!bundle) {
        return `${spec.package}@${item.version} has no provenance on npm`;
      }
      const bundleFile = join(dir, "bundle.jsonl");
      writeFileSync(bundleFile, `${JSON.stringify(bundle)}\n`);
      args.push("--bundle", bundleFile, "--digest-alg", "sha512");
    }
    try {
      execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: TIMEOUT_MS });
    } catch (error) {
      const detail = (error.stderr || error.message)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .join(" ");
      return `provenance for ${repository} not verified: ${detail}`;
    }
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The text of the item of a version: its `- version:` line and the lines of
// its other keys, as the manifests indent them.
function itemPattern(version) {
  return new RegExp(`\\n  - version: "?${escapeRegExp(version)}"?\\n(?:    [^\\n]*\\n)*`);
}

// Rewrites sha256 of the item of a version in the manifest as text, so that
// the rest of the file keeps its formatting.
function updateSha256(path, version, digest) {
  const file = join(REPO_ROOT, path);
  const text = readFileSync(file, "utf8");
  const pattern = new RegExp(
    `(\\n  - version: "?${escapeRegExp(version)}"?\\n(?:    [^\\n]*\\n)*?    sha256: )[0-9a-f]{64}`,
  );
  if (!pattern.test(text)) {
    throw new Error(`no sha256 of version ${version} in ${path}`);
  }
  writeFileSync(file, text.replace(pattern, `$1${digest}`), "utf8");
}

// Quotes a range only where yamllint wants it: when it starts with a YAML
// indicator such as `>` or `*`.
function yamlRange(range) {
  return /^[\^~0-9xX]/.test(range) && !/: | #/.test(range) ? range : JSON.stringify(range);
}

// Renovate bumps the version of the first item and keeps its range. When the
// new version needs another range of Freelens, the first item takes
// engines.freelens of the package, and the first item of the base is restored
// under it for the Freelens that only it still serves, the fix that
// docs/extensions.md describes. Returns what it changed, or undefined when it
// is not that case.
function updateFreelens(path, spec, item, engine, base) {
  if (item.url !== undefined || !semver.intersects(engine, MARKETPLACE_FREELENS)) return undefined;
  let baseSpec;
  try {
    baseSpec = load(git("show", `${base}:${path}`))?.spec;
  } catch {
    return undefined;
  }
  const baseItem = baseSpec?.versions?.[0];
  if (
    baseSpec.package !== spec.package ||
    typeof baseItem?.version !== "string" ||
    semver.valid(baseItem.version) === null ||
    !semver.gt(item.version, baseItem.version)
  ) {
    return undefined;
  }

  const file = join(REPO_ROOT, path);
  let text = readFileSync(file, "utf8");
  const headBlock = itemPattern(item.version).exec(text)?.[0];
  if (headBlock === undefined || !/\n    freelens: [^\n]*\n/.test(headBlock)) {
    throw new Error(`no freelens of version ${item.version} in ${path}`);
  }
  let block = headBlock.replace(/(\n    freelens: )[^\n]*/, `$1${yamlRange(engine)}`);
  const changes = [`freelens updated from ${item.freelens} to ${engine}`];

  const restore =
    !spec.versions.some((other) => other.version === baseItem.version) &&
    semver.validRange(baseItem.freelens) !== null &&
    isOffered(baseItem.freelens, [engine]);
  if (restore) {
    const baseBlock = itemPattern(baseItem.version).exec(git("show", `${base}:${path}`))?.[0];
    if (baseBlock === undefined) {
      throw new Error(`no item of version ${baseItem.version} in ${path} of ${base}`);
    }
    block += baseBlock.slice(1);
    changes.push(`${baseItem.version} restored for Freelens ${baseItem.freelens}`);
  }
  text = text.replace(headBlock, block);
  writeFileSync(file, text, "utf8");
  return changes;
}

async function verifyItem(path, spec, item, index, { updateSha256: update, updateFreelens: updateRange, base }) {
  const errors = [];
  const tgz = await fetchTarball(spec, item);

  const digest = createHash("sha256").update(tgz).digest("hex");
  if (digest !== item.sha256) {
    // Only a version from npm, whose tarball cannot be replaced, is updated.
    if (update && item.url === undefined) {
      updateSha256(path, item.version, digest);
      console.log(`         sha256 updated from ${item.sha256} to ${digest}`);
    } else {
      return [`sha256 mismatch: expected ${item.sha256}, got ${digest}`];
    }
  }

  if (item.provenance === true) {
    const error = await checkProvenance(spec, item, tgz);
    if (error) errors.push(error);
  }

  const pkg = readPackageJson(tgz);
  if (pkg.name !== spec.package) {
    errors.push(`the package is ${pkg.name}, not spec.package ${spec.package}`);
  }
  if (pkg.version !== item.version) {
    errors.push(`the package has version ${pkg.version}, not ${item.version}`);
  }
  const engine = pkg.engines?.freelens;
  if (typeof engine !== "string" || semver.validRange(engine) === null) {
    errors.push(`the package has no valid engines.freelens (${JSON.stringify(engine)})`);
  } else if (semver.validRange(item.freelens) === null) {
    errors.push(`freelens ${item.freelens} is not a valid semver range`);
  } else if (!semver.subset(item.freelens, engine)) {
    const changes = updateRange && index === 0 ? updateFreelens(path, spec, item, engine, base) : undefined;
    if (changes) {
      for (const change of changes) console.log(`         ${change}`);
    } else {
      errors.push(
        `freelens ${item.freelens} admits Freelens versions that engines.freelens ${engine} of the package does not`,
      );
    }
  }
  return errors;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const known =
    args.base !== undefined
      ? baseKeys(args.base)
      : args.baseIndex !== undefined
        ? baseIndexKeys(args.baseIndex)
        : new Set();

  let checked = 0;
  let failed = 0;
  for (const { path, doc } of headManifests()) {
    const spec = doc?.spec;
    if (typeof spec?.package !== "string" || !Array.isArray(spec.versions)) {
      console.log(`${path}: skipped, not a valid manifest`);
      continue;
    }
    // The commit job verifies what the signature of the list vouches for, and
    // an unlisted entry is not in the list; a failure of it must not hold
    // back the signature of the others.
    if (args.baseIndex !== undefined && isUnlisted(doc)) {
      console.log(`${path}: skipped, unlisted`);
      continue;
    }
    for (const [index, item] of spec.versions.entries()) {
      if (known.has(itemKey(spec, item))) continue;
      const label = `${path}: versions[${index}] ${spec.package}@${item.version}${item.url ? ` (${item.url})` : ""}`;
      checked++;
      let errors;
      try {
        errors = await verifyItem(path, spec, item, index, args);
      } catch (error) {
        errors = [error.message];
      }
      if (errors.length === 0) {
        console.log(`ok     ${label}`);
        continue;
      }
      failed++;
      console.log(`FAILED ${label}`);
      for (const error of errors) {
        console.log(`         ${error}`);
        if (ANNOTATE) {
          console.log(`::error file=${path}::versions[${index}] ${item.version}: ${error}`);
        }
      }
    }
  }

  const scope =
    args.base !== undefined
      ? ` changed since ${args.base}`
      : args.baseIndex !== undefined
        ? ` not in ${args.baseIndex}`
        : "";
  console.log(`\nVerified ${checked} item(s)${scope}, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

await main();
