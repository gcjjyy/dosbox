import { constants, promises as fs, type BigIntStats } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { DOS_ROOT, visibleName, withDirectory, withDosPath } from "./dos-paths";
import { InvalidPayload, NotFound, toErrorResponse } from "./errors";

const headers = {
  "Cache-Control": "no-store, no-transform",
  "X-Content-Type-Options": "nosniff",
};

function entry(name: string, st: BigIntStats) {
  if (!st.isFile() && !st.isDirectory()) throw new NotFound("not found");
  return {
    name,
    dir: st.isDirectory(),
    size: st.isDirectory() ? 0 : Number(st.size),
    mtime: Number(st.mtimeMs),
    version: `${st.mtimeNs.toString(36)}-${st.ctimeNs.toString(36)}-${st.size.toString(36)}-${st.ino.toString(36)}`,
  };
}

async function list(directory: string) {
  // Bound stat concurrency even for very large collections.
  const names = (await fs.readdir(directory)).filter(visibleName).sort();
  const entries: ReturnType<typeof entry>[] = [];
  for (let i = 0; i < names.length; i += 32) {
    const batch = await Promise.all(names.slice(i, i + 32).map(async (name) => {
      try {
        const st = await fs.lstat(path.join(directory, name), { bigint: true });
        if (st.isFile() || st.isDirectory()) return entry(name, st);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }));
    for (const item of batch) if (item) entries.push(item);
  }
  return Response.json({ entries }, { headers });
}

function parseRange(range: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!match || size === 0 || !(match[1] || match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end && start < size ? { start, end } : null;
}

async function read(file: string, request: Request, version: string | null) {
  if (!(await fs.lstat(file)).isFile()) throw new NotFound("not found");
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let streaming = false;
  try {
    const st = await handle.stat({ bigint: true });
    if (!st.isFile()) throw new NotFound("not found");
    const metadata = entry(path.basename(file), st);
    if (version !== null && version !== metadata.version) {
      return new Response(null, { status: 412, headers });
    }
    const range = request.headers.get("Range");
    const size = metadata.size;
    const span = range === null ? { start: 0, end: size - 1 } : parseRange(range, size);
    if (!span) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    const responseHeaders = new Headers({
      ...headers,
      "Accept-Ranges": "bytes",
      "Content-Length": String(span.end - span.start + 1),
      "Content-Type": "application/octet-stream",
      ETag: `"${metadata.version}"`,
    });
    if (range) responseHeaders.set("Content-Range", `bytes ${span.start}-${span.end}/${size}`);
    const init = { status: range ? 206 : 200, headers: responseHeaders };
    if (size === 0 || request.method === "HEAD") return new Response(null, init);
    const stream = handle.createReadStream({ ...span, autoClose: true });
    const body = Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }) as ReadableStream<Uint8Array>;
    streaming = true;
    return new Response(body, init);
  } finally {
    if (!streaming) await handle.close();
  }
}

export async function serveDosFile(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const relative = query.get("path") ?? "";
  try {
    switch (query.get("op")) {
      case "list":
        return await withDirectory(relative, false, list);
      case "stat": {
        const stat = async (file: string) => entry(path.basename(relative), await fs.lstat(file, { bigint: true }));
        const item = relative ? await withDosPath(relative, false, stat) : await stat(DOS_ROOT);
        return Response.json(item, { headers });
      }
      case "read":
        return await withDosPath(relative, false, (file) => read(file, request, query.get("version")));
      default:
        throw new InvalidPayload("expected list, stat or read");
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    if (["ENOENT", "ENOTDIR", "ELOOP", "EACCES", "EPERM", "ENAMETOOLONG"].includes(code)) {
      return new Response(null, { status: 404, headers });
    }
    const response = toErrorResponse(err);
    response.headers.set("Cache-Control", headers["Cache-Control"]);
    return response;
  }
}
