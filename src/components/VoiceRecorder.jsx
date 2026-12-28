import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, Trash2, Play, Pause } from 'lucide-react';
import { formatDuration } from '../lib/constants.js';

export function VoiceRecorder({ value, onChange, compact = false }) {
  // value = { file: File|Blob, url: string, duration: number, waveform: number[] } | null
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState(() => Array(24).fill(0.18));
  const [error, setError] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const samplesRef = useRef([]);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const timerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const startTsRef = useRef(0);
  const previewAudioRef = useRef(null);
  const fileInputRef = useRef(null);

  const cleanupRecording = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupRecording();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, []);

  const startRecording = async () => {
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone recording is not supported in this browser. You can upload an audio file instead.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      samplesRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      // Live visualizer via AudioContext
      const AudioContextCls = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioContextCls();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((s, v) => s + v, 0) / (data.length * 255);
        const clamped = Math.max(0.14, Math.min(1, avg * 1.9));
        samplesRef.current.push(clamped);
        setLevels((prev) => [...prev.slice(1), clamped]);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const dur = Math.max(1, (Date.now() - startTsRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type });
        const url = URL.createObjectURL(blob);

        // Downsample recorded levels into 44 bars
        const raw = samplesRef.current;
        const barCount = compact ? 32 : 44;
        const wf = [];
        for (let i = 0; i < barCount; i++) {
          const idx = Math.floor((i / barCount) * raw.length);
          wf.push(Number((raw[idx] || 0.3).toFixed(2)));
        }

        cleanupRecording();
        setRecording(false);
        onChange({ file, url, duration: dur, waveform: wf });
      };

      startTsRef.current = Date.now();
      setElapsed(0);
      setRecording(true);
      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startTsRef.current) / 1000));
      }, 250);
      recorder.start();
    } catch {
      cleanupRecording();
      setRecording(false);
      setError('Could not access microphone. Please allow mic permission or upload an audio file.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      setError('Please pick an audio file (MP3, WAV, M4A, OGG, or WebM).');
      return;
    }
    setError('');
    const url = URL.createObjectURL(file);
    const probe = new Audio(url);
    probe.addEventListener('loadedmetadata', () => {
      const dur = Number.isFinite(probe.duration) ? probe.duration : 0;
      const wf = Array.from({ length: compact ? 32 : 44 }, (_, i) =>
        Number((0.22 + 0.65 * Math.abs(Math.sin(i * 0.42 + (file.size % 9)))).toFixed(2))
      );
      onChange({ file, url, duration: dur, waveform: wf });
    });
    probe.addEventListener('error', () => {
      onChange({ file, url, duration: 0, waveform: Array(compact ? 32 : 44).fill(0.45) });
    });
  };

  const togglePreview = () => {
    if (!value?.url) return;
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio(value.url);
      previewAudioRef.current.addEventListener('ended', () => setPreviewPlaying(false));
    }
    if (previewPlaying) {
      previewAudioRef.current.pause();
      setPreviewPlaying(false);
    } else {
      previewAudioRef.current.src = value.url;
      previewAudioRef.current.play().catch(() => {});
      setPreviewPlaying(true);
    }
  };

  const handleClear = () => {
    if (previewAudioRef.current) previewAudioRef.current.pause();
    setPreviewPlaying(false);
    if (value?.url) URL.revokeObjectURL(value.url);
    onChange(null);
  };

  return (
    <div className="recorder-box">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        style={{ display: 'none' }}
        onChange={handleFilePick}
      />

      {error && <div style={{ fontSize: '0.8rem', color: 'var(--tone-critical)', fontWeight: 600 }}>{error}</div>}

      {!recording && !value && (
        <div className="recorder-controls">
          <button type="button" className="btn-secondary" onClick={startRecording}>
            <Mic size={16} style={{ color: 'var(--accent)' }} /> Record Voice Note
          </button>
          <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>
            <Upload size={15} /> Upload audio file
          </button>
          {!compact && (
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>MP3, WAV, M4A, OGG, WebM</span>
          )}
        </div>
      )}

      {recording && (
        <>
          <div className="recorder-controls" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.88rem' }}>
              <span className="rec-dot" /> Recording {formatDuration(elapsed)}
            </div>
            <button type="button" className="btn-primary" style={{ padding: '7px 14px', fontSize: '0.82rem' }} onClick={stopRecording}>
              <Square size={13} fill="currentColor" /> Stop
            </button>
          </div>
          <div className="live-bars">
            {levels.map((lv, idx) => (
              <div key={idx} className="live-bar" style={{ height: `${Math.round(lv * 100)}%` }} />
            ))}
          </div>
        </>
      )}

      {!recording && value && (
        <div className="recorder-controls" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button
              type="button"
              className="audio-play-btn"
              style={{ width: 34, height: 34 }}
              onClick={togglePreview}
              aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
            >
              {previewPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" style={{ marginLeft: 2 }} />}
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 260 }}>
                {value.file?.name || 'Voice note ready'}
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)', fontWeight: 600 }}>
                {value.duration ? formatDuration(value.duration) : 'Audio attached'} · Ready to share
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={handleClear} aria-label="Remove audio" title="Remove audio">
            <Trash2 size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
