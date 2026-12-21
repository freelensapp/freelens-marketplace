// An entry with this annotation stays out of extensions.json, so Freelens never
// offers it, while the build, Verify packages and Renovate handle it as any
// other: the entry of the example extension uses it to test that tooling.
export const UNLISTED_ANNOTATION = "freelens.app/unlisted";

export function isUnlisted(doc) {
  return doc?.metadata?.annotations?.[UNLISTED_ANNOTATION] === "true";
}
