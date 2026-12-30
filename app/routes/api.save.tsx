import type { Route } from "./+types/api.save";
import yauzl from "yauzl";
import { z } from "zod";
import { requireAdmin } from "../lib/auth.server";
import { assertSameOrigin } from "../lib/origin";
import { applyChanges, type WriteEntry } from "../lib/apply-changes";
import { validatePath } from "../lib/dos-paths";
import { toErrorResponse, InvalidPayload, PayloadTooLarge } from "../lib/errors";

const MAX_FILES = 2_000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const MANIFEST = ".dosbox-r.json";
const overlaySchema = z.object({
  deleted: z.array(z.string()),
  directories: z.array(z.string()),
});

// ZIPs contain only overlay files. Legacy saves have no manifest.
function unzipEntries(buf: Buffer): Promise<WriteEntry[]> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true, validateEntrySizes: true }, (err, zip) => {
      if (err || !zip) return reject(new InvalidPayload("invalid save archive"));
      const fail = (error: Error = new InvalidPayload("invalid save archive")) => {
        zip.close();
        reject(error);
      };
      const out: WriteEntry[] = [];
      let total = 0;
      zip.on("entry", (entry: yauzl.Entry) => {
        total += entry.uncompressedSize;
        if (entry.uncompressedSize > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES || zip.entryCount > MAX_FILES + 1) {
          return fail(new PayloadTooLarge("expanded save exceeds the upload limit"));
        }
        if (entry.fileName.endsWith("/")) {
          zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (rsErr, rs) => {
          if (rsErr || !rs) return fail();
          const chunks: Buffer[] = [];
          rs.on("data", (c) => chunks.push(c));
          rs.on("end", () => {
            out.push({ path: entry.fileName, bytes: Buffer.concat(chunks) });
            zip.readEntry();
          });
          rs.on("error", () => fail());
        });
      });
      zip.on("end", () => {
        zip.close();
        resolve(out);
      });
      zip.on("error", () => fail());
      zip.readEntry();
    });
  });
}

function parseOverlay(entries: WriteEntry[]) {
  const writes = entries.filter((e) => e.path !== MANIFEST);
  const metadata = entries.find((e) => e.path === MANIFEST);
  let overlay: z.infer<typeof overlaySchema> = { directories: [], deleted: [] };
  if (metadata) {
    if (entries.length !== writes.length + 1 || metadata.bytes.length > 1024 * 1024) {
      throw new InvalidPayload("invalid overlay metadata");
    }
    try {
      const json = new TextDecoder("utf-8", { fatal: true }).decode(metadata.bytes);
      overlay = overlaySchema.parse(JSON.parse(json));
    } catch {
      throw new InvalidPayload("invalid overlay metadata");
    }
  }

  const names = [...writes.map((w) => w.path), ...overlay.directories, ...overlay.deleted];
  if (names.length > MAX_FILES) throw new PayloadTooLarge("too many save entries");
  // A case-only rename could delete the destination on a case-insensitive volume.
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length) {
    throw new InvalidPayload("duplicate or case-conflicting save path");
  }
  for (const name of names) validatePath(name);
  return { writes, deletes: overlay.deleted, directories: overlay.directories };
}

export async function action({ request }: Route.ActionArgs) {
  try {
    assertSameOrigin(request);
    await requireAdmin(request);

    if (request.method !== "POST") return loader();
    const ct = request.headers.get("content-type")?.split(";")[0];
    if (ct !== "application/octet-stream" && ct !== "application/zip") {
      throw new InvalidPayload("expected application/octet-stream");
    }
    if (Number(request.headers.get("content-length")) > MAX_TOTAL_BYTES) {
      throw new PayloadTooLarge("save exceeds the upload limit");
    }
    const buf = Buffer.from(await request.arrayBuffer());
    if (buf.byteLength > MAX_TOTAL_BYTES) throw new PayloadTooLarge("save exceeds the upload limit");
    if (buf.byteLength === 0) return Response.json({ applied: [], failed: [] });
    const overlay = parseOverlay(await unzipEntries(buf));
    return Response.json(await applyChanges(overlay));
  } catch (err) {
    return toErrorResponse(err);
  }
}

export function loader() {
  return new Response("method not allowed", { status: 405, headers: { Allow: "POST" } });
}
