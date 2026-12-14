import semver from "semver";

// Freelens 1.x has no marketplace, so an item only for it would never be
// offered.
export const MARKETPLACE_FREELENS = ">=2.0.0";

// Freelens offers the newest item whose range matches it, so an item is
// offered only when its range admits a Freelens with the marketplace that the
// ranges of the newer items do not.
export function isOffered(range, newerRanges) {
  const covered = [`<${semver.minVersion(MARKETPLACE_FREELENS)}`, ...newerRanges];
  return !semver.subset(range, covered.join(" || "));
}
