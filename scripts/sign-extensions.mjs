#!/usr/bin/env node
// The steps of the commit job of build-extensions.yaml around the attestation,
// which only a workflow can make:
//
//   prepare <built> <committed> <unsigned> [--force]
//     writes the text to sign to <unsigned> and prints changed=true, or prints
//     changed=false when <committed> is already the signed form of <built>
//   embed <unsigned> <bundle> <out>
//     writes the list of <unsigned> with the bundle embedded to <out>
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { signedText, unsignedText } from "./index-signature.mjs";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function prepare(built, committed, unsigned, force) {
  const text = unsignedText(readJson(built));
  const previous = existsSync(committed) ? readJson(committed) : undefined;
  const unchanged = previous?.sigstoreBundle !== undefined && unsignedText(previous) === text;
  if (unchanged && !force) {
    console.log("changed=false");
    return;
  }
  writeFileSync(unsigned, text, "utf8");
  console.log("changed=true");
}

// The bundle has to be about the text it is embedded with, or Freelens would
// refuse the list.
function embed(unsigned, bundlePath, out) {
  const text = readFileSync(unsigned, "utf8");
  const bundle = JSON.parse(readFileSync(bundlePath, "utf8").trim().split("\n")[0]);
  const statement = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, "base64").toString("utf8"));
  const digest = createHash("sha256").update(text, "utf8").digest("hex");
  if (!statement.subject?.some((subject) => subject.digest?.sha256 === digest)) {
    throw new Error(`the bundle is not about the list: no subject with sha256 ${digest}`);
  }
  writeFileSync(out, signedText(JSON.parse(text), bundle), "utf8");
  console.log(`Signed the list with sha256 ${digest}.`);
}

const [command, ...args] = process.argv.slice(2);
if (command === "prepare" && (args.length === 3 || (args.length === 4 && args[3] === "--force"))) {
  prepare(args[0], args[1], args[2], args.length === 4);
} else if (command === "embed" && args.length === 3) {
  embed(...args);
} else {
  console.error("usage: sign-extensions.mjs prepare <built> <committed> <unsigned> [--force]");
  console.error("       sign-extensions.mjs embed <unsigned> <bundle> <out>");
  process.exit(2);
}
