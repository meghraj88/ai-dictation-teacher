import {
  AudioPlayer,
  AudioStreamer,
  GeminiLiveClient,
  LiveVideoStreamer,
  MODEL_CATALOG,
  createSharedAudioContext,
  extractNotesFromImageBase64,
} from "./gemini-live-client.js";

const STORAGE_KEYS = {
  API_KEY: "ai_dictation_teacher_api_key",
  MODEL: "ai_dictation_teacher_model",
  VOICE: "ai_dictation_teacher_voice",
  VAD_SILENCE: "ai_dictation_teacher_vad_ms",
  AUDIO_MODE: "ai_dictation_teacher_audio_mode",
  READY_CHIME: "ai_dictation_teacher_ready_chime",
  NOTES: "ai_dictation_teacher_notes",
  CURRENT_TITLE: "ai_dictation_teacher_current_title",
  CHAPTERS: "ai_dictation_teacher_chapters",
};

const SAMPLE_NOTES_LIST = [
  {
    title: "Science — Photosynthesis (Hinglish-friendly)",
    text: `Photosynthesis is the process by which green plants prepare their own food using sunlight, water, and carbon dioxide.
Chlorophyll is the green pigment present in leaves that traps solar energy.
During this reaction, glucose is produced as food and oxygen gas is released into the atmosphere.
Plants absorb water from the soil through their roots and take in carbon dioxide through tiny pores called stomata.`,
  },
  {
    title: "History — Revolt of 1857",
    text: `The Revolt of 1857 began on 10 May 1857 at Meerut and soon spread across northern and central India.
Important leaders included Rani Lakshmibai of Jhansi, Nana Saheb, Tantia Tope, and Kunwar Singh.
Although the uprising was suppressed by 1858, it ended the rule of the East India Company and transferred power directly to the British Crown.`,
  },
  {
    title: "Computer Science — Operating System",
    text: `An operating system is system software that acts as an interface between computer hardware and the user.
Its main functions include process management, memory allocation, file system handling, and device scheduling.`,
  },
];

// DOM elements
const el = {
  statusPill: document.getElementById("statusPill"),
  statusText: document.getElementById("statusText"),
  installAppBtn: document.getElementById("installAppBtn"),
  activeModelChip: document.getElementById("activeModelChip"),
  wakeLockChip: document.getElementById("wakeLockChip"),
  audioRouteChip: document.getElementById("audioRouteChip"),
  apiKeyBanner: document.getElementById("apiKeyBanner"),
  bannerAddKeyBtn: document.getElementById("bannerAddKeyBtn"),
  openSettingsBtn: document.getElementById("openSettingsBtn"),
  closeSettingsBtn: document.getElementById("closeSettingsBtn"),
  settingsModal: document.getElementById("settingsModal"),
  settingsForm: document.getElementById("settingsForm"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  toggleKeyVisibilityBtn: document.getElementById("toggleKeyVisibilityBtn"),
  modelSelect: document.getElementById("modelSelect"),
  voiceSelect: document.getElementById("voiceSelect"),
  vadSilenceSelect: document.getElementById("vadSilenceSelect"),
  audioModeSelect: document.getElementById("audioModeSelect"),
  readyChimeCheck: document.getElementById("readyChimeCheck"),
  clearKeyBtn: document.getElementById("clearKeyBtn"),
  visualizerStage: document.getElementById("visualizerStage"),
  audioCanvas: document.getElementById("audioCanvas"),
  stageStateLabel: document.getElementById("stageStateLabel"),
  teacherChannel: document.getElementById("teacherChannel"),
  micChannel: document.getElementById("micChannel"),
  micChannelLabel: document.getElementById("micChannelLabel"),
  sessionToggleBtn: document.getElementById("sessionToggleBtn"),
  sessionToggleLabel: document.getElementById("sessionToggleLabel"),
  muteMicBtn: document.getElementById("muteMicBtn"),
  micOnIcon: document.getElementById("micOnIcon"),
  micOffIcon: document.getElementById("micOffIcon"),
  cameraStreamBtn: document.getElementById("cameraStreamBtn"),
  cameraStreamLabel: document.getElementById("cameraStreamLabel"),
  flipCameraBtn: document.getElementById("flipCameraBtn"),
  screenShareBtn: document.getElementById("screenShareBtn"),
  screenShareLabel: document.getElementById("screenShareLabel"),
  videoPreviewCard: document.getElementById("videoPreviewCard"),
  videoLiveBadge: document.getElementById("videoLiveBadge"),
  stopVideoBtn: document.getElementById("stopVideoBtn"),
  liveVideoPreview: document.getElementById("liveVideoPreview"),
  currentPhraseText: document.getElementById("currentPhraseText"),
  transcriptFeed: document.getElementById("transcriptFeed"),
  clearCaptionsBtn: document.getElementById("clearCaptionsBtn"),
  btnRepeatLast: document.getElementById("btnRepeatLast"),
  btnSlower: document.getElementById("btnSlower"),
  btnPauseResume: document.getElementById("btnPauseResume"),
  pauseResumeIcon: document.getElementById("pauseResumeIcon"),
  pauseResumeLabel: document.getElementById("pauseResumeLabel"),
  pauseResumeSub: document.getElementById("pauseResumeSub"),
  btnNextLine: document.getElementById("btnNextLine"),
  btnSpellWord: document.getElementById("btnSpellWord"),
  btnPreviousLine: document.getElementById("btnPreviousLine"),
  sessionErrorBox: document.getElementById("sessionErrorBox"),
  pktStats: document.getElementById("pktStats"),
  vadStatusChip: document.getElementById("vadStatusChip"),
  askTeacherForm: document.getElementById("askTeacherForm"),
  askTeacherInput: document.getElementById("askTeacherInput"),
  askTeacherBtn: document.getElementById("askTeacherBtn"),
  cameraOcrInput: document.getElementById("cameraOcrInput"),
  cameraOcrBtn: document.getElementById("cameraOcrBtn"),
  cameraOcrLabel: document.getElementById("cameraOcrLabel"),
  googleLensBtn: document.getElementById("googleLensBtn"),
  pasteNotesBtn: document.getElementById("pasteNotesBtn"),
  appendOcrCheck: document.getElementById("appendOcrCheck"),
  chapterTitleInput: document.getElementById("chapterTitleInput"),
  saveChapterBtn: document.getElementById("saveChapterBtn"),
  shareChapterBtn: document.getElementById("shareChapterBtn"),
  savedChaptersBox: document.getElementById("savedChaptersBox"),
  savedChaptersCount: document.getElementById("savedChaptersCount"),
  savedChaptersList: document.getElementById("savedChaptersList"),
  notesInput: document.getElementById("notesInput"),
  notesStats: document.getElementById("notesStats"),
  lineProgressBadge: document.getElementById("lineProgressBadge"),
  phraseList: document.getElementById("phraseList"),
  loadSampleBtn: document.getElementById("loadSampleBtn"),
  clearNotesBtn: document.getElementById("clearNotesBtn"),
  volumeSlider: document.getElementById("volumeSlider"),
  sendNotesBtn: document.getElementById("sendNotesBtn"),
  duplexHint: document.getElementById("duplexHint"),
  toastRegion: document.getElementById("toastRegion"),
};

// App state
const state = {
  apiKey: localStorage.getItem(STORAGE_KEYS.API_KEY) || "",
  model: localStorage.getItem(STORAGE_KEYS.MODEL) || "gemini-4-live",
  voiceName: localStorage.getItem(STORAGE_KEYS.VOICE) || "Aoede",
  vadSilenceMs: Number(localStorage.getItem(STORAGE_KEYS.VAD_SILENCE) || 600),
  audioMode: localStorage.getItem(STORAGE_KEYS.AUDIO_MODE) || "speaker",
  readyChime: localStorage.getItem(STORAGE_KEYS.READY_CHIME) !== "false",
  isConnected: false,
  isConnecting: false,
  isMuted: false,
  isPaused: false,
  teacherSpeaking: false,
  micRms: 0,
  teacherRms: 0,
  sampleIndex: 0,
  activeTeacherBuffer: "",
  activeStudentBuffer: "",
  activeTeacherEl: null,
  activeStudentEl: null,
  lastCompletedPhrase: "",
  phrases: [],
  currentPhraseIndex: 0,
  savedChapters: [],
  activeChapterId: null,
  videoMode: null, // "camera" | "screen" | null
  cameraFacing: "environment",
};

let client = null;
let sharedAudioContext = null;
let audioStreamer = null;
let audioPlayer = null;
let liveVideoStreamer = null;
let deferredInstallPrompt = null;
let wakeLockSentinel = null;
let visualizerPhase = 0;

// -------------------- Screen Wake Lock --------------------
async function acquireWakeLock() {
  if (!("wakeLock" in navigator) || wakeLockSentinel) return;
  try {
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    el.wakeLockChip.hidden = false;
    wakeLockSentinel.addEventListener("release", () => {
      wakeLockSentinel = null;
      el.wakeLockChip.hidden = true;
    });
  } catch {
    el.wakeLockChip.hidden = true;
  }
}

function releaseWakeLock() {
  if (wakeLockSentinel) {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    sentinel.release().catch(() => {});
  }
  el.wakeLockChip.hidden = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.isConnected) {
    acquireWakeLock();
  }
});

// -------------------- Ready Chime --------------------
function playReadyChime() {
  if (!state.readyChime || !sharedAudioContext || sharedAudioContext.state !== "running") {
    return;
  }
  try {
    const now = sharedAudioContext.currentTime;
    const osc = sharedAudioContext.createOscillator();
    const gain = sharedAudioContext.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(sharedAudioContext.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // Ignore audio chime failure
  }
}

// -------------------- Line-by-Line Phrase Tracker --------------------
function buildDictationPhrases(rawText) {
  const clean = (rawText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];

  const sentences = clean
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/);
    if (words.length <= 10) {
      chunks.push(sentence);
    } else {
      for (let i = 0; i < words.length; i += 8) {
        const part = words.slice(i, i + 8).join(" ");
        if (part) chunks.push(part);
      }
    }
  }
  return chunks;
}

function renderPhraseTracker() {
  const total = state.phrases.length;
  if (total === 0) {
    el.lineProgressBadge.textContent = "Line 0 / 0";
    el.phraseList.innerHTML =
      '<div class="transcript-empty">Paste or scan study notes above to generate line-by-line checkpoints.</div>';
    return;
  }

  const clampedIdx = Math.max(0, Math.min(state.currentPhraseIndex, total - 1));
  state.currentPhraseIndex = clampedIdx;
  el.lineProgressBadge.textContent = `Line ${clampedIdx + 1} / ${total}`;

  el.phraseList.innerHTML = "";
  state.phrases.forEach((phrase, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "phrase-pill";
    if (idx < clampedIdx) btn.classList.add("is-done");
    if (idx === clampedIdx) btn.classList.add("is-active");
    btn.innerHTML = `<span class="phrase-num">[${idx + 1}]</span><span></span>`;
    btn.querySelector("span:last-child").textContent = phrase;
    btn.addEventListener("click", () => jumpToPhrase(idx));
    el.phraseList.appendChild(btn);
  });

  const activeEl = el.phraseList.querySelector(".phrase-pill.is-active");
  if (activeEl) {
    activeEl.scrollIntoView({ block: "nearest" });
  }
}

function jumpToPhrase(idx) {
  if (idx < 0 || idx >= state.phrases.length) return;
  state.currentPhraseIndex = idx;
  renderPhraseTracker();

  if (!client || !client.connected) {
    showToast(`Selected Line ${idx + 1} — start session to dictate from here.`);
    return;
  }
  if (MODEL_CATALOG[state.model]?.supportsClientContent === false) {
    showToast("Restart session to jump lines in Duplex 1 mode.", true);
    return;
  }
  if (audioPlayer) audioPlayer.interrupt();
  state.isPaused = false;
  updateControlsEnabled();
  updateVisualizerActivity();
  const targetText = state.phrases[idx];
  client.sendCommand(
    `Jump directly to phrase [${idx + 1}]: "${targetText}". Dictate ONLY that phrase slowly now, then pause silently.`
  );
  showToast(`Jumped to Line ${idx + 1}`);
}

function advancePhraseTracker() {
  if (state.phrases.length === 0) return;
  if (state.currentPhraseIndex < state.phrases.length - 1) {
    state.currentPhraseIndex++;
    renderPhraseTracker();
  }
}

// -------------------- Helpers --------------------
function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " is-error" : ""}`;
  toast.textContent = message;
  el.toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3800);
}

function updateNotesStats() {
  const text = el.notesInput.value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  el.notesStats.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  localStorage.setItem(STORAGE_KEYS.NOTES, el.notesInput.value);

  state.phrases = buildDictationPhrases(el.notesInput.value);
  if (state.currentPhraseIndex >= state.phrases.length) {
    state.currentPhraseIndex = 0;
  }
  renderPhraseTracker();
}

function syncSettingsUI() {
  el.apiKeyInput.value = state.apiKey;
  el.modelSelect.value = MODEL_CATALOG[state.model] ? state.model : "gemini-4-live";
  el.voiceSelect.value = state.voiceName;
  const validVad = ["600", "900", "1400"];
  const vadStr = validVad.includes(String(state.vadSilenceMs))
    ? String(state.vadSilenceMs)
    : "600";
  state.vadSilenceMs = Number(vadStr);
  el.vadSilenceSelect.value = vadStr;
  el.audioModeSelect.value = state.audioMode === "speaker" ? "speaker" : "earphone";
  el.readyChimeCheck.checked = Boolean(state.readyChime);

  el.activeModelChip.textContent = state.model;
  el.vadStatusChip.textContent =
    state.audioMode === "speaker" ? "Barge-in: Speaker Guard" : "Barge-in: High";
  el.apiKeyBanner.hidden = Boolean(state.apiKey.trim());
  el.duplexHint.hidden = state.model !== "gemini-live-duplex-1";
}

function setStatus(status, labelText) {
  el.statusPill.dataset.state = status;
  el.statusText.textContent = labelText;
}

function updateVisualizerActivity() {
  const micHot = state.isConnected && !state.isMuted && state.micRms > 0.015;
  const teacherHot = state.isConnected && state.teacherSpeaking;

  el.teacherChannel.dataset.active = String(teacherHot);
  el.micChannel.dataset.active = String(state.isConnected && !state.isMuted);
  el.micChannelLabel.textContent = !state.isConnected
    ? "Mic Standby"
    : state.isMuted
      ? "Mic Muted"
      : micHot
        ? "Hearing You…"
        : "Mic Listening (Full-Duplex)";

  if (!state.isConnected) {
    el.visualizerStage.dataset.activity = "idle";
    if (!state.isConnecting) {
      setStatus("offline", "Offline");
      el.stageStateLabel.innerHTML =
        "Tap <strong>Start Session</strong>, then paste notes &amp; keep writing hands-free";
    }
    return;
  }

  if (state.isPaused) {
    el.visualizerStage.dataset.activity = "idle";
    setStatus("paused", "Paused");
    el.stageStateLabel.textContent = "Dictation paused — tap Resume or say 'resume'";
    return;
  }

  if (teacherHot && micHot) {
    el.visualizerStage.dataset.activity = "duplex";
    setStatus("speaking", "Barge-in Ready");
    el.stageStateLabel.textContent = "Full-Duplex active — interrupting immediately";
  } else if (teacherHot) {
    el.visualizerStage.dataset.activity = "speaking";
    setStatus("speaking", "Teacher Speaking");
    el.stageStateLabel.textContent =
      "Dictating… speak 'repeat' or 'dheere bolo' anytime to interrupt";
  } else {
    el.visualizerStage.dataset.activity = "listening";
    setStatus("listening", "Listening");
    el.stageStateLabel.textContent =
      "Waiting silently — write at your pace, then say 'haan' or 'next'";
  }
}

function showSessionError(msg) {
  if (!msg) {
    el.sessionErrorBox.hidden = true;
    el.sessionErrorBox.textContent = "";
    return;
  }
  el.sessionErrorBox.textContent = msg;
  el.sessionErrorBox.hidden = false;
}

function updatePacketStats() {
  const sent = client ? client.totalAudioChunksSent : 0;
  const recv = client ? client.totalAudioChunksReceived : 0;
  const frames = client ? client.totalVideoFramesSent || 0 : 0;
  const ctxState = sharedAudioContext ? sharedAudioContext.state : "idle";
  const framePart = frames > 0 || state.videoMode ? ` • Frames: ${frames}` : "";
  el.pktStats.textContent = `Mic sent: ${sent} • Audio recv: ${recv}${framePart} (${ctxState})`;
}

function updateControlsEnabled() {
  const live = state.isConnected;
  const supportsClientText =
    MODEL_CATALOG[state.model]?.supportsClientContent !== false;

  el.muteMicBtn.disabled = !live;
  el.cameraStreamBtn.disabled = !live;
  el.screenShareBtn.disabled = !live;
  el.sendNotesBtn.disabled = !live || !supportsClientText;
  el.btnRepeatLast.disabled = !live || !supportsClientText;
  el.btnSlower.disabled = !live || !supportsClientText;
  el.btnPauseResume.disabled = !live || !supportsClientText;
  el.btnNextLine.disabled = !live || !supportsClientText;
  el.btnSpellWord.disabled = !live || !supportsClientText;
  el.btnPreviousLine.disabled = !live || !supportsClientText;
  el.askTeacherInput.disabled = !live || !supportsClientText;
  el.askTeacherBtn.disabled = !live || !supportsClientText;

  const camActive = live && state.videoMode === "camera";
  const screenActive = live && state.videoMode === "screen";
  el.cameraStreamBtn.classList.toggle("is-active", camActive);
  el.cameraStreamLabel.textContent = camActive ? "Stop Camera" : "Live Camera";
  el.flipCameraBtn.hidden = !camActive;
  el.screenShareBtn.classList.toggle("is-active", screenActive);
  el.screenShareLabel.textContent = screenActive ? "Stop Share" : "Share Screen";
  el.videoPreviewCard.hidden = !live || !state.videoMode;
  el.videoLiveBadge.textContent = camActive
    ? `LIVE CAMERA (${state.cameraFacing === "user" ? "FRONT" : "REAR"}) • 1 FPS`
    : screenActive
      ? "SCREEN SHARE • 1 FPS"
      : "";

  el.sessionToggleBtn.classList.toggle("is-live", live);
  el.sessionToggleLabel.textContent = state.isConnecting
    ? "Connecting…"
    : live
      ? "End Session"
      : "Start Dictation Session";

  el.muteMicBtn.classList.toggle("is-muted", state.isMuted);
  el.micOnIcon.hidden = state.isMuted;
  el.micOffIcon.hidden = !state.isMuted;

  el.pauseResumeIcon.textContent = state.isPaused ? "▶" : "⏸";
  el.pauseResumeLabel.textContent = state.isPaused ? "Resume" : "Pause";
  el.pauseResumeSub.textContent = state.isPaused
    ? "Continue notes"
    : "Hold dictation";
}

// -------------------- Live Transcript Rendering --------------------
function removeEmptyPlaceholder() {
  const empty = el.transcriptFeed.querySelector(".transcript-empty");
  if (empty) empty.remove();
}

function appendOrUpdateTranscript(role, text, finished) {
  const isStudent = role === "student";

  if (isStudent) {
    if (!state.activeStudentEl && text) {
      removeEmptyPlaceholder();
      const item = document.createElement("div");
      item.className = "transcript-item is-student";
      item.innerHTML = `<span class="transcript-role">You</span><span class="transcript-body"></span>`;
      el.transcriptFeed.appendChild(item);
      state.activeStudentEl = item.querySelector(".transcript-body");
      state.activeStudentBuffer = "";
    }
    if (text) {
      state.activeStudentBuffer += text;
      if (state.activeStudentEl) {
        state.activeStudentEl.textContent = state.activeStudentBuffer.trim();
      }
      el.transcriptFeed.scrollTop = el.transcriptFeed.scrollHeight;
    }
    if (finished) {
      state.activeStudentEl = null;
      state.activeStudentBuffer = "";
    }
    return;
  }

  // Teacher output transcription
  if (!state.activeTeacherEl && text) {
    removeEmptyPlaceholder();
    const item = document.createElement("div");
    item.className = "transcript-item is-teacher";
    item.innerHTML = `<span class="transcript-role">Teacher</span><span class="transcript-body"></span>`;
    el.transcriptFeed.appendChild(item);
    state.activeTeacherEl = item.querySelector(".transcript-body");
    state.activeTeacherBuffer = "";
  }

  if (text) {
    state.activeTeacherBuffer += text;
    const clean = state.activeTeacherBuffer.trim();
    if (state.activeTeacherEl) {
      state.activeTeacherEl.textContent = clean;
    }
    el.currentPhraseText.textContent = clean;
    el.transcriptFeed.scrollTop = el.transcriptFeed.scrollHeight;
  }

  if (finished) {
    if (state.activeTeacherBuffer.trim()) {
      state.lastCompletedPhrase = state.activeTeacherBuffer.trim();
    }
    state.activeTeacherEl = null;
    state.activeTeacherBuffer = "";
  }
}

function finalizeOpenTranscripts() {
  if (state.activeTeacherBuffer.trim()) {
    state.lastCompletedPhrase = state.activeTeacherBuffer.trim();
  }
  state.activeTeacherEl = null;
  state.activeTeacherBuffer = "";
  state.activeStudentEl = null;
  state.activeStudentBuffer = "";
}

// -------------------- Audio Visualizer Loop --------------------
function renderVisualizer() {
  const canvas = el.audioCanvas;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;

  ctx.clearRect(0, 0, width, height);
  visualizerPhase += state.isConnected ? 0.08 : 0.025;

  const midY = height / 2;
  const teacherAmp = state.teacherSpeaking
    ? Math.min(44, 10 + state.teacherRms * 220)
    : state.isConnected
      ? 3
      : 1.5;

  const micAmp =
    state.isConnected && !state.isMuted
      ? Math.min(36, 4 + state.micRms * 200)
      : 0;

  // Teacher waveform (Teal)
  ctx.beginPath();
  ctx.lineWidth = 3;
  ctx.strokeStyle = state.teacherSpeaking
    ? "#2dd4bf"
    : state.isConnected
      ? "rgba(45, 212, 191, 0.35)"
      : "rgba(148, 163, 184, 0.25)";

  for (let x = 0; x <= width; x += 4) {
    const norm = x / width;
    const envelope = Math.sin(norm * Math.PI);
    const wave =
      Math.sin(norm * 14 + visualizerPhase * 1.4) *
      Math.cos(norm * 5 - visualizerPhase * 0.7);
    const y = midY + wave * teacherAmp * envelope;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Student Mic waveform (Amber)
  if (micAmp > 0) {
    ctx.beginPath();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle =
      state.micRms > 0.015 ? "#fbbf24" : "rgba(251, 191, 36, 0.4)";

    for (let x = 0; x <= width; x += 4) {
      const norm = x / width;
      const envelope = Math.sin(norm * Math.PI);
      const wave =
        Math.sin(norm * 20 - visualizerPhase * 1.8) *
        Math.sin(norm * 7 + visualizerPhase);
      const y = midY + wave * micAmp * envelope;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  requestAnimationFrame(renderVisualizer);
}

let sessionReadyAt = 0;
let lastServerResponseAt = 0;
let speechRecognition = null;
let pendingCommandTimer = null;
let lastFallbackCmdAt = 0;
let userRequestedStop = false;
let reconnectAttempts = 0;

function matchVoiceCommand(transcript) {
  const t = (transcript || "").toLowerCase().trim();
  if (!t) return null;

  // Interrupt / Repeat / Slower / Spelling commands (valid anytime, even while teacher speaks)
  if (/(repeat|again|dobara|phir se|fir se|wapas|vapas|रिपीट|दोबारा|फिर से)/i.test(t)) {
    return {
      id: "repeat",
      interrupts: true,
      label: "Repeat",
      prompt: "Student said 'repeat'. Immediately stop and repeat the exact previous phrase slowly and clearly.",
    };
  }
  if (/(iske pehle|pehle kya|pichla|last line|previous|इसके पहले|पिछला)/i.test(t)) {
    return {
      id: "previous",
      interrupts: true,
      label: "Iske pehle kya bola?",
      prompt: "Student asked 'iske pehle kya bola?'. Repeat the previous phrase clearly.",
    };
  }
  if (/(spelling|spell|speling|akshar|स्पेलिंग|अक्षर)/i.test(t)) {
    return {
      id: "spelling",
      interrupts: true,
      label: "Spelling batao",
      prompt: "Student asked 'spelling batao'. Spell out the difficult word from the last phrase letter by letter.",
    };
  }
  if (/(dheere|slow|slower|aaram se|aram se|धीरे|आराम से)/i.test(t)) {
    return {
      id: "slower",
      interrupts: true,
      label: "Dheere bolo",
      prompt: "Student said 'dheere bolo'. Speak more slowly and clearly, then repeat the last phrase.",
    };
  }
  if (/(pause|ruko|hold|wait|ek minute|stop|रुको|रुकिए|ठहरो)/i.test(t)) {
    return {
      id: "pause",
      interrupts: true,
      label: "Pause",
      prompt: "Student said 'ruko / pause'. Pause dictation and wait silently until the student says resume or next.",
    };
  }
  if (/(resume|continue|chalu|shuru|चालू|शुरू)/i.test(t)) {
    return {
      id: "resume",
      interrupts: false,
      label: "Resume",
      prompt: "Student said 'resume'. Continue dictating the next short phrase from the notes.",
    };
  }

  // Advance commands: support English, Hinglish phonetic ('ha', 'haa', 'han', 'haan'), and Devanagari ('हाँ', 'हां', 'आगे')
  if (
    /(?:^|\s)(next|aage|age|agla|haan|haa|ha|han|hmm|yes|done|ho gaya|hogaya|likh liya|ok|okay)(?=$|\s|[.,!?])|हाँ|हां|आगे|अगला|हो गया|लिख लिया/i.test(
      t
    )
  ) {
    return {
      id: "next",
      interrupts: false,
      label: "Haan / Next",
      prompt: "Student said 'haan / next'. Dictate the next short 6-10 word phrase from the notes, then pause silently.",
    };
  }

  return null;
}

function stopVoiceCommandAssist() {
  if (pendingCommandTimer) {
    clearTimeout(pendingCommandTimer);
    pendingCommandTimer = null;
  }
  if (speechRecognition) {
    const rec = speechRecognition;
    speechRecognition = null;
    rec.onend = null;
    rec.onerror = null;
    rec.onresult = null;
    try {
      rec.stop();
    } catch {
      // Ignore stop errors
    }
  }
}

function startVoiceCommandAssist() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || speechRecognition || !state.isConnected || state.isMuted) {
    return;
  }
  if (MODEL_CATALOG[state.model]?.supportsClientContent === false) {
    return;
  }

  try {
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-IN";
    rec.maxAlternatives = 2;

    rec.onresult = (event) => {
      if (!state.isConnected || state.isMuted || !client || !client.connected) return;
      const latest = event.results[event.results.length - 1];
      if (!latest) return;

      let matchedCmd = null;
      let matchedText = "";
      for (let alt = 0; alt < latest.length; alt++) {
        const txt = latest[alt]?.transcript || "";
        const cmd = matchVoiceCommand(txt);
        if (cmd) {
          matchedCmd = cmd;
          matchedText = txt;
          break;
        }
      }
      if (!matchedCmd) return;

      // Do not trigger 'next' from teacher's own speaker audio while teacher is speaking
      if (!matchedCmd.interrupts && state.teacherSpeaking) return;

      const detectedAt = Date.now();
      if (detectedAt - lastFallbackCmdAt < 1000) return;

      if (pendingCommandTimer) clearTimeout(pendingCommandTimer);

      // Give Gemini's native audio VAD 300ms to respond first; if it doesn't, send explicit cue
      pendingCommandTimer = setTimeout(() => {
        pendingCommandTimer = null;
        if (!state.isConnected || !client || !client.connected) return;
        if (lastServerResponseAt >= detectedAt - 150) return;

        lastFallbackCmdAt = Date.now();
        if (matchedCmd.interrupts && audioPlayer) {
          audioPlayer.interrupt();
        }
        if (matchedCmd.id === "pause") {
          state.isPaused = true;
          updateControlsEnabled();
          updateVisualizerActivity();
        } else if (matchedCmd.id === "next" || matchedCmd.id === "resume") {
          state.isPaused = false;
          if (matchedCmd.id === "next") advancePhraseTracker();
          updateControlsEnabled();
          updateVisualizerActivity();
        }
        appendOrUpdateTranscript("student", `${matchedText.trim()} (${matchedCmd.label})`, true);
        client.sendCommand(matchedCmd.prompt);
      }, 300);
    };

    rec.onerror = (ev) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        stopVoiceCommandAssist();
      }
    };

    rec.onend = () => {
      if (speechRecognition === rec && state.isConnected && !state.isMuted) {
        setTimeout(() => {
          if (speechRecognition === rec && state.isConnected && !state.isMuted) {
            try {
              rec.start();
            } catch {
              // Ignore restart race
            }
          }
        }, 250);
      }
    };

    speechRecognition = rec;
    rec.start();
  } catch {
    speechRecognition = null;
  }
}

// -------------------- Session Lifecycle --------------------
async function startSession() {
  if (!state.apiKey.trim()) {
    openSettings();
    showToast("Please paste your Gemini API Key first.", true);
    return;
  }

  showSessionError("");
  state.isConnecting = true;
  state.isPaused = false;
  sessionReadyAt = 0;
  lastServerResponseAt = 0;
  setStatus("connecting", "Connecting…");
  el.stageStateLabel.textContent = "Unlocking audio & connecting to Gemini Live…";
  updateControlsEnabled();

  try {
    // 0. Create & resume ONE shared AudioContext synchronously during user tap (critical for Android/iOS)
    if (!sharedAudioContext || sharedAudioContext.state === "closed") {
      sharedAudioContext = createSharedAudioContext();
    } else if (sharedAudioContext.state === "suspended") {
      sharedAudioContext.resume().catch(() => {});
    }

    // Acquire Screen Wake Lock so phone doesn't sleep while student writes
    acquireWakeLock();

    // 1. Initialize & resume AudioPlayer on the shared AudioContext
    let turnFinishedAwaitingChime = false;
    if (!audioPlayer) {
      audioPlayer = new AudioPlayer((playing, rms) => {
        const wasPlaying = state.teacherSpeaking;
        state.teacherSpeaking = playing;
        state.teacherRms = rms;
        if (audioStreamer && state.audioMode === "speaker") {
          audioStreamer.setEchoDucking(playing);
        }
        if (wasPlaying && !playing && turnFinishedAwaitingChime && !state.isPaused) {
          turnFinishedAwaitingChime = false;
          playReadyChime();
        }
        updateVisualizerActivity();
      });
    }
    await audioPlayer.resume(sharedAudioContext);
    audioPlayer.setVolume(Number(el.volumeSlider.value));

    // 2. Initialize & start 16kHz mic AudioStreamer on the SAME shared AudioContext
    if (!audioStreamer) {
      audioStreamer = new AudioStreamer(
        (base64PCM) => {
          if (client && client.connected && client.setupComplete) {
            // Suppress initial 400ms tap thump after setupComplete so initial greeting/notes aren't cut off
            if (sessionReadyAt && Date.now() - sessionReadyAt < 400) {
              return;
            }
            client.sendAudioChunk(base64PCM);
            if (client.totalAudioChunksSent % 10 === 1) {
              updatePacketStats();
            }
          }
        },
        (rms) => {
          state.micRms = rms;
          updateVisualizerActivity();
        }
      );
    }
    await audioStreamer.start(null, sharedAudioContext);
    audioStreamer.setMuted(state.isMuted);
    audioStreamer.setEchoDucking(false);

    const hwKhz = Math.round(sharedAudioContext.sampleRate / 1000);
    el.audioRouteChip.textContent = `Mic ${hwKhz}k→16k • Spk 24k→${hwKhz}k`;

    // 3. Connect Gemini Live WebSocket
    client = new GeminiLiveClient({
      apiKey: state.apiKey,
      model: state.model,
      voiceName: state.voiceName,
      silenceDurationMs: state.vadSilenceMs,
      audioMode: state.audioMode,
      initialNotes: el.notesInput.value,
      onStatusChange: (s) => {
        if (s === "connecting") setStatus("connecting", "Connecting…");
      },
      onSetupComplete: () => {
        sessionReadyAt = Date.now();
        turnFinishedAwaitingChime = false;
        state.isConnecting = false;
        state.isConnected = true;
        updateControlsEnabled();
        updateVisualizerActivity();
        updatePacketStats();
        startVoiceCommandAssist();

        const notes = el.notesInput.value.trim();
        if (notes && MODEL_CATALOG[state.model]?.supportsClientContent !== false) {
          client.sendNotesToTeacher(
            notes,
            state.currentPhraseIndex + 1,
            state.phrases
          );
          showToast(
            `Connected! Starting from Line ${state.currentPhraseIndex + 1}.`
          );
        } else if (MODEL_CATALOG[state.model]?.supportsClientContent !== false) {
          client.sendCommand(
            "Namaste Teacher! Greet me briefly in 1 short sentence and ask me to paste my notes or ask any question."
          );
          showToast("Connected! Speak anytime or paste notes.");
        } else {
          showToast("Connected in Full-Duplex mode! Speak anytime.");
        }
      },
      onAudio: (base64PCM) => {
        lastServerResponseAt = Date.now();
        turnFinishedAwaitingChime = false;
        if (pendingCommandTimer) {
          clearTimeout(pendingCommandTimer);
          pendingCommandTimer = null;
        }
        if (!state.isPaused && audioPlayer) {
          audioPlayer.play(base64PCM);
          if (client && client.totalAudioChunksReceived % 5 === 1) {
            updatePacketStats();
          }
        }
      },
      onOutputTranscription: ({ text, finished }) => {
        lastServerResponseAt = Date.now();
        if (pendingCommandTimer) {
          clearTimeout(pendingCommandTimer);
          pendingCommandTimer = null;
        }
        appendOrUpdateTranscript("teacher", text, finished);
      },
      onInputTranscription: ({ text, finished }) => {
        appendOrUpdateTranscript("student", text, finished);
        if (
          finished &&
          /\b(next|aage|age|haan|han|ho gaya|hogaya)\b/i.test(text || "")
        ) {
          advancePhraseTracker();
        }
      },
      onInterrupted: () => {
        lastServerResponseAt = Date.now();
        turnFinishedAwaitingChime = false;
        // Immediate barge-in flush: clear ring buffer instantly
        if (audioPlayer) {
          audioPlayer.interrupt();
        }
        if (audioStreamer) {
          audioStreamer.setEchoDucking(false);
        }
        state.teacherSpeaking = false;
        state.teacherRms = 0;
        finalizeOpenTranscripts();
        updateVisualizerActivity();
      },
      onTurnComplete: () => {
        finalizeOpenTranscripts();
        updateVisualizerActivity();
        updatePacketStats();
        if (audioPlayer) {
          audioPlayer.drain();
        }
        if (!state.isPaused) {
          if (!state.teacherSpeaking) {
            playReadyChime();
          } else {
            turnFinishedAwaitingChime = true;
          }
        }
      },
      onGoAway: () => {
        showToast(
          "Refreshing 10-min session seamlessly from your current line…",
          false
        );
        userRequestedStop = false;
        setTimeout(() => {
          if (state.isConnected && !userRequestedStop) {
            teardownSession(true, true);
            startSession();
          }
        }, 400);
      },
      onError: (err) => {
        console.error("Gemini Live Error:", err);
        const msg = err.message || "Connection error";
        showSessionError(msg);
        showToast(msg, true);
      },
      onClose: (info) => {
        const shouldAutoReconnect =
          !userRequestedStop &&
          info &&
          info.code &&
          info.code !== 1000 &&
          info.code !== 1008 &&
          reconnectAttempts < 2;
        if (info && info.code && info.code !== 1000) {
          showSessionError(
            `Disconnected (code ${info.code}${info.reason ? `: ${info.reason}` : ""})`
          );
        }
        teardownSession(false, shouldAutoReconnect);
        if (shouldAutoReconnect) {
          reconnectAttempts++;
          showToast(
            `Network dropped — reconnecting at Line ${state.currentPhraseIndex + 1}…`
          );
          setTimeout(() => {
            if (!userRequestedStop && !state.isConnected && !state.isConnecting) {
              startSession();
            }
          }, 1200);
        }
      },
    });

    await client.connect();
    reconnectAttempts = 0;
  } catch (err) {
    console.error("Failed to start session:", err);
    const msg = err.message || "Could not start session";
    showSessionError(msg);
    showToast(msg, true);
    teardownSession(true);
  }
}

function teardownSession(closeSocket = true, preserveReconnect = false) {
  stopVoiceCommandAssist();
  stopLiveVideo(true);
  if (!preserveReconnect) {
    releaseWakeLock();
  }
  state.isConnecting = false;
  state.isConnected = false;
  state.isPaused = false;
  state.teacherSpeaking = false;
  state.teacherRms = 0;
  state.micRms = 0;

  if (closeSocket && client) {
    client.disconnect(1000, "User stopped session");
  }
  client = null;

  if (audioStreamer) {
    audioStreamer.stop();
  }
  if (audioPlayer) {
    audioPlayer.interrupt();
  }

  finalizeOpenTranscripts();
  updateControlsEnabled();
  updateVisualizerActivity();
}

// -------------------- Live Camera & Screen Share --------------------
function ensureLiveVideoStreamer() {
  if (!liveVideoStreamer) {
    liveVideoStreamer = new LiveVideoStreamer({
      onFrame: (base64Jpeg) => {
        if (client && client.connected && client.setupComplete) {
          client.sendVideoFrame(base64Jpeg, "image/jpeg");
          updatePacketStats();
        }
      },
      onEnded: (endedMode) => {
        state.videoMode = null;
        updateControlsEnabled();
        updatePacketStats();
        showToast(
          endedMode === "screen" ? "Screen share stopped." : "Live camera stopped."
        );
      },
      onError: (err) => {
        console.error("Live video frame error:", err);
      },
    });
  }
  return liveVideoStreamer;
}

function stopLiveVideo(silent = false) {
  if (liveVideoStreamer) {
    liveVideoStreamer.stop({ silent });
  }
  state.videoMode = null;
  if (!silent) {
    updateControlsEnabled();
    updatePacketStats();
  }
}

async function startLiveCamera(facingMode = state.cameraFacing) {
  if (!state.isConnected) {
    showToast("Start the dictation session first.", true);
    return;
  }
  const streamer = ensureLiveVideoStreamer();
  state.cameraFacing = facingMode === "user" ? "user" : "environment";
  try {
    await streamer.startCamera(el.liveVideoPreview, state.cameraFacing);
    state.videoMode = "camera";
    updateControlsEnabled();
    updatePacketStats();
    showToast("Live Camera active — show your notebook or book to Teacher!");
  } catch (err) {
    state.videoMode = null;
    updateControlsEnabled();
    showToast(err?.message || "Could not access camera.", true);
  }
}

async function startLiveScreenShare() {
  if (!state.isConnected) {
    showToast("Start the dictation session first.", true);
    return;
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    showToast(
      "Screen Share is not supported in this browser — use Live Camera instead!",
      true
    );
    return;
  }
  const streamer = ensureLiveVideoStreamer();
  try {
    await streamer.startScreenShare(el.liveVideoPreview);
    state.videoMode = "screen";
    updateControlsEnabled();
    updatePacketStats();
    showToast("Screen Share active — Teacher can now read your shared screen!");
  } catch (err) {
    state.videoMode = null;
    updateControlsEnabled();
    if (err?.name !== "AbortError" && err?.name !== "NotAllowedError") {
      showToast(err?.message || "Could not start screen share.", true);
    } else {
      showToast("Screen share cancelled.");
    }
  }
}

// -------------------- Camera Photo OCR --------------------
function resizeImageFileToBase64(file, maxDim = 1600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve(dataUrl.split(",")[1]);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// -------------------- Modal Controls --------------------
function openSettings() {
  syncSettingsUI();
  el.settingsModal.hidden = false;
  el.apiKeyInput.focus();
}

function closeSettings() {
  el.settingsModal.hidden = true;
}

// -------------------- Event Listeners --------------------
el.sessionToggleBtn.addEventListener("click", () => {
  if (state.isConnecting) return;
  if (state.isConnected) {
    userRequestedStop = true;
    reconnectAttempts = 0;
    teardownSession(true);
    showToast("Session ended.");
  } else {
    userRequestedStop = false;
    reconnectAttempts = 0;
    startSession();
  }
});

el.muteMicBtn.addEventListener("click", () => {
  if (!state.isConnected || !audioStreamer) return;
  state.isMuted = !state.isMuted;
  audioStreamer.setMuted(state.isMuted);
  if (state.isMuted) {
    stopVoiceCommandAssist();
  } else {
    startVoiceCommandAssist();
  }
  updateControlsEnabled();
  updateVisualizerActivity();
  showToast(state.isMuted ? "Microphone muted" : "Microphone active");
});

el.sendNotesBtn.addEventListener("click", () => {
  if (!client || !client.connected) {
    showToast("Start the dictation session first.", true);
    return;
  }
  const notes = el.notesInput.value.trim();
  if (!notes) {
    showToast("Paste your study notes first.", true);
    el.notesInput.focus();
    return;
  }
  if (audioPlayer) {
    audioPlayer.interrupt();
  }
  state.currentPhraseIndex = 0;
  renderPhraseTracker();
  const ok = client.sendNotesToTeacher(notes, 1, state.phrases);
  if (ok) {
    showToast("Notes sent to teacher!");
  } else {
    showToast("Restart session to load new notes in Duplex 1 mode.", true);
  }
});

el.askTeacherForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!client || !client.connected) return;
  const query = el.askTeacherInput.value.trim();
  if (!query) return;
  if (audioPlayer) {
    audioPlayer.interrupt();
  }
  appendOrUpdateTranscript("student", query, true);
  client.sendCommand(query);
  el.askTeacherInput.value = "";
});

// In-App Multi-Page Photo Scan (OCR)
el.cameraOcrBtn.addEventListener("click", () => {
  if (!state.apiKey.trim()) {
    openSettings();
    showToast("Add your Gemini API Key first to use Photo Scan.", true);
    return;
  }
  el.cameraOcrInput.value = "";
  el.cameraOcrInput.click();
});

el.cameraOcrInput.addEventListener("change", async () => {
  const files = el.cameraOcrInput.files
    ? Array.from(el.cameraOcrInput.files).slice(0, 4)
    : [];
  if (files.length === 0) return;

  el.cameraOcrBtn.disabled = true;
  const extractedPages = [];

  try {
    for (let i = 0; i < files.length; i++) {
      el.cameraOcrLabel.textContent =
        files.length > 1 ? `Scanning ${i + 1}/${files.length}…` : "Scanning…";
      const base64Jpeg = await resizeImageFileToBase64(files[i]);
      const pageText = await extractNotesFromImageBase64(
        state.apiKey,
        base64Jpeg
      );
      if (pageText) extractedPages.push(pageText);
    }

    const combined = extractedPages.join("\n\n").trim();
    if (!combined) {
      showToast("No readable text found in selected photos.", true);
      return;
    }

    const existing = el.notesInput.value.trim();
    if (el.appendOcrCheck.checked && existing) {
      el.notesInput.value = `${existing}\n\n${combined}`;
    } else {
      el.notesInput.value = combined;
      state.currentPhraseIndex = 0;
    }

    if (!el.chapterTitleInput.value.trim()) {
      el.chapterTitleInput.value = `Scanned Notes (${new Date().toLocaleDateString()})`;
      localStorage.setItem(
        STORAGE_KEYS.CURRENT_TITLE,
        el.chapterTitleInput.value
      );
    }

    updateNotesStats();
    showToast(
      `Extracted ${files.length} ${files.length === 1 ? "page" : "pages"}! Ready to dictate or share.`
    );
  } catch (err) {
    console.error("Photo OCR error:", err);
    showToast(err.message || "Could not scan photo.", true);
  } finally {
    el.cameraOcrBtn.disabled = false;
    el.cameraOcrLabel.textContent = "Photo Scan (1–4 Pages)";
  }
});

// -------------------- Chapter Save & Share Link --------------------
function encodeChapterToHash(title, notes) {
  const payload = JSON.stringify({ t: title || "", n: notes || "" });
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeChapterFromHash(hashStr) {
  if (!hashStr || !hashStr.includes("hw=")) return null;
  try {
    const raw = hashStr.split("hw=")[1].split("&")[0];
    if (!raw) return null;
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "===".slice((b64.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonText = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonText);
    if (parsed && typeof parsed.n === "string") {
      return {
        title: typeof parsed.t === "string" ? parsed.t : "",
        notes: parsed.n,
      };
    }
  } catch (err) {
    console.warn("Invalid shared chapter hash:", err);
  }
  return null;
}

function loadSavedChapters() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CHAPTERS);
    const list = raw ? JSON.parse(raw) : [];
    state.savedChapters = Array.isArray(list) ? list : [];
  } catch {
    state.savedChapters = [];
  }
  renderSavedChapters();
}

function persistSavedChapters() {
  localStorage.setItem(
    STORAGE_KEYS.CHAPTERS,
    JSON.stringify(state.savedChapters)
  );
  renderSavedChapters();
}

function renderSavedChapters() {
  const list = state.savedChapters;
  el.savedChaptersBox.hidden = list.length === 0;
  el.savedChaptersCount.textContent = `${list.length} saved`;
  el.savedChaptersList.innerHTML = "";

  list.forEach((item) => {
    const chip = document.createElement("div");
    chip.className = "chapter-chip";
    if (item.id === state.activeChapterId) {
      chip.classList.add("is-current");
    }

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "chapter-chip-load";
    loadBtn.textContent = item.title;
    loadBtn.addEventListener("click", () => {
      state.activeChapterId = item.id;
      el.chapterTitleInput.value = item.title;
      el.notesInput.value = item.notes;
      localStorage.setItem(STORAGE_KEYS.CURRENT_TITLE, item.title);
      state.currentPhraseIndex = 0;
      updateNotesStats();
      renderSavedChapters();
      showToast(`Loaded "${item.title}"`);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "chapter-chip-del";
    delBtn.setAttribute("aria-label", `Delete ${item.title}`);
    delBtn.textContent = "×";
    delBtn.addEventListener("click", () => {
      state.savedChapters = state.savedChapters.filter((c) => c.id !== item.id);
      if (state.activeChapterId === item.id) state.activeChapterId = null;
      persistSavedChapters();
      showToast(`Removed "${item.title}"`);
    });

    chip.appendChild(loadBtn);
    chip.appendChild(delBtn);
    el.savedChaptersList.appendChild(chip);
  });
}

el.chapterTitleInput.addEventListener("input", () => {
  localStorage.setItem(
    STORAGE_KEYS.CURRENT_TITLE,
    el.chapterTitleInput.value
  );
});

el.saveChapterBtn.addEventListener("click", () => {
  const notes = el.notesInput.value.trim();
  if (!notes) {
    showToast("Paste or scan notes before saving a chapter.", true);
    el.notesInput.focus();
    return;
  }
  const title =
    el.chapterTitleInput.value.trim() ||
    `Chapter ${state.savedChapters.length + 1}`;
  el.chapterTitleInput.value = title;
  localStorage.setItem(STORAGE_KEYS.CURRENT_TITLE, title);

  const existing = state.savedChapters.find(
    (c) => c.title.toLowerCase() === title.toLowerCase()
  );
  if (existing) {
    existing.notes = notes;
    existing.updatedAt = Date.now();
    state.activeChapterId = existing.id;
  } else {
    const newItem = {
      id: `ch_${Date.now()}`,
      title,
      notes,
      updatedAt: Date.now(),
    };
    state.savedChapters.unshift(newItem);
    state.activeChapterId = newItem.id;
  }
  persistSavedChapters();
  showToast(`Saved "${title}" locally!`);
});

el.shareChapterBtn.addEventListener("click", async () => {
  const notes = el.notesInput.value.trim();
  if (!notes) {
    showToast("Paste or scan notes before sharing.", true);
    el.notesInput.focus();
    return;
  }
  const title = el.chapterTitleInput.value.trim() || "Study Notes";
  const encoded = encodeChapterToHash(title, notes);
  const shareUrl = `${window.location.origin}${window.location.pathname}#hw=${encoded}`;

  if (navigator.share) {
    try {
      await navigator.share({
        title: `Homework Notes: ${title}`,
        text: `Open "${title}" in AI Dictation Teacher:`,
        url: shareUrl,
      });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }

  try {
    await navigator.clipboard.writeText(shareUrl);
    showToast(`Share link copied for "${title}"!`);
  } catch {
    window.location.hash = `hw=${encoded}`;
    showToast("Link ready in address bar — copy & share with classmates!");
  }
});

// Google Lens Launcher & Clipboard Paste
el.googleLensBtn.addEventListener("click", (e) => {
  const isAndroid = /Android/i.test(navigator.userAgent || "");
  if (isAndroid) {
    e.preventDefault();
    window.location.href =
      "intent://lens.google.com/#Intent;scheme=https;package=com.google.ar.lens;S.browser_fallback_url=https%3A%2F%2Flens.google.com%2F;end";
  }
});

el.pasteNotesBtn.addEventListener("click", async () => {
  try {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      el.notesInput.focus();
      showToast("Tap inside the notes box and press Paste.", false);
      return;
    }
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      showToast("Clipboard is empty — copy text in Google Lens first.", true);
      return;
    }
    const existing = el.notesInput.value.trim();
    if (el.appendOcrCheck.checked && existing) {
      el.notesInput.value = `${existing}\n\n${text.trim()}`;
    } else {
      el.notesInput.value = text.trim();
      state.currentPhraseIndex = 0;
    }
    updateNotesStats();
    showToast("Scanned notes pasted! Tap Send Notes to Teacher.");
  } catch {
    el.notesInput.focus();
    showToast("Clipboard permission blocked — tap inside notes & paste.", false);
  }
});

// Quick Fallback Controls
el.btnRepeatLast.addEventListener("click", () => {
  if (!client || !client.connected) return;
  if (audioPlayer) audioPlayer.interrupt();
  client.sendCommand("Repeat the exact previous phrase slowly.");
});

el.btnSlower.addEventListener("click", () => {
  if (!client || !client.connected) return;
  if (audioPlayer) audioPlayer.interrupt();
  client.sendCommand("Dheere bolo, please speak slower and pause longer.");
});

el.btnNextLine.addEventListener("click", () => {
  if (!client || !client.connected) return;
  if (audioPlayer) audioPlayer.interrupt();
  state.isPaused = false;
  advancePhraseTracker();
  updateControlsEnabled();
  updateVisualizerActivity();
  const nextPhrase = state.phrases[state.currentPhraseIndex];
  if (nextPhrase) {
    client.sendCommand(
      `Ho gaya, aage phrase [${state.currentPhraseIndex + 1}]: "${nextPhrase}" dictate karo.`
    );
  } else {
    client.sendCommand("Ho gaya, aage next phrase dictate karo.");
  }
});

el.btnPauseResume.addEventListener("click", () => {
  if (!client || !client.connected) return;
  state.isPaused = !state.isPaused;
  if (state.isPaused) {
    if (audioPlayer) audioPlayer.interrupt();
    client.sendCommand("Please pause dictation and wait silently until I tell you to resume.");
  } else {
    client.sendCommand("Resume dictation please, next phrase.");
  }
  updateControlsEnabled();
  updateVisualizerActivity();
});

el.btnSpellWord.addEventListener("click", () => {
  if (!client || !client.connected) return;
  if (audioPlayer) audioPlayer.interrupt();
  client.sendCommand("Spelling batao — please spell out the difficult word in the last phrase letter by letter.");
});

el.btnPreviousLine.addEventListener("click", () => {
  if (!client || !client.connected) return;
  if (audioPlayer) audioPlayer.interrupt();
  client.sendCommand("Iske pehle kya bola? Please repeat the previous phrase clearly.");
});

el.volumeSlider.addEventListener("input", () => {
  if (audioPlayer) {
    audioPlayer.setVolume(Number(el.volumeSlider.value));
  }
});

// Notes Input Actions
el.notesInput.addEventListener("input", updateNotesStats);

el.loadSampleBtn.addEventListener("click", () => {
  const sample = SAMPLE_NOTES_LIST[state.sampleIndex % SAMPLE_NOTES_LIST.length];
  state.sampleIndex++;
  el.chapterTitleInput.value = sample.title;
  localStorage.setItem(STORAGE_KEYS.CURRENT_TITLE, sample.title);
  el.notesInput.value = sample.text;
  state.currentPhraseIndex = 0;
  updateNotesStats();
  showToast(`Loaded sample: ${sample.title}`);
});

el.clearNotesBtn.addEventListener("click", () => {
  el.chapterTitleInput.value = "";
  localStorage.removeItem(STORAGE_KEYS.CURRENT_TITLE);
  el.notesInput.value = "";
  state.currentPhraseIndex = 0;
  state.activeChapterId = null;
  renderSavedChapters();
  updateNotesStats();
});

el.clearCaptionsBtn.addEventListener("click", () => {
  finalizeOpenTranscripts();
  el.currentPhraseText.textContent = "Waiting for teacher to begin dictating…";
  el.transcriptFeed.innerHTML =
    '<div class="transcript-empty">Spoken phrases and your voice cues will appear here as live captions so you can double-check any missed word.</div>';
});

// Settings Modal Events
el.openSettingsBtn.addEventListener("click", openSettings);
el.bannerAddKeyBtn.addEventListener("click", openSettings);
el.closeSettingsBtn.addEventListener("click", closeSettings);

el.settingsModal.addEventListener("click", (e) => {
  if (e.target === el.settingsModal) closeSettings();
});

el.toggleKeyVisibilityBtn.addEventListener("click", () => {
  const isPwd = el.apiKeyInput.type === "password";
  el.apiKeyInput.type = isPwd ? "text" : "password";
  el.toggleKeyVisibilityBtn.textContent = isPwd ? "Hide" : "Show";
});

el.clearKeyBtn.addEventListener("click", () => {
  state.apiKey = "";
  localStorage.removeItem(STORAGE_KEYS.API_KEY);
  el.apiKeyInput.value = "";
  syncSettingsUI();
  showToast("Saved API Key cleared.");
});

el.settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  state.apiKey = el.apiKeyInput.value.trim();
  state.model = el.modelSelect.value;
  state.voiceName = el.voiceSelect.value;
  state.vadSilenceMs = Number(el.vadSilenceSelect.value);
  state.audioMode = el.audioModeSelect.value;
  state.readyChime = el.readyChimeCheck.checked;

  if (state.apiKey) {
    localStorage.setItem(STORAGE_KEYS.API_KEY, state.apiKey);
  } else {
    localStorage.removeItem(STORAGE_KEYS.API_KEY);
  }
  localStorage.setItem(STORAGE_KEYS.MODEL, state.model);
  localStorage.setItem(STORAGE_KEYS.VOICE, state.voiceName);
  localStorage.setItem(STORAGE_KEYS.VAD_SILENCE, String(state.vadSilenceMs));
  localStorage.setItem(STORAGE_KEYS.AUDIO_MODE, state.audioMode);
  localStorage.setItem(STORAGE_KEYS.READY_CHIME, String(state.readyChime));

  syncSettingsUI();
  updateControlsEnabled();
  closeSettings();
  showToast(
    state.isConnected
      ? "Settings saved — restart session to apply model/voice/audio mode."
      : "Settings saved!"
  );
});

function applySharedChapterFromUrl() {
  const shared = decodeChapterFromHash(window.location.hash);
  if (!shared) return false;
  el.chapterTitleInput.value = shared.title || "Shared Chapter";
  el.notesInput.value = shared.notes;
  localStorage.setItem(STORAGE_KEYS.CURRENT_TITLE, el.chapterTitleInput.value);
  state.currentPhraseIndex = 0;
  updateNotesStats();
  showToast(`Loaded shared chapter: "${el.chapterTitleInput.value}"`);
  return true;
}

window.addEventListener("hashchange", () => {
  applySharedChapterFromUrl();
});

// Live Camera, Screen Share & PWA Install Events
el.cameraStreamBtn.addEventListener("click", () => {
  if (state.videoMode === "camera") {
    stopLiveVideo(false);
  } else {
    startLiveCamera(state.cameraFacing);
  }
});

el.flipCameraBtn.addEventListener("click", () => {
  if (state.videoMode !== "camera") return;
  const nextFacing = state.cameraFacing === "environment" ? "user" : "environment";
  startLiveCamera(nextFacing);
});

el.screenShareBtn.addEventListener("click", () => {
  if (state.videoMode === "screen") {
    stopLiveVideo(false);
  } else {
    startLiveScreenShare();
  }
});

el.stopVideoBtn.addEventListener("click", () => {
  stopLiveVideo(false);
});

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  el.installAppBtn.hidden = false;
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  el.installAppBtn.hidden = true;
  showToast("AI Dictation Teacher installed as an app!");
});

el.installAppBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try {
    await deferredInstallPrompt.userChoice;
  } catch {
    // Ignore cancel
  }
  deferredInstallPrompt = null;
  el.installAppBtn.hidden = true;
});

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration skipped:", err);
    });
  });
}

// -------------------- Init --------------------
function init() {
  registerServiceWorker();
  loadSavedChapters();
  const loadedFromLink = applySharedChapterFromUrl();
  if (!loadedFromLink) {
    const savedTitle = localStorage.getItem(STORAGE_KEYS.CURRENT_TITLE);
    const savedNotes = localStorage.getItem(STORAGE_KEYS.NOTES);
    if (savedNotes !== null) {
      el.notesInput.value = savedNotes;
      el.chapterTitleInput.value = savedTitle || "";
    } else {
      el.chapterTitleInput.value = SAMPLE_NOTES_LIST[0].title;
      el.notesInput.value = SAMPLE_NOTES_LIST[0].text;
    }
    updateNotesStats();
  }
  syncSettingsUI();
  updateControlsEnabled();
  updateVisualizerActivity();
  requestAnimationFrame(renderVisualizer);
}

init();
