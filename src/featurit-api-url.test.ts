import {
  Featurit,
  FEATURIT_EVENTS,
  FeaturitSetup,
  FeatureFlagList,
  STORAGE_KEY,
} from "./featurit";
import { DefaultFeaturitUserContext } from "./default-featurit-user-context";
import { LocalStorageFeaturitStorage } from "./local-storage-featurit-storage";
import fetchMock from "jest-fetch-mock";
import * as mockResponseWithoutContext from "../test/mockApiResponseWithoutContext.json";

const API_KEY = "browser-key";
const FEATURIT_URL = `https://test.featurit.com/api/v1/${API_KEY}`;
const CUSTOM_API_URL = `http://localhost:8000/api/v1/${API_KEY}`;
const FEATURIT_FLAGS_URL = `${FEATURIT_URL}/feature-flags/segmented?`;
const CUSTOM_FLAGS_URL = `${CUSTOM_API_URL}/feature-flags/segmented?`;

describe("Featurit apiUrl", () => {
  jest.useFakeTimers();

  const originalSendBeacon = window.navigator.sendBeacon;

  beforeEach(() => {
    fetchMock.mockResponse(JSON.stringify(mockResponseWithoutContext));
  });

  afterEach(() => {
    fetchMock.resetMocks();
    localStorage.clear();
    jest.clearAllTimers();
    window.navigator.sendBeacon = originalSendBeacon;
  });

  function createFeaturit(
    apiUrl?: string,
    options: Partial<FeaturitSetup> = {},
  ): Featurit {
    return new Featurit({
      tenantIdentifier: "test",
      frontendApiKey: API_KEY,
      apiUrl,
      apiClient: fetchMock,
      ...options,
    });
  }

  function requestedUrl(callIndex: number = 0): string {
    return String(fetchMock.mock.calls[callIndex][0]);
  }

  test("Without apiUrl the flags are requested from the FeaturIT tenant.", async () => {
    await createFeaturit().init();

    expect(requestedUrl()).toBe(`${FEATURIT_URL}/feature-flags/segmented?`);
  });

  test.each([[null], [""], ["   "], ["/"]])(
    "An empty apiUrl (%j) is ignored.",
    async (apiUrl: string | null) => {
      await createFeaturit(apiUrl as string).init();

      expect(requestedUrl()).toBe(`${FEATURIT_URL}/feature-flags/segmented?`);
    },
  );

  test("The flags are requested from apiUrl, without asking FeaturIT.", async () => {
    await createFeaturit("https://relay.example.com/api/v1").init();

    expect(requestedUrl()).toBe(
      `https://relay.example.com/api/v1/${API_KEY}/feature-flags/segmented?`,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("apiUrl keeps the http scheme and the port.", async () => {
    await createFeaturit("http://localhost:8000/api/v1").init();

    expect(requestedUrl()).toBe(`${CUSTOM_API_URL}/feature-flags/segmented?`);
  });

  test.each([
    [
      "path prefix",
      "https://gateway.example.com/relay/api/v1",
      "https://gateway.example.com/relay/api/v1",
    ],
    [
      "uppercase scheme",
      "HTTPS://relay.example.com/api/v1",
      "https://relay.example.com/api/v1",
    ],
  ])(
    "The flags URL is built from apiUrl (%s).",
    async (_: string, apiUrl: string, expectedBaseUrl: string) => {
      await createFeaturit(apiUrl).init();

      expect(new URL(requestedUrl()).href).toBe(
        `${expectedBaseUrl}/${API_KEY}/feature-flags/segmented?`,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  test("Spaces and trailing slashes of apiUrl are removed.", async () => {
    await createFeaturit("  http://localhost:8000/api/v1//  ").init();

    expect(requestedUrl()).toBe(`${CUSTOM_API_URL}/feature-flags/segmented?`);
  });

  test("Tracking events and people are sent to FeaturIT, never to apiUrl.", async () => {
    const featurit = createFeaturit("http://localhost:8000/api/v1", {
      enableTracking: true,
      featuritUserContext: new DefaultFeaturitUserContext(
        "1111",
        "2222",
        "192.168.1.10",
      ),
    });

    featurit.trackPerson();
    featurit.track("CHECKOUT");
    await featurit.flush();

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual([`${FEATURIT_URL}/track`, `${FEATURIT_URL}/people`]);
  });

  test("Tracking events and people sent with sendBeacon go to FeaturIT, never to apiUrl.", async () => {
    const sendBeacon = jest.fn(() => true);
    window.navigator.sendBeacon = sendBeacon;

    const featurit = createFeaturit("http://localhost:8000/api/v1", {
      enableTracking: true,
      featuritUserContext: new DefaultFeaturitUserContext(
        "1111",
        "2222",
        "192.168.1.10",
      ),
    });
    featurit.trackPerson();
    featurit.track("TEST_EVENT");

    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    );
    await jest.advanceTimersByTimeAsync(0);

    expect(sendBeacon).toHaveBeenCalledWith(
      `${FEATURIT_URL}/track`,
      expect.any(String),
    );
    expect(sendBeacon).toHaveBeenCalledWith(
      `${FEATURIT_URL}/people`,
      expect.any(String),
    );
    expect(sendBeacon).toHaveBeenCalledTimes(2);
  });

  test("Analytics are sent to FeaturIT, never to apiUrl.", async () => {
    const featurit = createFeaturit("http://localhost:8000/api/v1", {
      enableAnalytics: true,
      sendAnalyticsIntervalMinutes: 1,
    });

    await featurit.init();
    featurit.isActive("TEST_A");
    await jest.advanceTimersByTimeAsync(60 * 1000);

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual([CUSTOM_FLAGS_URL, `${FEATURIT_URL}/analytics`]);
  });

  test.each([[undefined], ["http://localhost:8000/api/v1"]])(
    "An error in the user context provider is not hidden (apiUrl: %s).",
    async (apiUrl: string | undefined) => {
      const featurit = createFeaturit(apiUrl, {
        featuritUserContextProvider: {
          getUserContext: () => {
            throw new Error("No user");
          },
        },
      });

      await expect(featurit.init()).rejects.toThrow("No user");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["no scheme", "relay.example.com/api/v1"],
    ["protocol-relative", "//relay.example.com/api/v1"],
    ["unsupported scheme", "ftp://relay.example.com/api/v1"],
    ["not a URL", "not a url"],
    ["missing host", "https:///api/v1"],
    ["missing slashes", "https:relay.example.com/api/v1"],
    ["only one slash", "https:/relay.example.com/api/v1"],
    ["query", "https://relay.example.com/api/v1?x=1"],
    ["fragment", "https://relay.example.com/api/v1#x"],
    ["user", "https://user@relay.example.com/api/v1"],
    ["password", "https://:pass@relay.example.com/api/v1"],
  ])("An invalid apiUrl (%s) throws an error.", (_: string, apiUrl: string) => {
    expect(() => createFeaturit(apiUrl)).toThrow(
      "The API URL must be an absolute http or https URL without credentials, a query or a fragment",
    );
  });

  describe("with a custom API URL", () => {
    const FLAGS: FeatureFlagList = { Feat: { active: true, version: "v1" } };
    const STORED_FLAGS: FeatureFlagList = {
      Feat: { active: true, version: "stored" },
    };

    type Answer = () => Promise<{ status?: number; body?: string }>;

    const status =
      (code: number): Answer =>
      async () => ({ status: code, body: "{}" });
    const flags =
      (data: FeatureFlagList): Answer =>
      async () => ({ status: 200, body: JSON.stringify({ data }) });
    const networkError: Answer = async () => {
      throw new TypeError("Failed to fetch");
    };
    const timeout: Answer = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };

    let consoleError: jest.SpyInstance;
    let consoleWarn: jest.SpyInstance;

    beforeEach(() => {
      consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      consoleError.mockRestore();
      consoleWarn.mockRestore();
    });

    function answers(customApi: Answer, featurit: Answer): void {
      fetchMock.mockResponse(async (request) => {
        const answer = request.url.startsWith(CUSTOM_API_URL)
          ? customApi
          : featurit;
        const { status, body } = await answer();

        return { init: { status }, body };
      });
    }

    function storeFlags(): void {
      new LocalStorageFeaturitStorage().set(
        STORAGE_KEY.FEATURE_FLAGS,
        STORED_FLAGS,
      );
    }

    function storedFlags(): FeatureFlagList | null {
      return new LocalStorageFeaturitStorage().get(STORAGE_KEY.FEATURE_FLAGS);
    }

    function requestedUrls(): string[] {
      return fetchMock.mock.calls.map((call) => String(call[0]));
    }

    async function initWithCustomApiUrl(
      options: Partial<FeaturitSetup> = {},
    ): Promise<Featurit> {
      const featurit = createFeaturit("http://localhost:8000/api/v1", options);
      await featurit.init();

      return featurit;
    }

    const customApiFailures: [string, Answer][] = [
      ["network error", networkError],
      ["timeout", timeout],
      ["500", status(500)],
      ["502", status(502)],
      ["503", status(503)],
      ["504", status(504)],
    ];

    const featuritFailures: [string, Answer][] = [
      ["network error", networkError],
      ["401", status(401)],
      ["403", status(403)],
      ["404", status(404)],
      ["429", status(429)],
      ["500", status(500)],
      ["not JSON", async () => ({ status: 200, body: "<html></html>" })],
    ];

    test("The flags of the custom API URL are used and stored.", async () => {
      answers(flags(FLAGS), flags({}));

      const featurit = await initWithCustomApiUrl();

      expect(featurit.isActive("Feat")).toBe(true);
      expect(featurit.version("Feat")).toBe("v1");
      expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
      expect(storedFlags()).toEqual(FLAGS);
      expect(consoleError).not.toHaveBeenCalled();
    });

    test.each(customApiFailures)(
      "When the custom API URL fails (%s) the flags come from FeaturIT.",
      async (_: string, failure: Answer) => {
        answers(failure, flags(FLAGS));

        const featurit = await initWithCustomApiUrl();

        expect(featurit.isActive("Feat")).toBe(true);
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL, FEATURIT_FLAGS_URL]);
        expect(storedFlags()).toEqual(FLAGS);
        expect(consoleError).not.toHaveBeenCalled();
      },
    );

    test.each([[400], [401], [403], [404], [429]])(
      "A %i from the custom API URL keeps the stored flags, without asking FeaturIT.",
      async (code: number) => {
        storeFlags();
        answers(status(code), flags(FLAGS));

        const featurit = await initWithCustomApiUrl();

        expect(featurit.version("Feat")).toBe("stored");
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
        expect(storedFlags()).toEqual(STORED_FLAGS);
      },
    );

    test.each([[400], [401], [403], [404], [429]])(
      "A %i from the custom API URL without stored flags turns the flags off, without asking FeaturIT.",
      async (code: number) => {
        answers(status(code), flags(FLAGS));

        const featurit = await initWithCustomApiUrl();

        expect(featurit.isActive("Feat")).toBe(false);
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
      },
    );

    test.each(featuritFailures)(
      "When the custom API URL and FeaturIT (%s) fail the stored flags are used.",
      async (_: string, failure: Answer) => {
        storeFlags();
        answers(status(503), failure);

        const featurit = await initWithCustomApiUrl();

        expect(featurit.version("Feat")).toBe("stored");
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL, FEATURIT_FLAGS_URL]);
        expect(storedFlags()).toEqual(STORED_FLAGS);
      },
    );

    test.each(featuritFailures)(
      "When the custom API URL and FeaturIT (%s) fail without stored flags the flags are off.",
      async (_: string, failure: Answer) => {
        answers(networkError, failure);

        const featurit = await initWithCustomApiUrl();

        expect(featurit.isActive("Feat")).toBe(false);
        expect(featurit.version("Feat")).toBe("default");
        expect(storedFlags()).toBeNull();
      },
    );

    test.each([[400], [404], [499]])(
      "The flags in the body of a %i from the custom API URL are ignored, without asking FeaturIT.",
      async (code: number) => {
        storeFlags();
        answers(
          async () => ({ status: code, body: JSON.stringify({ data: FLAGS }) }),
          flags(FLAGS),
        );

        const featurit = await initWithCustomApiUrl();

        expect(featurit.version("Feat")).toBe("stored");
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
        expect(storedFlags()).toEqual(STORED_FLAGS);
      },
    );

    test("When the answer of the custom API URL is cut the stored flags are kept, without asking FeaturIT.", async () => {
      storeFlags();
      const apiClient = jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new TypeError("network error");
        },
      }));

      const featurit = await initWithCustomApiUrl({ apiClient });

      expect(featurit.version("Feat")).toBe("stored");
      expect(apiClient).toHaveBeenCalledTimes(1);
      expect(storedFlags()).toEqual(STORED_FLAGS);
    });

    test("A redirect from the custom API URL does not ask FeaturIT.", async () => {
      answers(status(301), flags(FLAGS));

      const featurit = await initWithCustomApiUrl();

      expect(featurit.isActive("Feat")).toBe(false);
      expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
    });

    test.each<[string, Answer, Answer]>([
      ["the custom API URL answers 404", status(404), flags({})],
      ["the custom API URL and FeaturIT fail", networkError, status(503)],
    ])(
      "When %s in a refresh the loaded flags are kept and the changed event is not emitted.",
      async (_: string, customApi: Answer, featuritAnswer: Answer) => {
        answers(flags(FLAGS), flags({}));
        const featurit = await initWithCustomApiUrl();
        const changed = jest.fn();
        featurit.on(FEATURIT_EVENTS.CHANGED, changed);

        answers(customApi, featuritAnswer);
        await featurit.refresh();

        expect(featurit.version("Feat")).toBe("v1");
        expect(changed).not.toHaveBeenCalled();
        expect(storedFlags()).toEqual(FLAGS);
      },
    );

    test("When the user changes, the custom API URL and FeaturIT are asked for the new user.", async () => {
      const user = (id: string) =>
        new DefaultFeaturitUserContext(id, "session-1", "10.0.0.1");
      answers(flags({}), flags(FLAGS));
      const featurit = await initWithCustomApiUrl({
        featuritUserContext: user("alice"),
      });

      answers(status(503), flags(FLAGS));
      featurit.setUserContext(user("bob"));
      await featurit.refresh();

      const usersOf = (baseUrl: string) =>
        requestedUrls()
          .filter((url) => url.startsWith(baseUrl))
          .map((url) => new URL(url).searchParams.get("userCtx[userId]"));
      expect(usersOf(CUSTOM_API_URL)).toEqual(["alice", "bob"]);
      expect(usersOf(FEATURIT_URL)).toEqual(["bob"]);
    });

    test("An empty list from the custom API URL is a valid answer.", async () => {
      storeFlags();
      answers(flags({}), flags(FLAGS));

      const featurit = await initWithCustomApiUrl();

      expect(featurit.isActive("Feat")).toBe(false);
      expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
      expect(storedFlags()).toEqual({});
    });

    test.each([
      ["without data", '{"unexpected":true}'],
      ["not JSON", "<html></html>"],
    ])(
      "An invalid body from the custom API URL (%s) does not ask FeaturIT nor touch the stored flags.",
      async (_: string, body: string) => {
        storeFlags();
        answers(async () => ({ status: 200, body }), flags(FLAGS));

        const featurit = await initWithCustomApiUrl();

        expect(featurit.version("Feat")).toBe("stored");
        expect(requestedUrls()).toEqual([CUSTOM_FLAGS_URL]);
        expect(storedFlags()).toEqual(STORED_FLAGS);
      },
    );

    test("The custom API URL receives the same request as FeaturIT.", async () => {
      answers(status(503), flags(FLAGS));

      await initWithCustomApiUrl({
        featuritUserContext: new DefaultFeaturitUserContext(
          "alice",
          "session-1",
          "10.0.0.1",
          new Map([["role", "ADMIN"]]),
        ),
      });

      const [toCustomApi, toFeaturit] = fetchMock.mock.calls;
      expect(toCustomApi[1]).toEqual(toFeaturit[1]);
      expect(String(toCustomApi[0]).replace(CUSTOM_API_URL, "")).toBe(
        String(toFeaturit[0]).replace(FEATURIT_URL, ""),
      );
      expect(decodeURIComponent(String(toCustomApi[0]))).toContain(
        "userCtx[role]=ADMIN&userCtx[userId]=alice&userCtx[sessionId]=session-1&userCtx[ipAddress]=10.0.0.1",
      );
    });

    test("Each refresh starts with the custom API URL.", async () => {
      answers(status(503), flags(FLAGS));
      const featurit = await initWithCustomApiUrl({
        refreshIntervalMinutes: 5,
      });

      answers(flags({}), flags(FLAGS));
      await featurit.refresh();
      expect(featurit.isActive("Feat")).toBe(false);

      answers(networkError, flags(FLAGS));
      await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(featurit.isActive("Feat")).toBe(true);

      expect(requestedUrls()).toEqual([
        CUSTOM_FLAGS_URL,
        FEATURIT_FLAGS_URL,
        CUSTOM_FLAGS_URL,
        CUSTOM_FLAGS_URL,
        FEATURIT_FLAGS_URL,
      ]);
    });

    test("The changed event is emitted with the fallback flags, and only when they change.", async () => {
      answers(status(503), flags(FLAGS));
      const featurit = createFeaturit("http://localhost:8000/api/v1");
      const changed = jest.fn();
      featurit.on(FEATURIT_EVENTS.CHANGED, changed);

      await featurit.init();
      answers(flags(FLAGS), flags(FLAGS));
      await featurit.refresh();

      expect(changed).toHaveBeenCalledTimes(1);
      expect(changed).toHaveBeenCalledWith(FLAGS);
    });

    test.each(customApiFailures)(
      "When the custom API URL fails (%s) a warning with the cause is logged.",
      async (_: string, failure: Answer) => {
        answers(failure, flags(FLAGS));

        await initWithCustomApiUrl();

        expect(consoleWarn).toHaveBeenCalledTimes(1);
        expect(consoleWarn).toHaveBeenCalledWith(
          "The API URL failed. Asking FeaturIT for the Feature Flags.",
          expect.objectContaining({ message: expect.any(String) }),
        );
      },
    );

    test.each<[string, Answer]>([
      ["200", flags(FLAGS)],
      ["404", status(404)],
    ])(
      "When the custom API URL answers %s no warning is logged.",
      async (_: string, customApi: Answer) => {
        answers(customApi, flags(FLAGS));

        await initWithCustomApiUrl();

        expect(consoleWarn).not.toHaveBeenCalled();
      },
    );

    test("Without apiUrl no warning is logged when FeaturIT fails.", async () => {
      answers(flags(FLAGS), networkError);

      await createFeaturit().init();

      expect(consoleWarn).not.toHaveBeenCalled();
    });

    test("When the custom API URL and FeaturIT fail only one error is logged.", async () => {
      answers(networkError, networkError);

      await initWithCustomApiUrl();

      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        "There has been a problem requesting the Feature Flags.",
        expect.objectContaining({ message: "Failed to fetch" }),
      );
    });

    test.each([[401], [404]])(
      "A %i from the custom API URL logs an error with the status.",
      async (code: number) => {
        answers(status(code), flags(FLAGS));

        await initWithCustomApiUrl();

        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError).toHaveBeenCalledWith(
          "There has been a problem requesting the Feature Flags.",
          expect.objectContaining({ message: `Server Error (${code})` }),
        );
      },
    );

    test("Without apiUrl the request is sent as soon as init is called.", async () => {
      const init = createFeaturit().init();

      expect(requestedUrls()).toEqual([FEATURIT_FLAGS_URL]);
      await init;
    });

    test("Without apiUrl a failure of FeaturIT is not retried.", async () => {
      storeFlags();
      answers(flags(FLAGS), status(503));

      const featurit = createFeaturit();
      await featurit.init();

      expect(featurit.version("Feat")).toBe("stored");
      expect(requestedUrls()).toEqual([FEATURIT_FLAGS_URL]);
    });
  });
});
