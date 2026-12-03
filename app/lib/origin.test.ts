import { afterEach, describe, it, expect, vi } from "vitest";
import { assertSameOrigin } from "./origin";

function req(headers: Record<string, string>, url = "https://dosbox.gcjjyy.dev/api/save"): Request {
  return new Request(url, {
    method: "POST",
    headers,
  });
}

describe("assertSameOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("passes when Origin matches the request's host (via Host header)", () => {
    expect(() => assertSameOrigin(req({
      Origin: "https://dosbox.gcjjyy.dev",
      Host: "dosbox.gcjjyy.dev",
    }))).not.toThrow();
  });

  it("rejects mismatched Origin", () => {
    expect(() => assertSameOrigin(req({
      Origin: "https://evil.example",
      Host: "dosbox.gcjjyy.dev",
    }))).toThrow(/origin/i);
  });

  it("rejects missing Origin", () => {
    expect(() => assertSameOrigin(req({ Host: "dosbox.gcjjyy.dev" }))).toThrow(/origin/i);
  });

  it("accepts the configured public origin behind a proxy with an internal Host", () => {
    vi.stubEnv("DOSBOX_PUBLIC_ORIGIN", "https://dosbox.oscc.kr");
    expect(() => assertSameOrigin(req({
      Origin: "https://dosbox.oscc.kr",
      Host: "localhost:5301",
    }, "http://localhost:5301/api/login"))).not.toThrow();
  });

  it.each(["http://dosbox.oscc.kr", "http://localhost:5301", "https://other.example"])(
    "rejects %s when a public origin is configured",
    (origin) => {
      vi.stubEnv("DOSBOX_PUBLIC_ORIGIN", "https://dosbox.oscc.kr");
      expect(() => assertSameOrigin(req({
        Origin: origin,
        Host: new URL(origin).host,
      }, "http://localhost:5301/api/login"))).toThrow(/origin mismatch/i);
    },
  );
});
