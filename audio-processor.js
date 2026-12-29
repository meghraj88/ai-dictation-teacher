/**
 * AudioWorklet Processors for AI Dictation Teacher (Full-Duplex)
 *
 * Registers two processors on the Web Audio rendering thread:
 * 1. "audio-capture-processor"  - Captures mic audio, downsamples to 16kHz mono,
 *    converts Float32 -> 16-bit signed PCM (Little-Endian), and posts ~32ms chunks.
 * 2. "pcm-playback-processor" - Lock-free style ring-buffer queue for 24kHz PCM
 *    playback with linear resampling (for Android/Bluetooth native sample rates)
 *    and instant zero-latency flush on barge-in interruption.
 */

class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    // 512 samples @ 16kHz = 32ms chunks (within Gemini Live 20-40ms best practice)
    this.chunkSize = 512;
    this.outputBuffer = new Float32Array(this.chunkSize);
    this.outputIndex = 0;

    // Resampling state when device AudioContext runs above 16kHz (e.g. 44.1kHz / 48kHz)
    this.resamplePhase = 0;
    this.prevSample = 0;
    this.isMuted = false;

    this.port.onmessage = (event) => {
      if (event.data && typeof event.data.muted === "boolean") {
        this.isMuted = event.data.muted;
      }
    };
  }

  flushChunk() {
    const pcmBytes = new ArrayBuffer(this.chunkSize * 2);
    const view = new DataView(pcmBytes);
    let sumSq = 0;

    for (let i = 0; i < this.chunkSize; i++) {
      const clamped = Math.max(-1, Math.min(1, this.outputBuffer[i]));
      sumSq += clamped * clamped;
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(i * 2, int16, true); // Explicit Little-Endian
    }

    const rms = Math.sqrt(sumSq / this.chunkSize);
    this.port.postMessage(
      {
        type: "audio",
        pcmBuffer: pcmBytes,
        rms,
      },
      [pcmBytes]
    );
    this.outputIndex = 0;
  }

  pushTargetSample(sample) {
    this.outputBuffer[this.outputIndex++] = this.isMuted ? 0 : sample;
    if (this.outputIndex >= this.chunkSize) {
      this.flushChunk();
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    // `sampleRate` is global in AudioWorkletGlobalScope
    if (sampleRate === this.targetSampleRate) {
      for (let i = 0; i < channel.length; i++) {
        this.pushTargetSample(channel[i]);
      }
      return true;
    }

    // Downsample from native AudioContext rate (e.g., 48000Hz / 44100Hz) to 16000Hz
    const step = sampleRate / this.targetSampleRate;
    let pos = this.resamplePhase;

    while (pos < channel.length) {
      const startIdx = Math.max(0, Math.floor(pos));
      const endIdx = Math.min(channel.length, Math.ceil(pos + step));
      let sum = 0;
      let count = 0;
      for (let j = startIdx; j < endIdx; j++) {
        sum += channel[j];
        count++;
      }
      const sample = count > 0 ? sum / count : this.prevSample;
      this.pushTargetSample(sample);
      pos += step;
    }

    this.prevSample = channel[channel.length - 1];
    this.resamplePhase = pos - channel.length;
    return true;
  }
}

class PCMPlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sourceSampleRate = 24000; // Gemini Live outputs 24kHz PCM16 LE
    // Ring buffer holds up to 45 seconds of 24kHz mono Float32 samples
    this.capacity = 24000 * 45;
    this.ringBuffer = new Float32Array(this.capacity);
    this.writePos = 0;
    this.readPos = 0;
    this.available = 0;

    // Playback resampling fractional cursor when output context != 24kHz
    this.fracPos = 0;
    this.lastPlayedSample = 0;

    // Jitter pre-buffer (~80ms @ 24kHz = 1920 samples) prevents choppy packet-gap stuttering
    this.prebufferThreshold = 1920;
    this.isBuffering = true;

    // Telemetry throttling for UI visualizer (~20fps)
    this.framesSinceReport = 0;
    this.rmsAccum = 0;
    this.rmsCount = 0;
    this.wasPlaying = false;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (msg === "interrupt" || (msg && msg.type === "interrupt")) {
        this.clearBuffer();
        return;
      }
      if (msg === "drain" || (msg && msg.type === "drain")) {
        if (this.available > 0) {
          this.isBuffering = false;
        }
        return;
      }

      if (msg instanceof Float32Array || ArrayBuffer.isView(msg)) {
        this.enqueueSamples(
          msg instanceof Float32Array ? msg : new Float32Array(msg.buffer)
        );
      } else if (msg && msg.type === "pcm" && msg.samples) {
        const samples =
          msg.samples instanceof Float32Array
            ? msg.samples
            : new Float32Array(msg.samples);
        this.enqueueSamples(samples);
      }
    };
  }

  clearBuffer() {
    this.writePos = 0;
    this.readPos = 0;
    this.available = 0;
    this.fracPos = 0;
    this.lastPlayedSample = 0;
    this.isBuffering = true;
    if (this.wasPlaying) {
      this.wasPlaying = false;
      this.port.postMessage({ type: "playback-state", playing: false, rms: 0 });
    }
  }

  enqueueSamples(samples) {
    const len = samples.length;
    if (len === 0) return;

    // If buffer would overflow, advance readPos to drop oldest samples safely
    if (len >= this.capacity) {
      const offset = len - this.capacity;
      for (let i = 0; i < this.capacity; i++) {
        this.ringBuffer[i] = samples[offset + i];
      }
      this.readPos = 0;
      this.writePos = 0;
      this.available = this.capacity;
      return;
    }

    const overflow = this.available + len - this.capacity;
    if (overflow > 0) {
      this.readPos = (this.readPos + overflow) % this.capacity;
      this.available -= overflow;
    }

    const firstPart = Math.min(len, this.capacity - this.writePos);
    this.ringBuffer.set(samples.subarray(0, firstPart), this.writePos);
    if (firstPart < len) {
      this.ringBuffer.set(samples.subarray(firstPart), 0);
    }
    this.writePos = (this.writePos + len) % this.capacity;
    this.available += len;

    if (this.isBuffering && this.available >= this.prebufferThreshold) {
      this.isBuffering = false;
    }
  }

  peekSample(offset) {
    if (offset >= this.available) {
      return this.lastPlayedSample;
    }
    return this.ringBuffer[(this.readPos + offset) % this.capacity];
  }

  advanceRead(count) {
    const actual = Math.min(count, this.available);
    if (actual <= 0) return;
    this.lastPlayedSample = this.ringBuffer[(this.readPos + actual - 1) % this.capacity];
    this.readPos = (this.readPos + actual) % this.capacity;
    this.available -= actual;
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const channel = output[0];
    const len = channel.length;

    if (this.available === 0) {
      this.isBuffering = true;
    }

    const isPlayingNow = !this.isBuffering && this.available > 0;

    if (!isPlayingNow) {
      channel.fill(0);
      if (this.wasPlaying) {
        this.wasPlaying = false;
        this.port.postMessage({ type: "playback-state", playing: false, rms: 0 });
      }
      return true;
    }

    let sumSq = 0;

    if (sampleRate === this.sourceSampleRate) {
      const toCopy = Math.min(len, this.available);
      for (let i = 0; i < toCopy; i++) {
        const s = this.ringBuffer[(this.readPos + i) % this.capacity];
        channel[i] = s;
        sumSq += s * s;
      }
      this.advanceRead(toCopy);
      for (let i = toCopy; i < len; i++) {
        channel[i] = 0;
      }
    } else {
      // Resample 24kHz -> output AudioContext sampleRate (e.g. 44.1kHz / 48kHz on Bluetooth)
      const step = this.sourceSampleRate / sampleRate;
      let i = 0;
      while (i < len && this.available > 0) {
        const idx0 = Math.floor(this.fracPos);
        if (idx0 >= this.available) {
          this.advanceRead(this.available);
          this.fracPos = 0;
          break;
        }
        const frac = this.fracPos - idx0;
        const s0 = this.peekSample(idx0);
        const s1 = this.peekSample(idx0 + 1);
        const sample = s0 + (s1 - s0) * frac;
        channel[i++] = sample;
        sumSq += sample * sample;

        this.fracPos += step;
        if (this.fracPos >= 1) {
          const advance = Math.floor(this.fracPos);
          this.advanceRead(advance);
          this.fracPos -= advance;
        }
      }
      while (i < len) {
        channel[i++] = 0;
      }
    }

    // Copy mono signal to any secondary output channels (e.g. stereo speakers/headsets)
    for (let ch = 1; ch < output.length; ch++) {
      output[ch].set(channel);
    }

    this.rmsAccum += sumSq;
    this.rmsCount += len;
    this.framesSinceReport++;

    if (!this.wasPlaying || this.framesSinceReport >= 8) {
      const rms = this.rmsCount > 0 ? Math.sqrt(this.rmsAccum / this.rmsCount) : 0;
      this.wasPlaying = true;
      this.port.postMessage({
        type: "playback-state",
        playing: this.available > 0 || rms > 0.0005,
        rms,
        bufferedSamples: this.available,
      });
      this.framesSinceReport = 0;
      this.rmsAccum = 0;
      this.rmsCount = 0;
    }

    return true;
  }
}

registerProcessor("audio-capture-processor", AudioCaptureProcessor);
registerProcessor("pcm-playback-processor", PCMPlaybackProcessor);
