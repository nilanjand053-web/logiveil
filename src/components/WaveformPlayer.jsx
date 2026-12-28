import { Play, Pause, Volume2 } from 'lucide-react';
import { useAudioPlayer } from '../context/AudioContext.jsx';
import { formatDuration } from '../lib/constants.js';

const DEFAULT_BARS = [
  0.32, 0.55, 0.72, 0.45, 0.85, 0.62, 0.4, 0.78, 0.92, 0.58,
  0.35, 0.66, 0.82, 0.5, 0.74, 0.95, 0.6, 0.42, 0.88, 0.7,
  0.48, 0.62, 0.8, 0.52, 0.36, 0.74, 0.9, 0.64, 0.44, 0.72,
  0.58, 0.38, 0.68, 0.84, 0.54, 0.42, 0.62, 0.48, 0.34, 0.28,
];

export function WaveformPlayer({ id, url, title, subtitle, durationSec = 0, waveform = [], compact = false }) {
  const player = useAudioPlayer();
  const isActive = player.track?.id === id;
  const isPlaying = isActive && player.isPlaying;
  const total = isActive && player.duration > 0 ? player.duration : durationSec;
  const progress = isActive && total > 0 ? Math.min(1, player.currentTime / total) : 0;
  const bars = waveform && waveform.length > 6 ? waveform : DEFAULT_BARS;

  const handleBarClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    if (!isActive) {
      player.toggleTrack({ id, url, title: title || 'Voice Note', subtitle: subtitle || 'Logiveil Audio', durationHint: durationSec });
      setTimeout(() => player.seekTo(ratio), 120);
    } else {
      player.seekTo(ratio);
    }
  };

  return (
    <div className={`audio-player ${isPlaying ? 'playing' : ''} ${compact ? 'compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="audio-play-btn"
        aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
        onClick={() =>
          player.toggleTrack({
            id,
            url,
            title: title || 'Voice Note',
            subtitle: subtitle || 'Logiveil Audio',
            durationHint: durationSec,
          })
        }
      >
        {isPlaying ? <Pause size={compact ? 14 : 18} fill="currentColor" /> : <Play size={compact ? 14 : 18} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>

      <div className="audio-center">
        <div className="audio-bars" onClick={handleBarClick} role="slider" aria-label="Seek audio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          {bars.map((amp, i) => {
            const filled = i / bars.length <= progress && (isActive || progress > 0);
            const pct = Math.max(18, Math.min(100, Math.round((Number(amp) || 0.4) * 100)));
            return (
              <div
                key={i}
                className={`audio-bar ${filled ? 'filled' : ''}`}
                style={{ height: `${pct}%` }}
              />
            );
          })}
        </div>
        <div className="audio-meta-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Volume2 size={12} />
            {isActive ? `${formatDuration(player.currentTime)} / ${formatDuration(total)}` : formatDuration(total)}
          </span>
          {!compact && isActive && (
            <button type="button" className="speed-btn" onClick={player.cycleSpeed}>
              {player.speed}×
            </button>
          )}
          {!compact && !isActive && <span>Audio note</span>}
        </div>
      </div>
    </div>
  );
}
