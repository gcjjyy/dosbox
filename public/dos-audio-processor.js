// 44.1 kHz stereo from the VM, consumed on the audio rendering thread.
// A single fractional source position spans all incoming packets, even
// when the device clock runs at 48 or 96 kHz. No per-packet rounding.
const RATE = 44100;
const SIZE = 16384;
const MASK = SIZE - 1;
const RAMP = 96; // about 2 ms at a stream boundary or mixer cut

class DosAudioProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "volume", defaultValue: 1, minValue: 0, maxValue: 1 }];
  }

  constructor() {
    super();
    this.pcm = new Float32Array(SIZE * 2);
    this.step = RATE / sampleRate;
    this.source = null;
    this.port.onmessage = ({ data }) => {
      if (data.type === "reset") this.bind(null);
      if (data.type === "connect") this.bind(data.port);
    };
  }

  bind(source) {
    this.source?.close();
    this.source = source;
    this.position = this.written = this.reported = this.gain = 0;
    this.splice = false;
    this.overlap = 0;
    if (source) source.onmessage = ({ data }) => {
      if (source !== this.source) return;
      if (data === "splice") {
        this.splice = true;
        return;
      }
      const count = data.length / 2;
      // Blend a late packet into the unplayed tail only when the VM
      // discarded samples. The worker still counts both source ranges.
      const blend = this.splice ? Math.min(RAMP, count, this.written - Math.ceil(this.position)) : 0;
      this.splice = false;
      this.overlap += blend;
      const start = this.written - blend;
      this.written = start + count;
      // With normal flow control the mixer stays under 150 ms. Bound
      // latency if a device is suspended while messages are in flight.
      if (this.written - this.position > SIZE) {
        this.position = this.written - RATE / 10;
        this.gain = 0;
      }
      for (let i = Math.max(0, count - SIZE); i < count; i++) {
        const offset = ((start + i) & MASK) * 2;
        if (i < blend) {
          const t = (i + 1) / (blend + 1);
          this.pcm[offset] += (data[i * 2] - this.pcm[offset]) * t;
          this.pcm[offset + 1] += (data[i * 2 + 1] - this.pcm[offset + 1]) * t;
        } else {
          this.pcm[offset] = data[i * 2];
          this.pcm[offset + 1] = data[i * 2 + 1];
        }
      }
    };
  }

  process(_inputs, outputs, { volume }) {
    const output = outputs[0];
    if (!this.source || !output?.length || this.position >= this.written) return true;
    const left = output[0], right = output[1];
    let pos = this.position;
    for (let i = 0; i < left.length && pos < this.written; i++, pos += this.step) {
      const frame = Math.floor(pos), frac = pos - frame;
      const a = (frame & MASK) * 2;
      const b = frame + 1 < this.written ? ((frame + 1) & MASK) * 2 : a;
      // A dry queue starts with mixer and device padding. Save the ramp
      // for the first actual sound, including after unlocking the device.
      if (!this.gain && !(this.pcm[a] || this.pcm[a + 1] || this.pcm[b] || this.pcm[b + 1])) continue;
      const gain = this.gain = Math.min(1, this.gain + this.step / RAMP, (this.written - pos) / RAMP);
      const level = gain * (volume.length === 1 ? volume[0] : volume[i]);
      const l = (this.pcm[a] + (this.pcm[b] - this.pcm[a]) * frac) * level;
      const r = (this.pcm[a + 1] + (this.pcm[b + 1] - this.pcm[a + 1]) * frac) * level;
      left[i] = right ? l : (l + r) * 0.5;
      if (right) right[i] = r;
    }
    // Web Audio clears every output block before calling process().
    if (pos >= this.written) {
      pos = this.written;
      this.gain = 0;
    }
    this.position = pos;
    const played = Math.floor(pos) + this.overlap;
    if (played - this.reported >= 220 || pos === this.written) {
      this.source.postMessage(played);
      this.reported = played;
    }
    return true;
  }
}

registerProcessor("dos-audio-processor", DosAudioProcessor);
