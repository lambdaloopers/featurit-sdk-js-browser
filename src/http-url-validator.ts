export class HttpUrlValidator {
  /**
   * @throws Error when the value is not an absolute http or https URL with a host.
   */
  static validate(url: string): void {
    if (!HttpUrlValidator.isAbsoluteHttpUrl(url)) {
      throw new Error(
        'The API URL must be an absolute http or https URL, e.g. "https://relay.example.com/api/v1".',
      );
    }
  }

  private static isAbsoluteHttpUrl(value: string): boolean {
    // new URL() accepts "https:///path" and "https:host": it takes the host from what follows.
    if (!/^https?:\/\/[^/\\?#]/i.test(value)) {
      return false;
    }

    try {
      const url = new URL(value);

      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.hostname !== ""
      );
    } catch (e) {
      return false;
    }
  }
}
