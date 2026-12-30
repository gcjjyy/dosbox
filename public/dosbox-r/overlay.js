// The private upper layer uses a newline-delimited deletion journal. Keep it
// out of the public API and out of host paths, including on a round trip.
const JOURNAL = ".rust-dos-deleted";

function check(path) {
  if (typeof path !== "string" || path.split("/").some(part =>
    !part || part.startsWith(".") || /[\\:\x00\r\n]/.test(part))) {
    throw new TypeError("Invalid drive-relative overlay path");
  }
  return path;
}

export function toUpper({ files = [], directories = [], deleted = [] } = {}) {
  const upper = directories.map(path => [check(path), null, null]);
  for (const { path, bytes, mtime } of files) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected Uint8Array");
    upper.push([check(path), bytes, mtime ?? Date.now()]);
  }
  if (deleted.length) {
    const names = deleted.map(check).join("\n") + "\n";
    upper.push([JOURNAL, new TextEncoder().encode(names), Date.now()]);
  }
  return upper;
}

export function fromUpper(entries) {
  const state = { files: [], directories: [], deleted: [] };
  for (const [path, bytes, mtime] of entries) {
    if (path === JOURNAL) {
      state.deleted = new TextDecoder().decode(bytes).split("\n").filter(Boolean).map(check);
    } else if (bytes === null) {
      state.directories.push(check(path));
    } else {
      state.files.push({ path: check(path), bytes, mtime });
    }
  }
  return state;
}
