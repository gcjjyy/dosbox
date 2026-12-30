import yauzl from "yauzl";
import {
  AccountError, accountResponse, checkRevision, invalid, readBody, readSave, SAVE_LIMIT, writeSave,
} from "../lib/accounts.server";

// Inspect ZIP metadata without expanding user-controlled blobs on the server.
// These private saves are never extracted into the shared DOS drive.
async function checkArchive(bytes: Buffer) {
  if (!bytes.length) return;
  await new Promise<void>((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(invalid());
      const fail = () => { zip.close(); reject(invalid()); };
      let total = 0;
      zip.on("error", fail);
      zip.on("entry", (entry: yauzl.Entry) => {
        total += entry.uncompressedSize;
        if (entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod) ||
            total > 256 * 1024 * 1024 || entry.relativeOffsetOfLocalHeader + 30 + entry.compressedSize > bytes.length) {
          return fail();
        }
        zip.readEntry();
      });
      zip.on("end", () => { zip.close(); resolve(); });
      if (!zip.entryCount || zip.entryCount > 10000) return fail();
      zip.readEntry();
    });
  });
}

export function loader({ request }: { request: Request }) {
  return accountResponse(request, ["GET"], () => {
    const { bytes, tag, user } = readSave(request);
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Dosbox-Account": encodeURIComponent(user),
        ETag: tag,
      },
    });
  });
}

let uploading = 0;
export function action({ request }: { request: Request }) {
  return accountResponse(request, ["PUT", "DELETE"], async () => {
    checkRevision(request);
    if (uploading >= 4) throw new AccountError(429, "rate_limited", "잠시 후 다시 시도해 주세요.");
    uploading++;
    try {
      if (request.method === "PUT" && request.headers.get("content-type") !== "application/octet-stream") {
        throw invalid();
      }
      const bytes = await readBody(request, request.method === "PUT" ? SAVE_LIMIT : 0);
      await checkArchive(bytes);
      const tag = writeSave(request, bytes);
      return new Response(null, { status: 204, headers: { ETag: tag } });
    } finally { uploading--; }
  });
}
