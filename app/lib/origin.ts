import { InvalidPayload } from "./errors";

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) throw new InvalidPayload("origin header missing");
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new InvalidPayload("origin not a URL");
  }

  const publicOrigin = process.env.DOSBOX_PUBLIC_ORIGIN;
  if (publicOrigin) {
    const expected = new URL(publicOrigin).origin;
    if (origin !== expected) {
      throw new InvalidPayload(`origin mismatch: ${origin} vs ${expected}`);
    }
    return;
  }

  const host = request.headers.get("host") ?? new URL(request.url).host;
  const originHost = originUrl.host;
  if (originHost !== host) {
    throw new InvalidPayload(`origin mismatch: ${originHost} vs ${host}`);
  }
}
