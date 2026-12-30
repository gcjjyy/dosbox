import { expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { readOverlay, writeOverlay } from "./dos-overlay";

it("restores legacy user saves", () => {
  const bytes = Uint8Array.of(0, 255, 23);
  const save = zipSync({ "GAME/SAVE.DAT": bytes });
  expect(readOverlay(save)).toEqual({ files: [{path:"GAME/SAVE.DAT",bytes}], directories:[], deleted:[] });
});
it("round trips changes, deletions and empty folders without reading any base files", () => {
  const state = { files: [{path:"새폴더/TEST.BAT",bytes:strToU8("echo OK")}], directories:["EMPTY"], deleted:["A.TXT"] };
  expect(readOverlay(writeOverlay(state))).toEqual(state);
  expect(writeOverlay(readOverlay(null))).toBeNull();
});
it("rejects invalid journal paths", () => {
  const manifest = JSON.stringify({ deleted: ["../NO"], directories: [] });
  expect(() => readOverlay(zipSync({ ".dosbox-r.json": strToU8(manifest) }))).toThrow();
});
it("keeps DOS modification times across reloads", () => {
  const file = { path: "GAME/TEST.DAT", bytes: strToU8("test"), mtime: 1_700_000_000_000 };
  const save = writeOverlay({ files: [file], deleted: [], directories: [] });
  expect(readOverlay(save).files).toEqual([file]);
});
it("checks the restore size budget including metadata before compression", () => {
  const bytes = new Uint8Array(1024 * 1024);
  const files = Array.from({ length: 256 }, (_, i) => ({ path: i + ".DAT", bytes }));
  expect(() => writeOverlay({ files, deleted: ["OLD"], directories: [] })).toThrow(/크기/);
});
