// Local disk I/O stays inside the dedicated VM worker. File objects are
// structured-cloned by the browser and never sent to the HTTP drive endpoint.
import { unpackImz } from "./imz.js";

const MAX_FLOPPY = 4 * 1024 * 1024;
const letters = new Map([[0, "A"], [1, "B"], [3, "D"]]);
const inserted = new Set();

function exportImage(vm, Machine, drive) {
  const size = vm.image_size(drive);
  if (drive > 1 || !size || size > MAX_FLOPPY) throw new Error("플로피 디스크를 먼저 넣어 주세요.");
  const data = new Uint8Array(size);
  const step = Machine.chunk_size();
  for (let offset = 0; offset < size; offset += step) {
    const chunk = vm.image_chunk(drive, offset / step);
    if (chunk) data.set(chunk.subarray(0, size - offset), offset);
  }
  return data;
}

export async function localMedia(vm, Machine, { action, drive, file }) {
  const letter = letters.get(drive);
  if (!letter) throw new Error("지원하지 않는 드라이브입니다.");
  if (action === "eject" || action === "export") {
    if (!inserted.has(drive)) throw new Error("드라이브가 비어 있습니다.");
    if (action === "export") return exportImage(vm, Machine, drive);
    vm.unmount(drive);
    inserted.delete(drive);
    return;
  }
  if (action !== "mount" || !(file instanceof File) || !file.size) {
    throw new Error("비어 있거나 잘못된 이미지입니다.");
  }
  let size = file.size;
  if (drive === 3) {
    if (!/\.iso$/i.test(file.name)) throw new Error("CD-ROM에는 ISO 파일을 선택해 주세요.");
    const reader = new FileReaderSync();
    // Keep only this file handle alive for this mount. The Rust disk backend
    // requests small ranges and releases the callback on replacement/eject.
    const read = (offset, length) => new Uint8Array(
      reader.readAsArrayBuffer(file.slice(offset, offset + length)),
    );
    vm.mount_local_iso(drive, file.name, size, read);
  } else {
    if (!/\.im[gz]$/i.test(file.name)) throw new Error("플로피에는 IMG 또는 IMZ 파일을 선택해 주세요.");
    if (size > MAX_FLOPPY) throw new Error("플로피 이미지가 너무 큽니다. 최대 4 MiB입니다.");
    const raw = new Uint8Array(await file.arrayBuffer());
    const image = /\.imz$/i.test(file.name) ? await unpackImz(raw) : raw;
    size = image.byteLength;
    if (!Machine.is_floppy_size(size)) throw new Error("지원하지 않는 플로피 디스크 용량입니다.");
    vm.begin_image(size, 0);
    vm.write_image(0, image);
    vm.mount_image(drive, file.name.replace(/\.imz$/i, ".img"), "floppy");
  }
  inserted.add(drive);
  return { drive: letter, name: file.name, size, readonly: drive === 3 };
}
