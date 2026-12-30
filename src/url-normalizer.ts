export class UrlNormalizer {
  /**
   * Trims whitespace and trailing slashes. Returns undefined when nothing is left.
   */
  static normalize(url?: string | null): string | undefined {
    const normalized = (url ?? "").trim().replace(/\/+$/, "");

    return normalized === "" ? undefined : normalized;
  }
}
