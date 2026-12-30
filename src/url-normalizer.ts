/**
 * Trims whitespace and trailing slashes. Returns undefined when nothing is left.
 */
export function normalizeUrl(url?: string | null): string | undefined {
  const normalized = (url ?? "").trim().replace(/\/+$/, "");

  return normalized === "" ? undefined : normalized;
}
