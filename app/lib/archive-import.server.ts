import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import yauzl from "yauzl";
import { DOS_FOLDER_PATTERN, MAX_ARCHIVE_BYTES, type ArchiveImportResult, type DosFolder } from "./archive-upload";
import { rebuildBundle } from "./bundle";
import { DOS_ROOT, IMPORT_STAGING_PREFIX } from "./dos-paths";
import { Conflict, FolderExists, InvalidPayload, NotFound, PayloadTooLarge } from "./errors";

const MAX_ENTRIES = 5_000;
const MAX_EXTRACTED_BYTES = 256 * 1024 * 1024;

const UPLOAD_MARKER = ".dosbox-uploaded";
let mutating = false;

async function saveArchive(body: ReadableStream<Uint8Array>, filename: string) {
  let bytes = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > MAX_ARCHIVE_BYTES) {
        callback(new PayloadTooLarge("ZIP exceeds the upload limit"));
      } else {
        callback(null, chunk);
      }
    },
  });
  await pipeline(
    Readable.fromWeb(body as NodeReadableStream<Uint8Array>),
    limit,
    createWriteStream(filename, { flags: "wx" }),
  );
}

function invalidZip() {
  return new InvalidPayload("ZIP을 읽을 수 없습니다. 파일이 손상되었거나 암호로 보호되어 있는지 확인해 주세요.");
}

async function extractArchive(filename: string, root: string): Promise<number> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.open(filename, { lazyEntries: true, validateEntrySizes: true }, (error, archive) => {
      if (error) reject(invalidZip());
      else resolve(archive);
    });
  });
  let bytes = 0;
  let entries = 0;
  let files = 0;
  const names = new Map<string, string>();
  try {
    await new Promise<void>((resolve, reject) => {
      zip.on("error", () => reject(invalidZip()));
      zip.on("end", resolve);
      zip.on("entry", async (entry: yauzl.Entry) => {
        try {
          entries++;
          bytes += entry.uncompressedSize;
          if (entries > MAX_ENTRIES || bytes > MAX_EXTRACTED_BYTES) {
            throw new PayloadTooLarge("Expanded ZIP exceeds the entry or size limit");
          }

          const isDirectory = entry.fileName.endsWith("/");
          const parts = entry.fileName.replace(/\/$/, "").split("/");
          if (parts.some((part) => !part || part === "." || part === ".." || /[\\:\x00-\x1f\x7f]/.test(part))) {
            throw new InvalidPayload("ZIP에 사용할 수 없는 경로가 있습니다.");
          }
          const unixType = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (unixType && unixType !== 0o100000 && unixType !== 0o040000) {
            throw new InvalidPayload("ZIP에 링크 또는 특수 파일이 포함되어 있습니다.");
          }
          // The public bundle excludes dotfiles. Ignore archive metadata too.
          if (!parts.some((part) => part.startsWith(".") || part === "__MACOSX")) {
            let relative = "";
            for (const part of parts) {
              relative = path.join(relative, part);
              const key = relative.toUpperCase();
              const previous = names.get(key);
              if (previous && previous !== relative) {
                throw new InvalidPayload("ZIP에 대소문자만 다른 경로가 있습니다.");
              }
              names.set(key, relative);
            }

            const dest = path.join(root, relative);
            if (isDirectory) {
              await fs.mkdir(dest, { recursive: true });
            } else {
              await fs.mkdir(path.dirname(dest), { recursive: true });
              const stream = await new Promise<NodeJS.ReadableStream>((resolveStream, rejectStream) => {
                zip.openReadStream(entry, (error, source) => {
                  if (error) rejectStream(invalidZip());
                  else resolveStream(source);
                });
              });
              await pipeline(stream, createWriteStream(dest, { flags: "wx" }));
              files++;
            }
          }
          zip.readEntry();
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "EEXIST" || code === "EISDIR" || code === "ENOTDIR") {
            reject(new InvalidPayload("ZIP에 중복되거나 충돌하는 경로가 있습니다."));
          } else if (error instanceof InvalidPayload || error instanceof PayloadTooLarge || (error as NodeJS.ErrnoException).path) {
            reject(error);
          } else {
            reject(invalidZip());
          }
        }
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
  if (files === 0) throw new InvalidPayload("ZIP에 등록할 파일이 없습니다.");
  return files;
}

function normalizeFolder(folderInput: string) {
  const folder = folderInput.trim().toUpperCase();
  if (!DOS_FOLDER_PATTERN.test(folder) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(folder)) {
    throw new InvalidPayload("폴더 이름은 영문, 숫자, 하이픈, 밑줄로 1~8자까지 입력해 주세요.");
  }
  return folder;
}

async function wasUploaded(folder: string) {
  try {
    return (await fs.lstat(path.join(DOS_ROOT, folder, UPLOAD_MARKER))).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function visibleDosFolderNames() {
  const entries = await fs.readdir(DOS_ROOT, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map(({ name }) => name);
}

export async function listDosFolders(): Promise<DosFolder[]> {
  const names = await visibleDosFolderNames();
  return Promise.all(names.sort().map(async (name) => ({ name, uploaded: await wasUploaded(name) })));
}

interface ArchiveStage { directory: string; preserveBackup: boolean; }

async function withArchiveMutation<T>(task: () => Promise<T>): Promise<T> {
  if (mutating) throw new Conflict("다른 폴더 작업이 진행 중입니다. 잠시 후 다시 시도해 주세요.");
  mutating = true;
  try {
    return await task();
  } finally {
    mutating = false;
  }
}

async function withArchiveStage<T>(task: (stage: ArchiveStage) => Promise<T>): Promise<T> {
  const directory = await fs.mkdtemp(path.join(DOS_ROOT, IMPORT_STAGING_PREFIX));
  const stage = { directory, preserveBackup: false };
  try {
    return await task(stage);
  } finally {
    if (!stage.preserveBackup) {
      await fs.rm(directory, { recursive: true, force: true }).catch((error) => {
        console.error("[archive] failed to clean up staging directory:", error);
      });
    }
  }
}

async function publishFolder(stage: ArchiveStage, dest: string, existing: boolean, source?: string) {
  const backup = path.join(stage.directory, "previous");
  let backedUp = false;
  let installed = false;
  try {
    if (existing) {
      await fs.rename(dest, backup);
      backedUp = true;
    }
    if (source) {
      await fs.rename(source, dest);
      installed = true;
    }
    await rebuildBundle({ afterCurrent: true });
  } catch (error) {
    try {
      if (source && installed) await fs.rename(dest, source);
      if (backedUp) await fs.rename(backup, dest);
    } catch (rollbackError) {
      stage.preserveBackup = true;
      console.error("[archive] failed to restore folder from staging:", stage.directory, rollbackError);
    }
    throw error;
  }
}

async function findFolder(folder: string) {
  const entries = await fs.readdir(DOS_ROOT, { withFileTypes: true });
  return entries.find((entry) => entry.name.toUpperCase() === folder);
}

export async function importArchive(request: Request, folderInput: string, replace: boolean): Promise<ArchiveImportResult> {
  const folder = normalizeFolder(folderInput);
  const body = request.body;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/zip" || !body) {
    throw new InvalidPayload("ZIP 파일을 선택해 주세요.");
  }
  if (Number(request.headers.get("content-length")) > MAX_ARCHIVE_BYTES) {
    throw new PayloadTooLarge("ZIP exceeds the upload limit");
  }

  return withArchiveMutation(async () => {
    const existing = await findFolder(folder);
    if (existing) {
      if (!existing.isDirectory() || !await wasUploaded(existing.name)) {
        throw new Conflict(`C:\\${folder}에 기존 DOS 파일이나 폴더가 있습니다. 다른 이름을 입력해 주세요.`);
      }
      if (!replace) throw new FolderExists(`C:\\${folder} 폴더가 이미 등록되어 있습니다.`);
    } else if (replace) {
      throw new NotFound("업데이트할 폴더를 찾을 수 없습니다.");
    }

    return withArchiveStage(async (stage) => {
      const archive = path.join(stage.directory, "upload.zip");
      const extracted = path.join(stage.directory, "files");
      await saveArchive(body, archive);
      await fs.mkdir(extracted);
      const files = await extractArchive(archive, extracted);

      const topLevel = await fs.readdir(extracted, { withFileTypes: true });
      const outerFolder = topLevel.length === 1 && topLevel[0]?.isDirectory() ? topLevel[0] : undefined;
      const source = outerFolder ? path.join(extracted, outerFolder.name) : extracted;
      await fs.writeFile(path.join(source, UPLOAD_MARKER), "", { flag: "wx" });
      await publishFolder(stage, path.join(DOS_ROOT, existing?.name ?? folder), Boolean(existing), source);
      return { folder, files };
    });
  });
}

export async function deleteDosFolder(folder: string): Promise<void> {
  return withArchiveMutation(async () => {
    const names = await visibleDosFolderNames();
    if (!names.includes(folder)) {
      throw new NotFound("삭제할 DOS 폴더를 찾을 수 없습니다.");
    }
    await withArchiveStage((stage) => publishFolder(stage, path.join(DOS_ROOT, folder), true));
  });
}
