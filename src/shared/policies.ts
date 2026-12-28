export const termsVersion = "2026-12-28";
export const privacyVersion = "2026-12-28";

export function policyDate(version: string) {
  return new Date(version).toLocaleDateString("en-US", {dateStyle:"long", timeZone:"UTC"});
}
