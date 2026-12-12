"use client";

// Sonar sounds, synthesised with Web Audio so there are no audio files to ship.
// Browsers only allow sound after a user gesture, so unlock() is called from the
// click or submit that starts a run.

const KEY = "spotscore-muted";
let ctx: AudioContext | null = null;
let muted = false;

export function isMuted(): boolean {
  return muted;
}

export function loadMuted(): boolean {
  try {
    muted = window.localStorage.getItem(KEY) === "1";
  } catch {
    muted = false;
  }
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    window.localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    // private browsing: the choice just does not persist
  }
}

export function unlock(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(freq: number, endFreq: number, start: number, length: number, volume: number, echo: boolean) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (echo) {
    // A quiet repeat gives the ping its underwater tail.
    const delay = ctx.createDelay(1);
    const feedback = ctx.createGain();
    delay.delayTime.value = 0.19;
    feedback.gain.value = 0.32;
    gain.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    feedback.connect(ctx.destination);
  }
  osc.start(t);
  osc.stop(t + length + 0.05);
}

/** Two rising notes: the whole area is done. */
export function chime(): void {
  tone(880, 880, 0, 0.5, 0.1, false);
  tone(1320, 1320, 0.16, 0.9, 0.11, true);
}
