export class HttpUrlValidator {
  /**
   * @throws Error when the value is not an absolute http or https URL with a host,
   * or has credentials, a query or a fragment.
   */
  static validate(url: string): void {
    if (!HttpUrlValidator.isValid(url)) {
      throw new Error(
        'The API URL must be an absolute http or https URL without credentials, a query or a fragment, e.g. "https://relay.example.com/api/v1".',
      );
    }
  }

  private static isValid(value: string): boolean {
    // new URL() accepts "https:///path" and "https:host": it takes the host from what follows.
    if (!/^https?:\/\/[^/\\?#]/i.test(value)) {
      return false;
    }

    if (/[?#]/.test(value)) {
      return false;
    }

    try {
      const url = new URL(value);

      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.hostname !== "" &&
        url.username === "" &&
        url.password === ""
      );
    } catch (e) {
      return false;
    }
  }
}
