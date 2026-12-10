export class SoundEffects {
  constructor() {
    this.enabled = true;
    this.context = null;
    this.button = document.getElementById("btn-sound-toggle");
    this.ambienceSource = null;
    this.ambienceGain = null;
    this.ambienceFilter = null;

    this.button?.addEventListener("click", (event) => {
      event.stopPropagation();
      this.enabled = !this.enabled;
      this.syncButton();
      if (!this.enabled) this.stopTrainAmbience();
      if (this.enabled) {
        this.ensureContext();
        this.play("on");
      }
    });

    // iOS Safariでは最初の操作後にAudioContextを再開する。
    const unlock = () => this.ensureContext();
    document.addEventListener("pointerdown", unlock, { once: true, capture: true });
    document.addEventListener("keydown", unlock, { once: true, capture: true });

    // ボタンの種類に応じて、外部音源を使わない短い効果音を鳴らす。
    document.addEventListener("click", (event) => {
      const button = event.target?.closest?.("button");
      if (!button || button.disabled || button.id === "btn-sound-toggle") return;
      this.play(button.dataset.sound || "ui");
    });

    this.syncButton();
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      try {
        this.context = new AudioContextClass();
      } catch {
        return null;
      }
    }
    if (this.context.state === "suspended") {
      this.context.resume().catch(() => {});
    }
    return this.context;
  }

  syncButton() {
    if (!this.button) return;
    this.button.textContent = this.enabled ? "🔊 音 ON" : "🔇 音 OFF";
    this.button.setAttribute("aria-pressed", String(this.enabled));
    this.button.classList.toggle("is-muted", !this.enabled);
  }

  tone(frequency, startAt, duration, options = {}) {
    const context = this.context;
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const volume = Math.max(0.001, Math.min(0.16, options.volume ?? 0.055));
    const endAt = startAt + Math.max(0.025, duration);

    oscillator.type = options.wave || "sine";
    oscillator.frequency.setValueAtTime(Math.max(35, frequency), startAt);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(35, options.endFrequency),
        endAt
      );
    }

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(endAt + 0.02);
  }

  noise(duration = 0.04, volume = 0.025, frequency = 1800) {
    const context = this.context;
    if (!context) return;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "lowpass";
    filter.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start();
    source.stop(context.currentTime + duration + 0.01);
  }

  createTrainAmbienceBuffer(context) {
    const sampleRate = context.sampleRate;
    const seconds = 2.4;
    const frameCount = Math.floor(sampleRate * seconds);
    const buffer = context.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < frameCount; i++) {
      const time = i / sampleRate;
      const beat = time % 0.4;
      const clackEnvelope = beat < 0.014 ? 1 - beat / 0.014 : 0;
      const rumble = Math.sin(time * Math.PI * 2 * 43) * 0.025
        + Math.sin(time * Math.PI * 2 * 71) * 0.012;
      const clack = clackEnvelope * (Math.random() * 2 - 1) * 0.23;
      const noise = (Math.random() * 2 - 1) * 0.045;
      const fade = Math.min(1, i / (sampleRate * 0.035), (frameCount - i) / (sampleRate * 0.035));
      data[i] = (rumble + clack + noise) * Math.max(0, fade);
    }
    return buffer;
  }

  setTrainRunning(isRunning, speed = 0, isInTunnel = false) {
    if (!this.enabled || !isRunning || speed < 3) {
      this.stopTrainAmbience();
      return;
    }
    const context = this.ensureContext();
    if (!context) return;

    if (!this.ambienceSource) {
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      source.buffer = this.createTrainAmbienceBuffer(context);
      source.loop = true;
      filter.type = "lowpass";
      filter.frequency.value = isInTunnel ? 380 : 950;
      filter.Q.value = 0.65;
      gain.gain.value = 0.0001;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start();
      this.ambienceSource = source;
      this.ambienceFilter = filter;
      this.ambienceGain = gain;
    }

    const volume = Math.min(0.043, 0.008 + Math.min(360, speed) / 11000);
    this.ambienceGain.gain.setTargetAtTime(volume, context.currentTime, 0.42);
    this.ambienceFilter.frequency.setTargetAtTime(isInTunnel ? 380 : 950, context.currentTime, 0.32);
  }

  stopTrainAmbience() {
    if (!this.ambienceSource) return;
    const source = this.ambienceSource;
    const gain = this.ambienceGain;
    const context = this.context;
    this.ambienceSource = null;
    this.ambienceGain = null;
    this.ambienceFilter = null;
    if (gain && context) {
      gain.gain.setTargetAtTime(0.0001, context.currentTime, 0.06);
      try {
        source.stop(context.currentTime + 0.28);
      } catch {
        // The source may already be stopping.
      }
    } else {
      try { source.stop(); } catch {}
    }
  }

  play(kind = "ui") {
    if (!this.enabled) return;
    const context = this.ensureContext();
    if (!context) return;
    const now = context.currentTime + 0.008;
    const note = (frequency, offset, duration, options = {}) =>
      this.tone(frequency, now + offset, duration, options);

    switch (kind) {
      case "stamp":
        this.noise(0.055, 0.045, 900);
        note(145, 0, 0.11, { wave: "triangle", endFrequency: 72, volume: 0.075 });
        note(620, 0.075, 0.15, { volume: 0.045 });
        note(820, 0.12, 0.19, { volume: 0.035 });
        break;
      case "camera":
        this.noise(0.035, 0.06, 2600);
        note(1180, 0.012, 0.04, { wave: "square", volume: 0.018 });
        note(680, 0.055, 0.14, { volume: 0.035, endFrequency: 420 });
        break;
      case "gate":
        note(520, 0, 0.12, { volume: 0.045 });
        note(760, 0.09, 0.18, { volume: 0.045 });
        break;
      case "board":
        note(440, 0, 0.1, { volume: 0.04 });
        note(660, 0.08, 0.14, { volume: 0.04 });
        break;
      case "depart":
        note(392, 0, 0.19, { volume: 0.045 });
        note(523.25, 0.17, 0.24, { volume: 0.05 });
        break;
      case "arrive":
        note(659.25, 0, 0.14, { volume: 0.045 });
        note(523.25, 0.14, 0.16, { volume: 0.045 });
        note(392, 0.3, 0.22, { volume: 0.05 });
        break;
      case "pass":
        note(880, 0, 0.075, { volume: 0.025 });
        break;
      case "purchase":
        note(523.25, 0, 0.12, { volume: 0.04 });
        note(659.25, 0.1, 0.14, { volume: 0.04 });
        note(783.99, 0.22, 0.2, { volume: 0.045 });
        break;
      case "meal":
        note(392, 0, 0.16, { volume: 0.035 });
        note(494, 0.14, 0.2, { volume: 0.04 });
        break;
      case "rest":
        note(330, 0, 0.22, { volume: 0.03 });
        note(440, 0.2, 0.25, { volume: 0.03 });
        break;
      case "hotel":
        note(440, 0, 0.2, { volume: 0.035 });
        note(554.37, 0.18, 0.2, { volume: 0.04 });
        note(659.25, 0.36, 0.28, { volume: 0.04 });
        break;
      case "on":
        note(660, 0, 0.1, { volume: 0.035 });
        note(880, 0.09, 0.14, { volume: 0.035 });
        break;
      case "off":
        note(660, 0, 0.12, { volume: 0.025, endFrequency: 390 });
        break;
      default:
        note(620, 0, 0.045, { volume: 0.022 });
        break;
    }
  }
}
