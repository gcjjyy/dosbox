import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";

const PATCH_SCRIPT = resolve("scripts/wasm/patch-loader.mjs");
const EMITTED_LOADER = resolve("public/wasm/dosbox0743.js");

const tempDirs: string[] = [];

function makeLoaderFixture(): string {
  return [
    "var Module=globalThis.Module;",
    "var SDL=globalThis.SDL;",
    "var document=globalThis.document;",
    "var listenOnce=(object,event,func)=>object.addEventListener(event,func,{once:true});",
    "var autoResumeAudioContext=(ctx,elements)=>{if(!elements){elements=[document,document.getElementById(\"canvas\")]}[\"keydown\",\"mousedown\",\"touchstart\"].forEach(event=>{elements.forEach(element=>{if(element){listenOnce(element,event,()=>{if(ctx.state===\"suspended\")ctx.resume()})}})})};",
    "var _SDL_OpenAudio=()=>{SDL.audio={bytesPerSample:4,channels:2,samples:2,paused:false,bufferingDelay:0,nextPlayTime:0,bufferDurationSecs:0};SDL.openAudioContext();if(!SDL.audioContext)throw\"Web Audio API is not available!\";autoResumeAudioContext(SDL.audioContext);SDL.audio.pushAudio=(ptr,sizeBytes)=>{var sizeSamples=sizeBytes/SDL.audio.bytesPerSample;var sizeSamplesPerChannel=sizeSamples/SDL.audio.channels;if(sizeSamplesPerChannel!=SDL.audio.samples){throw\"Received mismatching audio buffer size!\"}var source=SDL.audioContext[\"createBufferSource\"]();return source}};",
    "globalThis.openAudio=_SDL_OpenAudio;",
  ].join("");
}

function patchFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "dosbox-loader-patch-"));
  tempDirs.push(dir);
  const loader = join(dir, "loader.js");
  writeFileSync(loader, makeLoaderFixture());

  const first = spawnSync(process.execPath, [PATCH_SCRIPT, loader], { encoding: "utf8" });
  expect(first.status, first.stderr).toBe(0);
  const patched = readFileSync(loader, "utf8");

  const second = spawnSync(process.execPath, [PATCH_SCRIPT, loader], { encoding: "utf8" });
  expect(second.status, second.stderr).toBe(0);
  expect(readFileSync(loader, "utf8")).toBe(patched);
  return patched;
}

function listenerRegistrations(patched: string, customAudio: boolean): string[] {
  const registrations: string[] = [];
  const canvas = {
    addEventListener: (event: string) => registrations.push(`canvas:${event}`),
  };
  const document = {
    addEventListener: (event: string) => registrations.push(`document:${event}`),
    getElementById: () => canvas,
  };
  const audioContext = {
    state: "suspended",
    resume: () => undefined,
  };
  const context = {
    Module: customAudio ? { onAudio: () => undefined } : {},
    SDL: {
      audioContext,
      openAudioContext: () => undefined,
    },
    document,
  };

  runInNewContext(`${patched};openAudio();`, context);
  return registrations;
}

function exposedSDL(patched: string): { moduleSDL: unknown; runtimeSDL: unknown } {
  const runtimeSDL = {
    audioContext: { state: "suspended", resume: () => undefined },
    openAudioContext: () => undefined,
  };
  const context = {
    Module: { onAudio: () => undefined } as { onAudio: () => undefined; SDL?: unknown },
    SDL: runtimeSDL,
    document: {
      addEventListener: () => undefined,
      getElementById: () => null,
    },
  };

  runInNewContext(patched, context);
  return { moduleSDL: context.Module.SDL, runtimeSDL };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true });
});

describe("DOSBox loader patch", () => {
  it("exposes the closure-local SDL object on the returned module contract", () => {
    const { moduleSDL, runtimeSDL } = exposedSDL(patchFixture());

    expect(moduleSDL).toBe(runtimeSDL);
  });

  it("suppresses SDL auto-resume listeners only when custom audio is installed", () => {
    const patched = patchFixture();

    expect(listenerRegistrations(patched, true)).toEqual([]);
    expect(listenerRegistrations(patched, false)).toEqual([
      "document:keydown",
      "canvas:keydown",
      "document:mousedown",
      "canvas:mousedown",
      "document:touchstart",
      "canvas:touchstart",
    ]);
  });

  it("commits an emitted runtime with the custom-audio guard", () => {
    const emitted = readFileSync(EMITTED_LOADER, "utf8");
    const guardedCall = 'if(!Module["onAudio"])autoResumeAudioContext(SDL.audioContext)';
    const exposedSDLContract = 'Module["SDL"]=SDL;var _SDL_OpenAudio=';

    expect(emitted.split(guardedCall)).toHaveLength(2);
    expect(emitted.split("autoResumeAudioContext(SDL.audioContext)")).toHaveLength(2);
    expect(emitted.split(exposedSDLContract)).toHaveLength(2);
  });
});
