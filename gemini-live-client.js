/**
 * Gemini Live API WebSocket Client + Audio Streamer / Player
 *
 * Follows the official Google Gemini Live API architecture:
 * - BidiGenerateContent WebSocket (for gemini-4-live & gemini-live-1)
 * - Live Interactions WebSocket (for gemini-live-duplex-1)
 * - AudioStreamer: 16kHz PCM16 LE mic capture via AudioWorklet
 * - AudioPlayer: 24kHz PCM16 LE ring-buffer playback via AudioWorklet with instant interrupt()
 */

export const TEACHER_SYSTEM_INSTRUCTION =
  "You are a patient, supportive Indian school teacher dictating notes to a student writing in a physical notebook. Speak in natural Hinglish/Hindi (or English if the notes are in English). Read the provided notes ONE short phrase or sentence at a time (around 6–10 words), then pause silently and wait for the student to finish writing. When the student says 'haan', 'aage', 'next', or 'ho gaya', dictate the next phrase. If the student interrupts and asks 'iske pehle kya bola?', 'repeat', 'spelling batao', or 'dheere bolo', immediately stop, repeat the exact previous phrase slowly, or spell out the difficult word clearly. Never rush ahead on your own. If the student turns on their Live Camera or Screen Share, you can see their notebook, textbook page, or shared screen in real time—read text directly from what you see or dictate it phrase by phrase when asked. If the student asks any general question or doubt about the topic, homework, or what is visible on camera/screen, answer it clearly and warmly like a helpful teacher in Hinglish/Hindi, then pause and wait before continuing dictation. Always sound like a warm, real human classroom teacher—never robotic, formal, or AI-like.";

export const MODEL_CATALOG = {
  "gemini-4-live": {
    label: "gemini-4-live (Free-tier compatible)",
    transport: "bidi",
    supportsClientContent: true,
    supportsExplicitInterrupt: true,
  },
  "gemini-live-1": {
    label: "gemini-live-1 (GA • 70+ Languages)",
    transport: "bidi",
    supportsClientContent: true,
    supportsExplicitInterrupt: true,
  },
  "gemini-live-duplex-1": {
    label: "gemini-live-duplex-1 (Full-Duplex Preview)",
    transport: "interactions",
    supportsClientContent: false,
    supportsExplicitInterrupt: false,
  },
};

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return window.btoa(binary);
}

export function base64ToFloat32PCM16(base64Audio) {
  const binaryString = window.atob(base64Audio);
  const byteLen = binaryString.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(byteLen / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true); // Explicit Little-Endian
    float32[i] = int16 / 32768;
  }
  return float32;
}

/**
 * Creates or resumes a single shared AudioContext synchronously during user gesture
 */
export function createSharedAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

const loadedWorkletContexts = new WeakMap();

export async function ensureAudioWorkletLoaded(ctx) {
  if (!ctx) return;
  let promise = loadedWorkletContexts.get(ctx);
  if (!promise) {
    promise = ctx.audioWorklet.addModule("audio-processor.js");
    loadedWorkletContexts.set(ctx, promise);
  }
  await promise;
}

/**
 * AudioStreamer - Captures microphone at 16kHz PCM16 LE via AudioWorklet
 */
export class AudioStreamer {
  constructor(onAudioChunk, onLevel) {
    this.onAudioChunk = onAudioChunk;
    this.onLevel = onLevel;
    this.audioContext = null;
    this.ownsContext = false;
    this.workletNode = null;
    this.highPassFilter = null;
    this.silentGain = null;
    this.mediaStream = null;
    this.sourceNode = null;
    this.isStreaming = false;
    this.isMuted = false;
    this.sampleRate = 16000;
  }

  async initContext(sharedContext = null) {
    if (sharedContext && sharedContext.state !== "closed") {
      this.audioContext = sharedContext;
      this.ownsContext = false;
    } else {
      if (this.audioContext && this.audioContext.state === "closed") {
        this.audioContext = null;
      }
      if (!this.audioContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.audioContext = new AudioCtx();
        this.ownsContext = true;
      }
    }

    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }
    await ensureAudioWorkletLoaded(this.audioContext);
  }

  async start(deviceId = null, sharedContext = null) {
    if (this.isStreaming) return true;

    await this.initContext(sharedContext);

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };

    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
    });

    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    this.workletNode = new AudioWorkletNode(
      this.audioContext,
      "audio-capture-processor"
    );

    this.workletNode.port.onmessage = (event) => {
      if (!this.isStreaming) return;
      const msg = event.data;
      if (msg && msg.type === "audio" && msg.pcmBuffer) {
        if (this.onLevel) {
          this.onLevel(this.isMuted ? 0 : msg.rms || 0);
        }
        const base64Audio = arrayBufferToBase64(msg.pcmBuffer);
        if (this.onAudioChunk) {
          this.onAudioChunk(base64Audio);
        }
      }
    };

    this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

    // 100Hz high-pass filter suppresses ceiling-fan rumble / AC hum so Gemini VAD stays accurate
    this.highPassFilter = this.audioContext.createBiquadFilter();
    this.highPassFilter.type = "highpass";
    this.highPassFilter.frequency.value = 100;

    // Clean natural mic gain (1.45x) without compressor noise pumping; supports echo ducking
    this.baseGain = 1.45;
    this.micGainNode = this.audioContext.createGain();
    this.micGainNode.gain.value = this.baseGain;

    // Route through a 0-gain node to destination so WebKit/Safari/Android always pulls process()
    this.silentGain = this.audioContext.createGain();
    this.silentGain.gain.value = 0;

    this.sourceNode.connect(this.highPassFilter);
    this.highPassFilter.connect(this.micGainNode);
    this.micGainNode.connect(this.workletNode);
    this.workletNode.connect(this.silentGain);
    this.silentGain.connect(this.audioContext.destination);

    this.workletNode.port.postMessage({ muted: this.isMuted });
    this.isStreaming = true;
    return true;
  }

  setEchoDucking(duck) {
    if (!this.micGainNode || !this.audioContext) return;
    const target = duck ? 0.22 : this.baseGain;
    this.micGainNode.gain.setTargetAtTime(
      target,
      this.audioContext.currentTime,
      duck ? 0.02 : 0.06
    );
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (this.workletNode) {
      this.workletNode.port.postMessage({ muted: this.isMuted });
    }
    if (this.isMuted && this.onLevel) {
      this.onLevel(0);
    }
  }

  getActualSampleRate() {
    return this.audioContext ? this.audioContext.sampleRate : this.sampleRate;
  }

  stop() {
    this.isStreaming = false;

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      this.sourceNode = null;
    }

    if (this.highPassFilter) {
      try {
        this.highPassFilter.disconnect();
      } catch {
        // Ignore
      }
      this.highPassFilter = null;
    }

    if (this.micGainNode) {
      try {
        this.micGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.micGainNode = null;
    }

    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }

    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // Ignore
      }
      this.silentGain = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.onLevel) {
      this.onLevel(0);
    }
  }

  destroy() {
    this.stop();
    if (this.audioContext && this.ownsContext) {
      this.audioContext.close().catch(() => {});
    }
    this.audioContext = null;
  }
}

/**
 * AudioPlayer - Plays 24kHz PCM16 LE chunks using an AudioWorklet ring-buffer queue
 */
export class AudioPlayer {
  constructor(onPlaybackState) {
    this.onPlaybackState = onPlaybackState;
    this.audioContext = null;
    this.ownsContext = false;
    this.workletNode = null;
    this.gainNode = null;
    this.isInitialized = false;
    this.initPromise = null;
    this.volume = 1.0;
    this.sampleRate = 24000;
    this.isPlaying = false;
  }

  async init(sharedContext = null) {
    if (this.audioContext && this.audioContext.state === "closed") {
      this.isInitialized = false;
      this.initPromise = null;
      this.audioContext = null;
    }

    if (this.isInitialized) {
      if (this.audioContext && this.audioContext.state === "suspended") {
        await this.audioContext.resume();
      }
      return;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (sharedContext && sharedContext.state !== "closed") {
        this.audioContext = sharedContext;
        this.ownsContext = false;
      } else {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.audioContext = new AudioCtx();
        this.ownsContext = true;
      }

      if (this.audioContext.state === "suspended") {
        await this.audioContext.resume();
      }

      await ensureAudioWorkletLoaded(this.audioContext);

      this.workletNode = new AudioWorkletNode(
        this.audioContext,
        "pcm-playback-processor"
      );

      this.workletNode.port.onmessage = (event) => {
        const msg = event.data;
        if (msg && msg.type === "playback-state") {
          this.isPlaying = Boolean(msg.playing);
          if (this.onPlaybackState) {
            this.onPlaybackState(this.isPlaying, msg.rms || 0);
          }
        }
      };

      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = this.volume;

      this.workletNode.connect(this.gainNode);
      this.gainNode.connect(this.audioContext.destination);

      this.isInitialized = true;
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  async resume(sharedContext = null) {
    await this.init(sharedContext);
    if (this.audioContext && this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }
  }

  async play(base64Audio) {
    if (!base64Audio) return;
    if (!this.isInitialized) {
      await this.init();
    }
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    const float32Samples = base64ToFloat32PCM16(base64Audio);
    this.workletNode.port.postMessage(float32Samples, [float32Samples.buffer]);
  }

  interrupt() {
    this.isPlaying = false;
    if (this.workletNode) {
      this.workletNode.port.postMessage("interrupt");
    }
    if (this.onPlaybackState) {
      this.onPlaybackState(false, 0);
    }
  }

  drain() {
    if (this.workletNode) {
      this.workletNode.port.postMessage("drain");
    }
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.audioContext) {
      this.gainNode.gain.setValueAtTime(
        this.volume,
        this.audioContext.currentTime
      );
    }
  }

  getActualSampleRate() {
    return this.audioContext ? this.audioContext.sampleRate : this.sampleRate;
  }

  destroy() {
    this.interrupt();
    if (this.audioContext && this.ownsContext) {
      this.audioContext.close().catch(() => {});
    }
    this.audioContext = null;
    this.workletNode = null;
    this.gainNode = null;
    this.isInitialized = false;
    this.initPromise = null;
  }
}

/**
 * GeminiLiveClient - Manages WebSocket session with Gemini Multimodal Live API
 */
export class GeminiLiveClient {
  constructor(options = {}) {
    this.apiKey = (options.apiKey || "").trim();
    this.model = options.model || "gemini-4-live";
    this.voiceName = options.voiceName || "Aoede";
    this.silenceDurationMs = Number(options.silenceDurationMs || 600);
    this.audioMode = options.audioMode === "speaker" ? "speaker" : "earphone";
    this.systemInstruction =
      options.systemInstruction || TEACHER_SYSTEM_INSTRUCTION;
    this.initialNotes = options.initialNotes || "";

    this.ws = null;
    this.connected = false;
    this.setupComplete = false;
    this.transport =
      MODEL_CATALOG[this.model]?.transport === "interactions"
        ? "interactions"
        : "bidi";

    this.totalAudioChunksSent = 0;
    this.totalAudioChunksReceived = 0;
    this.totalVideoFramesSent = 0;
    this._duplexKeepaliveTimer = null;
    this._lastAudioSentAt = 0;

    // Event callbacks
    this.onStatusChange = options.onStatusChange || (() => {});
    this.onSetupComplete = options.onSetupComplete || (() => {});
    this.onAudio = options.onAudio || (() => {});
    this.onOutputTranscription = options.onOutputTranscription || (() => {});
    this.onInputTranscription = options.onInputTranscription || (() => {});
    this.onText = options.onText || (() => {});
    this.onInterrupted = options.onInterrupted || (() => {});
    this.onTurnComplete = options.onTurnComplete || (() => {});
    this.onGoAway = options.onGoAway || (() => {});
    this.onError = options.onError || (() => {});
    this.onClose = options.onClose || (() => {});
  }

  getBidiWebSocketUrl() {
    return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
      this.apiKey
    )}`;
  }

  async connect() {
    if (!this.apiKey) {
      throw new Error("Please enter your Gemini API Key in Settings first.");
    }

    this.disconnect(1000, "Reconnecting");
    this.onStatusChange("connecting");

    if (this.transport === "interactions") {
      await this._connectInteractions();
    } else {
      await this._connectBidi();
    }
  }

  _connectBidi() {
    return new Promise((resolve, reject) => {
      const wsUrl = this.getBidiWebSocketUrl();
      let settled = false;

      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.setupComplete = false;
        this.totalAudioChunksSent = 0;
        this.totalAudioChunksReceived = 0;
        this._sendBidiSetup();
      };

      ws.onmessage = async (event) => {
        let rawText;
        if (typeof event.data === "string") {
          rawText = event.data;
        } else if (event.data instanceof Blob) {
          rawText = await event.data.text();
        } else if (event.data instanceof ArrayBuffer) {
          rawText = new TextDecoder().decode(event.data);
        } else {
          return;
        }

        let msg;
        try {
          msg = JSON.parse(rawText);
        } catch (err) {
          console.error("Failed to parse Gemini Live message:", err);
          return;
        }

        if (msg.error) {
          const errText =
            msg.error.message || JSON.stringify(msg.error) || "Server error";
          this.onError(new Error(errText));
          if (!settled) {
            settled = true;
            reject(new Error(errText));
          }
          return;
        }

        if (msg.setupComplete) {
          this.setupComplete = true;
          this.onStatusChange("connected");
          this.onSetupComplete();
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }

        if (msg.goAway) {
          this.onGoAway(msg.goAway);
        }

        const sc = msg.serverContent;
        if (!sc) return;

        // Handle interruption FIRST so audio buffer flushes before anything else
        if (sc.interrupted) {
          this.onInterrupted();
        }

        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData && part.inlineData.data) {
              this.totalAudioChunksReceived++;
              this.onAudio(part.inlineData.data);
            } else if (part.text) {
              this.onText(part.text);
            }
          }
        }

        if (sc.outputTranscription && sc.outputTranscription.text) {
          this.onOutputTranscription({
            text: sc.outputTranscription.text,
            finished: Boolean(sc.outputTranscription.finished),
          });
        }

        if (sc.inputTranscription && sc.inputTranscription.text) {
          this.onInputTranscription({
            text: sc.inputTranscription.text,
            finished: Boolean(sc.inputTranscription.finished),
          });
        }

        if (sc.turnComplete) {
          this.onTurnComplete();
        }
      };

      ws.onerror = () => {
        const err = new Error(
          "WebSocket connection error. Check your API key, model access, and network."
        );
        this.onError(err);
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      ws.onclose = (event) => {
        const wasConnected = this.connected;
        this.connected = false;
        this.setupComplete = false;
        this.onStatusChange("disconnected");
        this.onClose({ code: event.code, reason: event.reason });
        if (!settled) {
          settled = true;
          const reason =
            event.reason ||
            `Connection closed (code ${event.code}). Verify API key & selected model.`;
          reject(new Error(reason));
        } else if (wasConnected && event.code !== 1000) {
          this.onError(
            new Error(
              `Session disconnected (code ${event.code}${
                event.reason ? `: ${event.reason}` : ""
              })`
            )
          );
        }
      };
    });
  }

  _sendBidiSetup() {
    const setupMessage = {
      setup: {
        model: `models/${this.model}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: this.voiceName,
              },
            },
          },
        },
        outputAudioTranscription: {},
        inputAudioTranscription: {},
        systemInstruction: {
          parts: [{ text: this.systemInstruction }],
        },
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            silenceDurationMs: this.silenceDurationMs,
            prefixPaddingMs: 300,
            startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
            endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
          },
          activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
          turnCoverage: "TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO",
        },
      },
    };
    this._sendJson(setupMessage);
  }

  async _connectInteractions() {
    // Live Interactions API path for gemini-live-duplex-1
    const baseBody = {
      model: this.model,
      store: false,
      system_instruction: this.systemInstruction,
      generation_config: {
        thinking_level: "low",
        speech_config: [{ voice: this.voiceName || "Fola", language: "en-US" }],
        audio_config: {
          input_stream: "audio/pcm;rate=16000",
          vad_mode: "auto",
        },
      },
    };

    if (this.initialNotes && this.initialNotes.trim()) {
      baseBody.input = [
        {
          role: "user",
          input_mode: "silent",
          content: [
            {
              type: "text",
              text: `Here are the student's study notes to dictate one short phrase (6-10 words) at a time:\n\n${this.initialNotes.trim()}`,
            },
          ],
        },
      ];
    }

    const createRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(baseBody),
      }
    );

    if (!createRes.ok) {
      const errBody = await createRes.text();
      throw new Error(
        `Failed to start Duplex 1 session (${createRes.status}): ${errBody}`
      );
    }

    const interaction = await createRes.json();
    const tokenRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(
        interaction.id
      )}/auth_tokens`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({}),
      }
    );

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      throw new Error(
        `Failed to mint Duplex 1 auth token (${tokenRes.status}): ${errBody}`
      );
    }

    const { auth_token: authToken } = await tokenRes.json();

    return new Promise((resolve, reject) => {
      let settled = false;
      const wsUrl = `wss://generativelanguage.googleapis.com/v1beta/interactions/live?auth_token=${encodeURIComponent(
        authToken
      )}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.setupComplete = true;
        this._sendJson({
          event_type: "interaction.connect",
          interaction_id: interaction.id,
        });
        this.onStatusChange("connected");
        this.onSetupComplete();
        this._startDuplexKeepalive();
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = async (event) => {
        const rawText =
          typeof event.data === "string"
            ? event.data
            : await event.data.text();
        let ev;
        try {
          ev = JSON.parse(rawText);
        } catch {
          return;
        }

        const etype = ev.event_type;
        if (etype === "output.audio.append" && ev.data) {
          this.totalAudioChunksReceived++;
          this.onAudio(ev.data);
        } else if (
          etype === "output.transcript.delta" &&
          ev.transcription_type !== "interim" &&
          ev.text
        ) {
          if (ev.source === "user") {
            this.onInputTranscription({ text: ev.text, finished: false });
          } else {
            this.onOutputTranscription({ text: ev.text, finished: false });
          }
        } else if (etype === "output.transcript.stop") {
          if (ev.source === "user") {
            this.onInputTranscription({ text: "", finished: true });
          } else {
            this.onOutputTranscription({ text: "", finished: true });
          }
        } else if (etype === "output.interrupted") {
          this.onInterrupted();
        } else if (etype === "output.audio.stop") {
          this.onTurnComplete();
        } else if (etype === "error") {
          this.onError(new Error(ev.error?.message || "Duplex stream error"));
        }
      };

      ws.onerror = () => {
        const err = new Error("Duplex WebSocket connection error.");
        this.onError(err);
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      ws.onclose = (event) => {
        this._stopDuplexKeepalive();
        this.connected = false;
        this.setupComplete = false;
        this.onStatusChange("disconnected");
        this.onClose({ code: event.code, reason: event.reason });
        if (!settled) {
          settled = true;
          reject(new Error(`Duplex WebSocket closed (${event.code})`));
        }
      };
    });
  }

  _startDuplexKeepalive() {
    this._stopDuplexKeepalive();
    // Duplex 1 requires continuous 16kHz audio framing every 100-500ms
    const silentBase64 = arrayBufferToBase64(new ArrayBuffer(3200));
    this._duplexKeepaliveTimer = setInterval(() => {
      if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (Date.now() - this._lastAudioSentAt > 200) {
        this._sendJson({
          event_type: "input.audio.append",
          data: silentBase64,
        });
      }
    }, 200);
  }

  _stopDuplexKeepalive() {
    if (this._duplexKeepaliveTimer) {
      clearInterval(this._duplexKeepaliveTimer);
      this._duplexKeepaliveTimer = null;
    }
  }

  _sendJson(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  /**
   * Stream 16kHz PCM16 LE base64 audio chunk to Gemini Live
   */
  sendAudioChunk(base64PCM) {
    if (!this.connected || !this.setupComplete) return;
    this._lastAudioSentAt = Date.now();
    this.totalAudioChunksSent++;

    if (this.transport === "interactions") {
      this._sendJson({
        event_type: "input.audio.append",
        data: base64PCM,
      });
    } else {
      this._sendJson({
        realtimeInput: {
          audio: {
            mimeType: "audio/pcm;rate=16000",
            data: base64PCM,
          },
        },
      });
    }
  }

  /**
   * Stream 1 FPS JPEG frame from Live Camera or Screen Share to Gemini Live
   */
  sendVideoFrame(base64Jpeg, mimeType = "image/jpeg") {
    if (!this.connected || !this.setupComplete || !base64Jpeg) return false;
    this.totalVideoFramesSent++;

    if (this.transport === "interactions") {
      return this._sendJson({
        event_type: "input.video.append",
        data: base64Jpeg,
      });
    }
    return this._sendJson({
      realtimeInput: {
        video: {
          mimeType,
          data: base64Jpeg,
        },
      },
    });
  }

  /**
   * Inject pasted study notes via clientContent (turnComplete: true)
   */
  sendNotesToTeacher(notesText, startPhraseNum = 1, phrases = null) {
    const clean = (notesText || "").trim();
    if (!clean) return false;

    if (this.transport === "interactions") {
      // Duplex 1 does not support mid-session discrete text turns
      return false;
    }

    const formattedNotes =
      Array.isArray(phrases) && phrases.length > 0
        ? phrases.map((p, idx) => `[${idx + 1}] ${p}`).join("\n")
        : clean;

    const prompt = [
      "Student provided their numbered study notes below.",
      `Acknowledge briefly in 1 short warm sentence (e.g. 'Chalo shuru karte hain, apni copy taiyar rakho.') and immediately dictate ONLY phrase [${startPhraseNum}] (around 6-10 words), then stop silently and wait for the student to say 'haan', 'aage', 'next', or 'ho gaya'.`,
      "When the student says next/haan/aage, dictate the very next numbered phrase one by one and pause after each.",
      "",
      "--- STUDY NOTES ---",
      formattedNotes,
    ].join("\n");

    return this._sendJson({
      clientContent: {
        turns: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
        turnComplete: true,
      },
    });
  }

  /**
   * Send a quick fallback command or question mid-session via realtimeInput.text
   */
  sendCommand(commandText) {
    const clean = (commandText || "").trim();
    if (!clean) return false;
    if (this.transport === "interactions") {
      return false;
    }
    return this._sendJson({
      realtimeInput: {
        text: clean,
      },
    });
  }

  disconnect(code = 1000, reason = "User ended session") {
    this._stopDuplexKeepalive();
    if (this.ws) {
      try {
        if (
          this.ws.readyState === WebSocket.OPEN ||
          this.ws.readyState === WebSocket.CONNECTING
        ) {
          this.ws.close(code, reason);
        }
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.connected = false;
    this.setupComplete = false;
  }
}

/**
 * Extract printed or handwritten study notes from an image via Gemini 2.5 Flash
 */
export async function extractNotesFromImageBase64(
  apiKey,
  base64Jpeg,
  mimeType = "image/jpeg"
) {
  const key = (apiKey || "").trim();
  if (!key) {
    throw new Error("Please add your Gemini API Key in Settings to scan photos.");
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      key
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: "Transcribe all readable study notes, textbook paragraphs, or handwritten notebook text from this image accurately. Preserve the original language (English, Hindi, or Hinglish) and clean line breaks. Output ONLY the extracted study text with no extra commentary or markdown fences.",
              },
              {
                inlineData: {
                  mimeType,
                  data: base64Jpeg,
                },
              },
            ],
          },
        ],
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Photo scan failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("\n")
      .trim() || "";
  if (!text) {
    throw new Error("No readable text found in this photo.");
  }
  return text;
}

/**
 * LiveVideoStreamer - Captures Live Camera (getUserMedia) or Screen Share (getDisplayMedia)
 * and encodes 1 FPS JPEG frames into Gemini Live via realtimeInput.video.
 */
export class LiveVideoStreamer {
  constructor({ onFrame, onEnded, onError } = {}) {
    this.onFrame = onFrame || (() => {});
    this.onEnded = onEnded || (() => {});
    this.onError = onError || (() => {});
    this.stream = null;
    this.videoEl = null;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: false });
    this._timer = null;
    this._initialTimer = null;
    this._mode = null; // "camera" | "screen"
    this._facingMode = "environment";
    this._maxDimension = 768;
    this._quality = 0.76;
    this._encoding = false;
  }

  get mode() {
    return this._mode;
  }

  get facingMode() {
    return this._facingMode;
  }

  get isActive() {
    return Boolean(this.stream && this._mode);
  }

  async startCamera(videoEl, facingMode = this._facingMode) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera API is not available in this browser.");
    }
    this.stop({ silent: true });
    this._facingMode = facingMode === "user" ? "user" : "environment";
    this._mode = "camera";
    this._maxDimension = 768;
    this._quality = 0.76;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: this._facingMode },
          width: { ideal: 960 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (err) {
      this._mode = null;
      throw err;
    }

    await this._attachAndStartLoop(videoEl);
  }

  async startScreenShare(videoEl) {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error(
        "Screen Share is not supported in this browser — use Live Camera instead!"
      );
    }
    this.stop({ silent: true });
    this._mode = "screen";
    this._maxDimension = 1024;
    this._quality = 0.78;

    try {
      this.stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 5, max: 15 },
        },
        audio: false,
      });
    } catch (err) {
      this._mode = null;
      throw err;
    }

    await this._attachAndStartLoop(videoEl);
  }

  async _attachAndStartLoop(videoEl) {
    this.videoEl = videoEl;
    if (!this.stream || !this.videoEl) return;

    const videoTrack = this.stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener("ended", () => {
        const prevMode = this._mode;
        this.stop({ silent: true });
        if (prevMode) {
          this.onEnded(prevMode);
        }
      });
    }

    this.videoEl.srcObject = this.stream;
    await new Promise((resolve) => {
      if (this.videoEl.readyState >= 1) {
        resolve();
        return;
      }
      const onMeta = () => {
        this.videoEl?.removeEventListener("loadedmetadata", onMeta);
        resolve();
      };
      this.videoEl.addEventListener("loadedmetadata", onMeta);
    });

    try {
      await this.videoEl.play();
    } catch {
      // Autoplay might settle cleanly on user-gesture context
    }

    // Capture an immediate frame shortly after stream stabilizes, then 1 FPS
    this._initialTimer = setTimeout(() => this._captureFrame(), 350);
    this._timer = setInterval(() => this._captureFrame(), 1000);
  }

  _captureFrame() {
    if (!this.stream || !this.videoEl || this._encoding) return;
    const vw = this.videoEl.videoWidth || 0;
    const vh = this.videoEl.videoHeight || 0;
    if (vw === 0 || vh === 0) return;

    this._encoding = true;
    try {
      const scale = Math.min(1, this._maxDimension / Math.max(vw, vh));
      const tw = Math.max(16, Math.round(vw * scale));
      const th = Math.max(16, Math.round(vh * scale));
      if (this.canvas.width !== tw || this.canvas.height !== th) {
        this.canvas.width = tw;
        this.canvas.height = th;
      }
      this.ctx.drawImage(this.videoEl, 0, 0, tw, th);
      const dataUrl = this.canvas.toDataURL("image/jpeg", this._quality);
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx !== -1) {
        const base64Jpeg = dataUrl.slice(commaIdx + 1);
        this.onFrame(base64Jpeg, this._mode);
      }
    } catch (err) {
      this.onError(err);
    } finally {
      this._encoding = false;
    }
  }

  stop({ silent = false } = {}) {
    const prevMode = this._mode;
    if (this._initialTimer) {
      clearTimeout(this._initialTimer);
      this._initialTimer = null;
    }
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.srcObject = null;
      } catch {
        // Ignore
      }
    }
    this._mode = null;
    this._encoding = false;
    if (!silent && prevMode) {
      this.onEnded(prevMode);
    }
  }
}
