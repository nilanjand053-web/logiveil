import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, 'seed-media');
fs.mkdirSync(outDir, { recursive: true });

function writeWav(filePath, samples, sampleRate = 22050) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buffer);
}

function softTone(freq, t, duration, harmonic = 0.25) {
  if (t < 0 || t > duration) return 0;
  const attack = Math.min(1, t / 0.08);
  const decay = Math.exp((-2.2 * t) / duration);
  const env = attack * decay * Math.min(1, (duration - t) / 0.08);
  return (
    env *
    (Math.sin(2 * Math.PI * freq * t) +
      harmonic * Math.sin(2 * Math.PI * freq * 2 * t) +
      harmonic * 0.35 * Math.sin(2 * Math.PI * freq * 3 * t))
  );
}

const sr = 22050;

// 1. Late-night warm electric piano reflection (14s)
{
  const dur = 14;
  const len = Math.floor(sr * dur);
  const out = new Float32Array(len);
  const chords = [
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 392.0], // G
    [164.81, 246.94, 293.66, 329.63], // Em7
  ];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const chordIdx = Math.floor(t / 3.5) % chords.length;
    const ct = t % 3.5;
    let sum = 0;
    chords[chordIdx].forEach((f, idx) => {
      sum += softTone(f, ct - idx * 0.14, 3.2, 0.18) * 0.16;
    });
    // Gentle vinyl shimmer
    sum += (Math.sin(2 * Math.PI * 523.25 * (t % 1.75)) * Math.exp(-3 * (t % 1.75))) * 0.04;
    const masterFade = Math.min(1, t / 0.4) * Math.min(1, (dur - t) / 1.0);
    out[i] = sum * masterFade;
  }
  writeWav(path.join(outDir, 'midnight-memo.wav'), out, sr);
}

// 2. Storyteller rooftop acoustic arpeggio (12s)
{
  const dur = 12;
  const len = Math.floor(sr * dur);
  const out = new Float32Array(len);
  const notes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23, 440.0, 523.25, 440.0, 349.23];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let sum = 0;
    for (let k = 0; k < 24; k++) {
      const start = k * 0.48;
      if (t >= start && t <= start + 1.8) {
        const f = notes[k % notes.length];
        sum += softTone(f, t - start, 1.8, 0.22) * 0.2;
      }
    }
    const masterFade = Math.min(1, t / 0.3) * Math.min(1, (dur - t) / 0.9);
    out[i] = sum * masterFade;
  }
  writeWav(path.join(outDir, 'rooftop-story.wav'), out, sr);
}

// 3. Quick playful marimba-like voice note reply (7s)
{
  const dur = 7;
  const len = Math.floor(sr * dur);
  const out = new Float32Array(len);
  const melody = [
    [0.0, 392.0], [0.22, 493.88], [0.44, 587.33], [0.75, 523.25],
    [1.1, 659.25], [1.45, 587.33], [1.85, 493.88], [2.25, 392.0],
    [2.7, 440.0], [2.95, 523.25], [3.2, 659.25], [3.6, 783.99],
    [4.1, 659.25], [4.45, 587.33], [4.85, 523.25], [5.3, 392.0],
  ];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let sum = 0;
    for (const [start, freq] of melody) {
      if (t >= start && t <= start + 0.65) {
        sum += softTone(freq, t - start, 0.65, 0.12) * 0.26;
      }
    }
    const masterFade = Math.min(1, t / 0.15) * Math.min(1, (dur - t) / 0.6);
    out[i] = sum * masterFade;
  }
  writeWav(path.join(outDir, 'funny-note.wav'), out, sr);
}

console.log('Generated 3 sample WAV audio files in', outDir);
