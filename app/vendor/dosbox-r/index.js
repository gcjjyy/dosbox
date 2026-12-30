export { attachControls, parseMapper } from "./controls.js";

const letter = drive => String.fromCharCode(65 + drive);
function driveNumber(name) {
  if (!/^[C-Y]$/i.test(name)) throw new TypeError("Expected a hard drive letter C through Y");
  return name.toUpperCase().charCodeAt(0) - 65;
}

export class DosboxR {
  #options;
  #worker;
  #context;
  #initialAspect;
  #initialFilter;
  #audioNode;
  #start;
  #pending = new Map();
  #sequence = 0;
  #mounted = new Set();

  constructor(options) {
    this.#options = options;
    this.#context = options.canvas.getContext("2d", { alpha: false });
    if (!this.#context) throw new Error("Canvas 2D unavailable");
  }

  async start() {
    if (this.#worker) throw new Error("VM already started");
    const o = this.#options;
    const drives = Object.entries(o.drives).map(([name, source]) => {
      const drive = driveNumber(name);
      return { drive, label: source.label ?? "DRIVE_" + letter(drive),
        url: new URL(source.url, document.baseURI).href, readonly: !!source.readonly,
        overlay: source.overlay ?? {} };
    });
    this.#mounted = new Set(drives.map(d => d.drive));
    if (this.#mounted.size !== drives.length || !this.#mounted.has(2)) {
      throw new Error("Expected unique drive letters including C");
    }
    const base = import.meta.url;
    const url = o.workerUrl ?? new URL("./worker.js", base);
    const worker = this.#worker = new Worker(url, { type: "module", name: "DOSBox-R" });
    worker.onerror = e => this.#fail(new Error(e.message || "DOSBox-R worker failed"));
    worker.onmessage = ({ data }) => {
      if (worker !== this.#worker) return;
      switch (data.type) {
        case "aspect": {
          const [width, height] = data.aspect.split(":").map(Number);
          const ratio = data.aspect === "none" ? null : width / height;
          if (o.canvas.style) {
            this.#initialAspect ??= o.canvas.style.aspectRatio;
            o.canvas.style.aspectRatio = ratio ? width + " / " + height : "auto";
          }
          o.onAspect?.(ratio);
          break;
        }
        case "filter":
          if (o.canvas.style) {
            this.#initialFilter ??= o.canvas.style.imageRendering;
            o.canvas.style.imageRendering = data.filter === "linear" ? "auto" : "pixelated";
          }
          break;
        case "ready":
          this.#start.resolve(data.warnings);
          this.#start = undefined;
          break;
        case "frame": {
          const { canvas } = o;
          const { width, height, pixels } = data;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          this.#context.putImageData(new ImageData(pixels, width, height), 0, 0);
          worker.postMessage({ type: "rendered" });
          o.onFrame?.(width, height);
          break;
        }
        case "setup": o.onSettings?.(data.open); break;
        case "config": o.onConfigSaved?.(data.text); break;
        case "pick": o.onMediaRequest?.(data.drive < 0 ? null : letter(data.drive)); break;
        case "audio": o.onAudio?.(data.samples); break;
        case "changed": o.onChange?.(letter(data.drive)); break;
        case "media":
        case "snapshot":
          if (data.error) this.#pending.get(data.id)?.reject(new Error(data.error));
          else this.#pending.get(data.id)?.resolve(data.state);
          this.#pending.delete(data.id);
          break;
        case "exit": o.onExit?.(); break;
        case "ioerror": o.onIOError?.(new Error(data.message), data.status); break;
        case "error": this.#fail(new Error(data.message)); break;
      }
    };
    return new Promise((resolve, reject) => {
      this.#start = { resolve, reject };
      try {
        worker.postMessage({ type: "boot", drives, config: o.config ?? "[emulator]\ncycles=10000\n",
          commands: o.commands ?? [], refreshMs: o.refreshMs ?? 5000, trackChanges: !!o.onChange, trackAudio: !!o.onAudio });
      } catch (error) { this.#fail(error); }
    });
  }

  #fail(error) {
    const starting = !!this.#start;
    this.destroy(error);
    if (!starting) this.#options.onError?.(error);
  }

  connectAudio(node) {
    if (node === this.#audioNode) return;
    this.#audioNode?.port.postMessage({ type: "reset" });
    this.#audioNode = undefined;
    if (!node) {
      this.#worker?.postMessage({ type: "audioPort", port: null });
      return;
    }
    if (!this.#worker) throw new Error("VM not running");
    const { port1, port2 } = new MessageChannel();
    node.port.postMessage({ type: "connect", port: port1 }, [port1]);
    this.#worker.postMessage({ type: "audioPort", port: port2 }, [port2]);
    this.#audioNode = node;
  }

  gamepad(slot, connected, axes, buttons) {
    if (slot !== 0 && slot !== 1) throw new RangeError("Expected controller slot 0 or 1");
    if (!(axes instanceof Float32Array)) throw new TypeError("Expected Float32Array axes");
    this.#worker?.postMessage({ type: "gamepad", slot, connected, axes, buttons });
  }
  key(code, down, key = "", altGraph = false) { this.#worker?.postMessage({ type: "key", code, down, key, altGraph }); }
  move(x, y) { this.#worker?.postMessage({ type: "move", x, y }); }
  relative(x, y) { this.#worker?.postMessage({ type: "relative", x, y }); }
  button(button, down) { this.#worker?.postMessage({ type: "button", button, down }); }
  releaseInput() { this.#worker?.postMessage({ type: "release" }); }
  pause(paused) { this.#worker?.postMessage({ type: "pause", paused }); }
  setCycles(value) { this.#worker?.postMessage({ type: "cycles", value }); }
  toggleSettings() { this.#worker?.postMessage({ type: "setup" }); }
  toggleStats() { this.#worker?.postMessage({ type: "stats" }); }
  settingsWheel(notches) { this.#worker?.postMessage({ type: "wheel", notches }); }
  setBoxDrawing(enabled) { this.#worker?.postMessage({ type: "boxes", enabled: !!enabled }); }
  setCodePage(value) {
    if (value !== 437 && value !== 949) throw new RangeError("Expected CP437 or CP949");
    this.#worker?.postMessage({ type: "page", value });
  }
  textLines() { return this.#request({ type: "lines" }); }
  screenshot() { return this.#request({ type: "screenshot" }); }
  fastForward(enabled) { this.#worker?.postMessage({ type: "turbo", enabled }); }
  typeText(value) { this.#worker?.postMessage({ type: "text", value }); }
  refresh(name = "C") { this.#worker?.postMessage({ type: "refresh", drive: driveNumber(name) }); }

  async #request(message) {
    if (!this.#worker || this.#start) throw new Error("Drive unavailable");
    return new Promise((resolve, reject) => {
      const id = ++this.#sequence;
      this.#pending.set(id, { resolve, reject });
      try { this.#worker.postMessage({ ...message, id }); }
      catch (error) { this.#pending.delete(id); reject(error); }
    });
  }

  async snapshot(name = "C") {
    const drive = driveNumber(name);
    if (!this.#mounted.has(drive)) throw new Error("Drive unavailable");
    return this.#request({ type: "snapshot", drive });
  }

  async #media(action, name, file) {
    if (!/^[ABD]$/i.test(name)) throw new Error("Select floppy A or B, or CD-ROM D");
    const drive = name.toUpperCase().charCodeAt(0) - 65;
    if (this.#mounted.has(drive)) throw new Error("Drive in use by a remote folder");
    return this.#request({ type: "media", action, drive, file });
  }

  mountMedia(name, file) { return this.#media("mount", name, file); }
  ejectMedia(name) { return this.#media("eject", name); }
  exportFloppy(name) { return this.#media("export", name); }

  destroy(error = new Error("VM stopped")) {
    if (this.#initialAspect !== undefined) {
      this.#options.canvas.style.aspectRatio = this.#initialAspect;
      this.#initialAspect = undefined;
    }
    if (this.#initialFilter !== undefined) {
      this.#options.canvas.style.imageRendering = this.#initialFilter;
      this.#initialFilter = undefined;
    }
    if (this.#audioNode) this.connectAudio(null);
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#start?.reject(error);
    this.#start = undefined;
    for (const task of this.#pending.values()) task.reject(error);
    this.#pending.clear();
  }
}
