export const TONES = [
  { id: 'thought', label: 'Thought', emoji: '💭', color: 'var(--tone-thought)', bg: 'var(--tone-thought-bg)', prompt: 'What idea has been rattling around your head today?' },
  { id: 'story', label: 'Story', emoji: '📖', color: 'var(--tone-story)', bg: 'var(--tone-story-bg)', prompt: 'Set the scene — tell it like you would around a table...' },
  { id: 'critical', label: 'Critical', emoji: '🔥', color: 'var(--tone-critical)', bg: 'var(--tone-critical-bg)', prompt: 'Lay out your honest take and explain the why...' },
  { id: 'funny', label: 'Funny', emoji: '😂', color: 'var(--tone-funny)', bg: 'var(--tone-funny-bg)', prompt: 'Drop the joke, chaotic anecdote, or petty complaint...' },
  { id: 'question', label: 'Question', emoji: '❓', color: 'var(--tone-question)', bg: 'var(--tone-question-bg)', prompt: 'Ask something that sparks wild or thoughtful answers...' },
  { id: 'audio', label: 'Voice Note', emoji: '🎙️', color: 'var(--tone-audio)', bg: 'var(--tone-audio-bg)', prompt: 'Add a quick note about what listeners are about to hear...' },
  { id: 'video', label: 'Video', emoji: '🎬', color: 'var(--blue)', bg: 'var(--blue-soft)', prompt: 'Add a caption or context for your video clip...' },
];

export const TONE_MAP = Object.fromEntries(TONES.map((t) => [t.id, t]));

export const REACTIONS = [
  { id: 'heart', emoji: '❤️', label: 'Love' },
  { id: 'haha', emoji: '😂', label: 'Haha' },
  { id: 'insightful', emoji: '💡', label: 'Sharp' },
  { id: 'spicy', emoji: '🔥', label: 'Spicy' },
  { id: 'thinking', emoji: '🤔', label: 'Hmm' },
];

export const COMMENT_TAGS = ['', 'Counter', 'Add-on', 'Joke', 'Support'];

export const COMMUNITY_CATEGORIES = [
  'All',
  'Ideas & Debate',
  'Storytelling',
  'Humor',
  'Audio & Voice',
  'Culture & Life',
  'Creative',
];

export const COLOR_SWATCHES = ['#7C3AED', '#2563EB', '#FF7A1A', '#181826', '#9333EA', '#0284C7', '#EA580C', '#4F46E5'];

export const DAILY_PROMPTS = [
  { tone: 'critical', text: "What's an unpopular opinion you'd defend in a 20-minute debate?" },
  { tone: 'funny', text: 'What tiny everyday inconvenience instantly turns you into a villain?' },
  { tone: 'story', text: "Tell a true story from your life that sounds completely fake." },
  { tone: 'audio', text: 'Drop a 10-second voice note describing your week like a movie trailer.' },
  { tone: 'question', text: 'If you could delete one overrated trend forever, which one goes first?' },
  { tone: 'thought', text: 'What advice sounded useless when you were younger but hits hard now?' },
  { tone: 'funny', text: "What's the weirdest reason you ever showed up somewhere late?" },
  { tone: 'critical', text: 'Which movie or show does everyone praise that you secretly think is mid?' },
  { tone: 'story', text: 'Tell us about a stranger who accidentally made your whole day better.' },
  { tone: 'question', text: 'What food combination will you defend until the end of time?' },
  { tone: 'thought', text: 'When was the last time you changed your mind about something important?' },
  { tone: 'funny', text: "What's a rule you broke as a kid that still makes you laugh today?" },
  { tone: 'audio', text: 'Drop a voice note sharing the song stuck in your head right now.' },
  { tone: 'critical', text: 'Are smartphones making us funnier, smarter, or just more impatient?' },
  { tone: 'story', text: 'Describe the most unexpected plot twist of your year so far.' },
  { tone: 'question', text: 'What skill can someone learn in 30 days that changes their life?' },
  { tone: 'thought', text: 'What keeps you awake at 2 AM — curiosity, excitement, or overthinking?' },
  { tone: 'funny', text: 'Pitch the worst possible startup idea in one sentence.' },
  { tone: 'critical', text: 'Hot take: what social norm should society politely retire?' },
  { tone: 'story', text: 'What place in your city feels like a secret movie set?' },
  { tone: 'question', text: 'Which fictional world would you survive the longest in—and why?' },
];

export function getDailyPrompt() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - start) / 86400000);
  return DAILY_PROMPTS[Math.abs(dayOfYear) % DAILY_PROMPTS.length];
}

export const ICON_CHOICES = ['💬', '🌙', '🔥', '📖', '😂', '🎙️', '✨', '🎬', '☕', '🎧', '🌿', '🧠', '🎨', '⚡', '🐾', '🌍'];

export function formatRelativeTime(ts) {
  const diff = Math.max(0, Date.now() - Number(ts));
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export async function api(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData ? { ...(options.headers || {}) } : { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
