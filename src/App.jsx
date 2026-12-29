import { useCallback, useEffect, useState } from 'react';
import {
  Home,
  Compass,
  Headphones,
  Bookmark,
  User,
  Plus,
  Search,
  X,
  Moon,
  Sun,
  Flame,
  ImagePlus,
  Mic,
  LogOut,
  ArrowLeft,
  Play,
  Pause,
  Users,
  Sparkles,
  MessageSquareText,
  MessageCircle,
  Bell,
  Hash,
  UserPlus,
  Crown,
  Megaphone,
  Download,
  Copy,
  Share2,
} from 'lucide-react';
import { AudioProvider, useAudioPlayer } from './context/AudioContext.jsx';
import { Avatar } from './components/Avatar.jsx';
import { PostCard } from './components/PostCard.jsx';
import { PostDetailModal } from './components/PostDetailModal.jsx';
import { ComposerModal } from './components/ComposerModal.jsx';
import { CreateCommunityModal } from './components/CreateCommunityModal.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { MessagesView } from './components/MessagesView.jsx';
import { GroupsView, CreateGroupModal } from './components/GroupsView.jsx';
import { NotificationsView } from './components/NotificationsView.jsx';
import { ProfileView } from './components/ProfileView.jsx';
import { PeopleView } from './components/PeopleView.jsx';
import { AdminView } from './components/AdminView.jsx';
import { ReportModal } from './components/ReportModal.jsx';
import { LegalModal } from './components/LegalModal.jsx';
import { ShareCardModal } from './components/ShareCardModal.jsx';
import { StoriesBar } from './components/StoriesBar.jsx';
import { api, TONES, COMMUNITY_CATEGORIES, formatDuration, getDailyPrompt } from './lib/constants.js';

function MiniAudioBar() {
  const player = useAudioPlayer();
  if (!player.track) return null;
  const total = player.duration > 0 ? player.duration : player.track.durationHint || 0;
  const pct = total > 0 ? Math.min(100, (player.currentTime / total) * 100) : 0;

  return (
    <div className="mini-player" role="region" aria-label="Audio player">
      <button
        type="button"
        className="audio-play-btn"
        style={{ width: 38, height: 38 }}
        onClick={() => player.toggleTrack(player.track)}
        aria-label={player.isPlaying ? 'Pause' : 'Play'}
      >
        {player.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>

      <div className="mini-player-info">
        <div className="mini-player-title">{player.track.title}</div>
        <div className="mini-player-sub">
          {player.track.subtitle} · {formatDuration(player.currentTime)} / {formatDuration(total)}
        </div>
        <div
          className="mini-progress"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            player.seekTo((e.clientX - rect.left) / rect.width);
          }}
        >
          <div className="mini-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <button type="button" className="speed-btn" style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff' }} onClick={player.cycleSpeed}>
        {player.speed}×
      </button>
      <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={player.stop} aria-label="Close player">
        <X size={18} />
      </button>
    </div>
  );
}

function LogiveilApp() {
  const [theme, setTheme] = useState(() => localStorage.getItem('logiveil-theme') || 'dark');
  const [user, setUser] = useState(null);
  const [communities, setCommunities] = useState([]);
  const [posts, setPosts] = useState([]);
  const [discover, setDiscover] = useState({
    hotDebates: [],
    audioHighlights: [],
    topCommunities: [],
    trendingTags: [],
    suggestedUsers: [],
  });
  const [badges, setBadges] = useState({ unreadNotifs: 0, unreadMessages: 0 });
  const [announcement, setAnnouncement] = useState('');
  const [customDailyPrompt, setCustomDailyPrompt] = useState('');
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  // Navigation state
  const [view, setView] = useState('home'); // 'home' | 'communities' | 'community' | 'groups' | 'messages' | 'notifications' | 'people' | 'audio' | 'saved' | 'profile'
  const [activeCommunitySlug, setActiveCommunitySlug] = useState(null);
  const [activeCommunity, setActiveCommunity] = useState(null);
  const [activeProfileUsername, setActiveProfileUsername] = useState(null);
  const [activeChatId, setActiveChatId] = useState(null);
  const [groupsRefreshKey, setGroupsRefreshKey] = useState(0);

  const [feedMode, setFeedMode] = useState('for-you'); // 'for-you' | 'following' | 'top'
  const [toneFilter, setToneFilter] = useState('all');
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [userResults, setUserResults] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [commCategory, setCommCategory] = useState('All');

  // Modals / overlays
  const [selectedPost, setSelectedPost] = useState(null);
  const [composerState, setComposerState] = useState(null); // { tone, communityId, openAudio, quotePost, editPost } | null
  const [showCreateComm, setShowCreateComm] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [authModalMode, setAuthModalMode] = useState(null); // 'login' | 'register' | null
  const [reportTarget, setReportTarget] = useState(null); // { targetType, targetId, targetLabel } | null
  const [legalTab, setLegalTab] = useState(null); // 'privacy' | 'terms' | 'safety' | null
  const [shareCardPost, setShareCardPost] = useState(null);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [toast, setToast] = useState('');

  const player = useAudioPlayer();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('logiveil-theme', theme);
  }, [theme]);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2600);
  }, []);

  const requireAuth = useCallback((mode = 'register') => {
    setAuthModalMode(mode);
  }, []);

  const refreshBadges = useCallback(async () => {
    try {
      const b = await api('/api/badges');
      setBadges(b);
    } catch {}
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const [meRes, commRes, discRes, setRes] = await Promise.all([
        api('/api/auth/me'),
        api('/api/communities'),
        api('/api/discover'),
        api('/api/settings'),
      ]);
      setUser(meRes.user);
      setCommunities(commRes.communities || []);
      setDiscover(discRes);
      setAnnouncement(setRes.settings?.announcement || '');
      setCustomDailyPrompt(setRes.settings?.daily_prompt || '');
      if (meRes.user) {
        api('/api/badges').then(setBadges).catch(() => {});
      } else {
        setBadges({ unreadNotifs: 0, unreadMessages: 0 });
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Poll unread badges for logged-in users
  useEffect(() => {
    if (!user) return;
    const t = setInterval(refreshBadges, 8000);
    return () => clearInterval(t);
  }, [user, refreshBadges]);

  const loadPosts = useCallback(async () => {
    if (['communities', 'groups', 'messages', 'notifications', 'people', 'profile', 'admin'].includes(view)) return;
    setLoadingPosts(true);
    try {
      const params = new URLSearchParams();
      if (view === 'audio') {
        params.set('tone', 'audio-only');
        params.set('feed', 'for-you');
      } else if (view === 'saved') {
        params.set('feed', 'saved');
      } else if (view === 'community' && activeCommunitySlug) {
        params.set('community', activeCommunitySlug);
        params.set('feed', feedMode === 'following' ? 'for-you' : feedMode);
        if (toneFilter !== 'all') params.set('tone', toneFilter);
      } else {
        params.set('feed', feedMode);
        if (toneFilter !== 'all') params.set('tone', toneFilter);
        if (activeTag) params.set('tag', activeTag);
      }
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      const data = await api(`/api/posts?${params.toString()}`);
      setPosts(data.posts || []);
    } catch {
      setPosts([]);
    } finally {
      setLoadingPosts(false);
    }
  }, [view, feedMode, toneFilter, activeTag, searchQuery, activeCommunitySlug]);

  useEffect(() => {
    const t = setTimeout(loadPosts, searchQuery ? 180 : 0);
    return () => clearTimeout(t);
  }, [loadPosts, searchQuery]);

  // Live user search dropdown
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setUserResults([]);
      setSearchingUsers(false);
      return;
    }
    setSearchingUsers(true);
    const t = setTimeout(async () => {
      try {
        const data = await api(`/api/users?q=${encodeURIComponent(q)}`);
        setUserResults((data.users || []).slice(0, 6));
      } catch {
        setUserResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 160);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    if (view === 'community' && activeCommunitySlug) {
      api(`/api/communities/${activeCommunitySlug}`)
        .then((d) => setActiveCommunity(d.community))
        .catch(() => setActiveCommunity(null));
    }
  }, [view, activeCommunitySlug]);

  // Deep link support (?post=p_xxx)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pid = params.get('post');
    if (pid) api(`/api/posts/${pid}`).then((d) => setSelectedPost(d.post)).catch(() => {});
  }, []);

  const openCommunity = (slug) => {
    setActiveCommunitySlug(slug);
    setToneFilter('all');
    setActiveTag('');
    setView('community');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openProfile = (username) => {
    setActiveProfileUsername(username);
    setView('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openHashtag = (tag) => {
    setActiveTag(tag);
    setToneFilter('all');
    setFeedMode('for-you');
    setView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openChat = (conversationId) => {
    if (!user) return requireAuth();
    setActiveChatId(conversationId);
    setView('messages');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const messageUser = async (targetUserId) => {
    if (!user) return requireAuth();
    try {
      const data = await api('/api/conversations/dm', {
        method: 'POST',
        body: JSON.stringify({ userId: targetUserId }),
      });
      openChat(data.conversation.id);
    } catch (err) {
      showToast(err.message);
    }
  };

  const replyToStoryDm = async (targetUserId, text) => {
    if (!user) return requireAuth();
    const convRes = await api('/api/conversations/dm', {
      method: 'POST',
      body: JSON.stringify({ userId: targetUserId }),
    });
    const fd = new FormData();
    fd.append('body', `📖 Story reply: ${text}`);
    await api(`/api/conversations/${convRes.conversation.id}/messages`, { method: 'POST', body: fd });
    refreshBadges();
  };

  // Capture ?ref=CODE invite referral links + PWA install prompt
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && /^[a-z0-9]{4,16}$/i.test(ref)) {
      localStorage.setItem('logiveil-ref', ref.toUpperCase());
    }
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
    setIsInstalled(Boolean(standalone));
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      showToast('Logiveil installed on your device! 🎉');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [showToast]);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const res = await installPrompt.userChoice.catch(() => null);
      if (res?.outcome === 'accepted') setInstallPrompt(null);
      return;
    }
    setShowInstallHelp(true);
  };

  const dailyPromptObj = customDailyPrompt
    ? { tone: 'critical', text: customDailyPrompt }
    : getDailyPrompt();

  const personalInviteUrl = user?.referralCode
    ? `${window.location.origin}/?ref=${user.referralCode}`
    : window.location.origin;

  const openComposer = (opts = {}) => {
    if (!user) return requireAuth();
    setComposerState({
      tone: opts.tone || 'thought',
      communityId: opts.communityId !== undefined ? opts.communityId : view === 'community' ? activeCommunity?.id || '' : '',
      defaultTitle: opts.defaultTitle || '',
      defaultBody: opts.defaultBody || '',
      openAudio: Boolean(opts.openAudio),
      quotePost: opts.quotePost || null,
      editPost: opts.editPost || null,
    });
  };

  const updatePostInState = (updated) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setSelectedPost((prev) => (prev && prev.id === updated.id ? updated : prev));
    setDiscover((prev) => ({
      ...prev,
      hotDebates: prev.hotDebates.map((p) => (p.id === updated.id ? updated : p)),
      audioHighlights: prev.audioHighlights.map((p) => (p.id === updated.id ? updated : p)),
    }));
  };

  const handleReact = async (postId, reaction) => {
    if (!user) return requireAuth();
    try {
      const data = await api(`/api/posts/${postId}/react`, { method: 'POST', body: JSON.stringify({ reaction }) });
      updatePostInState(data.post);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleBookmark = async (postId) => {
    if (!user) return requireAuth();
    try {
      const data = await api(`/api/posts/${postId}/bookmark`, { method: 'POST' });
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, bookmarked: data.bookmarked } : p)));
      setSelectedPost((prev) => (prev && prev.id === postId ? { ...prev, bookmarked: data.bookmarked } : prev));
      showToast(data.bookmarked ? 'Saved to bookmarks' : 'Removed from saved');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleVote = async (postId, optionId) => {
    if (!user) return requireAuth();
    try {
      const data = await api(`/api/posts/${postId}/vote`, { method: 'POST', body: JSON.stringify({ optionId }) });
      updatePostInState(data.post);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDeletePost = async (postId) => {
    try {
      await api(`/api/posts/${postId}`, { method: 'DELETE' });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast('Post deleted');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleShare = (post) => {
    const url = `${window.location.origin}/?post=${post.id}${user?.referralCode ? `&ref=${user.referralCode}` : ''}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast('Post link copied!');
  };

  const handleJoinCommunity = async (commIdOrSlug) => {
    if (!user) return requireAuth();
    try {
      const data = await api(`/api/communities/${commIdOrSlug}/join`, { method: 'POST' });
      const updated = data.community;
      setCommunities((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setDiscover((prev) => ({
        ...prev,
        topCommunities: prev.topCommunities.map((c) => (c.id === updated.id ? updated : c)),
      }));
      if (activeCommunity?.id === updated.id) setActiveCommunity(updated);
      showToast(updated.joined ? `Joined c/${updated.slug}!` : `Left c/${updated.slug}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleFollowFromSidebar = async (targetId) => {
    if (!user) return requireAuth();
    try {
      const data = await api(`/api/users/${targetId}/follow`, { method: 'POST' });
      setDiscover((prev) => ({
        ...prev,
        suggestedUsers: prev.suggestedUsers.map((u) => (u.id === targetId ? data.user : u)),
      }));
      showToast(data.user.isFollowing ? `Following @${data.user.username}` : `Unfollowed @${data.user.username}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleLogout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setBadges({ unreadNotifs: 0, unreadMessages: 0 });
    showToast('Signed out');
    loadBootstrap();
    if (['saved', 'profile', 'messages', 'notifications'].includes(view)) setView('home');
  };

  const handleCommentCountChange = (postId, count) => {
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, commentCount: count } : p)));
    setSelectedPost((prev) => (prev && prev.id === postId ? { ...prev, commentCount: count } : prev));
  };

  const filteredCommunities = communities.filter((c) => {
    const matchCat = commCategory === 'All' || c.category === commCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchQ = !q || c.name.toLowerCase().includes(q) || c.tagline.toLowerCase().includes(q) || c.slug.includes(q);
    return matchCat && matchQ;
  });

  const joinedCommunities = communities.filter((c) => c.joined);

  return (
    <div className="app-shell">
      {/* Mobile Header */}
      <header className="mobile-topbar">
        <button type="button" className="brand" onClick={() => setView('home')}>
          <img src="/icon.svg?v=2" alt="Logiveil" className="brand-mark-img" style={{ width: 34, height: 34 }} />
          <span className="brand-wordmark" style={{ fontSize: '1.35rem' }}>Logiveil</span>
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowMobileSearch((v) => !v)}
            aria-label="Search users and posts"
          >
            <Search size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ position: 'relative' }}
            onClick={() => (user ? setView('notifications') : requireAuth())}
            aria-label="Notifications"
          >
            <Bell size={18} />
            {badges.unreadNotifs > 0 && <span className="nav-dot" />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => (user ? openProfile(user.username) : setAuthModalMode('register'))}
          >
            {user ? <Avatar user={user} size={22} /> : 'Join'}
          </button>
        </div>
      </header>

      {/* Left Sidebar */}
      <aside className="sidebar-left">
        <div className="brand-row">
          <button type="button" className="brand" onClick={() => { setView('home'); setToneFilter('all'); setActiveTag(''); }}>
            <img src="/icon.svg?v=2" alt="Logiveil" className="brand-mark-img" />
            <span>
              <span className="brand-wordmark">Logiveil</span>
              <span className="brand-tag">Thoughts · Stories · Voice</span>
            </span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>

        <nav className="nav-group" aria-label="Main navigation">
          <button type="button" className={`nav-item ${view === 'home' ? 'active' : ''}`} onClick={() => { setView('home'); setActiveTag(''); }}>
            <Home size={19} /> Home Feed
          </button>
          <button type="button" className={`nav-item ${view === 'communities' || view === 'community' ? 'active' : ''}`} onClick={() => setView('communities')}>
            <Compass size={19} /> Communities
          </button>
          <button type="button" className={`nav-item ${view === 'groups' ? 'active' : ''}`} onClick={() => setView('groups')}>
            <Users size={19} /> Groups
          </button>
          <button
            type="button"
            className={`nav-item ${view === 'messages' ? 'active' : ''}`}
            onClick={() => (user ? setView('messages') : requireAuth())}
          >
            <MessageCircle size={19} />
            <span style={{ flex: 1 }}>Messages</span>
            {badges.unreadMessages > 0 && <span className="badge-pill">{badges.unreadMessages}</span>}
          </button>
          <button
            type="button"
            className={`nav-item ${view === 'notifications' ? 'active' : ''}`}
            onClick={() => (user ? setView('notifications') : requireAuth())}
          >
            <Bell size={19} />
            <span style={{ flex: 1 }}>Notifications</span>
            {badges.unreadNotifs > 0 && <span className="badge-pill">{badges.unreadNotifs}</span>}
          </button>
          <button type="button" className={`nav-item ${view === 'people' ? 'active' : ''}`} onClick={() => setView('people')}>
            <UserPlus size={19} /> People
          </button>
          <button type="button" className={`nav-item ${view === 'audio' ? 'active' : ''}`} onClick={() => setView('audio')}>
            <Headphones size={19} /> Audio Lounge
          </button>
          <button
            type="button"
            className={`nav-item ${view === 'saved' ? 'active' : ''}`}
            onClick={() => (user ? setView('saved') : requireAuth())}
          >
            <Bookmark size={19} /> Saved
          </button>
          <button
            type="button"
            className={`nav-item ${view === 'profile' && (!activeProfileUsername || activeProfileUsername === user?.username) ? 'active' : ''}`}
            onClick={() => (user ? openProfile(user.username) : requireAuth())}
          >
            <User size={19} /> Profile
          </button>
          {user && (user.role === 'owner' || user.role === 'moderator') && (
            <button
              type="button"
              className={`nav-item ${view === 'admin' ? 'active' : ''}`}
              onClick={() => setView('admin')}
            >
              <Crown size={19} style={{ color: 'var(--accent)' }} />
              <span>{user.role === 'owner' ? 'Owner Console' : 'Mod Console'}</span>
            </button>
          )}
        </nav>

        <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={() => openComposer()}>
          <Plus size={18} /> New Post
        </button>

        {!isInstalled && (
          <button type="button" className="install-app-btn" onClick={handleInstallClick}>
            <Download size={16} /> Install Logiveil App
          </button>
        )}

        {communities.length > 0 && (
          <div>
            <div className="sidebar-section-header">
              <span>{joinedCommunities.length ? 'Your Communities' : 'Communities'}</span>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 24, height: 24 }}
                title="Create a community"
                onClick={() => (user ? setShowCreateComm(true) : requireAuth())}
              >
                <Plus size={15} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
              {(joinedCommunities.length ? joinedCommunities : communities.slice(0, 4)).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`comm-nav-item ${view === 'community' && activeCommunitySlug === c.slug ? 'active' : ''}`}
                  onClick={() => openCommunity(c.slug)}
                >
                  <span className="comm-badge-dot" style={{ background: `${c.color}28` }}>{c.icon}</span>
                  <span className="comm-nav-meta">
                    <span className="comm-nav-name">{c.name}</span>
                    <span className="comm-nav-sub">{c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="sidebar-account">
          {user ? (
            <button type="button" className="account-card" onClick={() => openProfile(user.username)}>
              <Avatar user={user} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: 5 }}>
                  {user.displayName}
                  {user.role === 'owner' && <Crown size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} title="Owner" />}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ink-faint)' }}>@{user.username}</div>
              </div>
              <LogOut
                size={16}
                style={{ color: 'var(--ink-faint)' }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleLogout();
                }}
              />
            </button>
          ) : (
            <button type="button" className="account-card" onClick={() => setAuthModalMode('register')}>
              <span className="comm-badge-dot" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                <Sparkles size={16} />
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Create account / Sign in</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>Post, chat &amp; create groups</div>
              </div>
            </button>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 10, fontSize: '0.7rem', color: 'var(--ink-faint)', fontWeight: 600 }}>
            <button type="button" onClick={() => setLegalTab('privacy')}>Privacy</button>
            <span>·</span>
            <button type="button" onClick={() => setLegalTab('terms')}>Terms</button>
            <span>·</span>
            <button type="button" onClick={() => setLegalTab('safety')}>Safety</button>
          </div>
        </div>
      </aside>

      {/* Main Center Stream */}
      <main className={`main-stream ${view === 'messages' ? 'wide-mode' : ''}`}>
        {showMobileSearch && (
          <div className="mobile-search-panel">
            <div className="search-box">
              <Search size={16} />
              <input
                className="search-input"
                placeholder="Search users (@username), posts, rooms…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
              {searchQuery && (
                <button type="button" className="search-clear" onClick={() => setSearchQuery('')} aria-label="Clear search">
                  <X size={15} />
                </button>
              )}
            </div>
            {searchQuery.trim() && (
              <div className="search-results-card" style={{ marginTop: 8 }}>
                <div className="search-results-label">People</div>
                {searchingUsers ? (
                  <div className="search-results-empty">Searching users…</div>
                ) : userResults.length === 0 ? (
                  <div className="search-results-empty">No users match “{searchQuery.trim()}”</div>
                ) : (
                  userResults.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="search-user-row"
                      onClick={() => {
                        openProfile(u.username);
                        setShowMobileSearch(false);
                      }}
                    >
                      <Avatar user={u} size={34} />
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <div className="comm-nav-name" style={{ fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 5 }}>
                          {u.displayName}
                          {u.role === 'owner' && <Crown size={11} style={{ color: 'var(--accent)' }} />}
                        </div>
                        <div className="comm-nav-sub">@{u.username}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {announcement && view !== 'messages' && (
          <div className="announcement-bar">
            <Megaphone size={16} style={{ flexShrink: 0 }} />
            <span>{announcement}</span>
          </div>
        )}

        {/* HOME VIEW */}
        {view === 'home' && (
          <>
            <div className="stream-header">
              <div className="stream-tabs">
                <button type="button" className={`feed-tab ${feedMode === 'for-you' ? 'active' : ''}`} onClick={() => setFeedMode('for-you')}>
                  For You
                </button>
                <button
                  type="button"
                  className={`feed-tab ${feedMode === 'following' ? 'active' : ''}`}
                  onClick={() => {
                    if (!user) return requireAuth();
                    setFeedMode('following');
                  }}
                >
                  Following
                </button>
                <button type="button" className={`feed-tab ${feedMode === 'top' ? 'active' : ''}`} onClick={() => setFeedMode('top')}>
                  Top
                </button>
              </div>
              <div className="tone-filter-row">
                <button type="button" className={`tone-pill ${toneFilter === 'all' ? 'active' : ''}`} onClick={() => setToneFilter('all')}>
                  All Vibes
                </button>
                {TONES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`tone-pill ${toneFilter === t.id ? 'active' : ''}`}
                    onClick={() => setToneFilter(t.id)}
                  >
                    <span>{t.emoji}</span> {t.label}
                  </button>
                ))}
              </div>
              {activeTag && (
                <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="tone-pill active">
                    <Hash size={13} /> {activeTag}
                  </span>
                  <button type="button" className="btn-ghost" style={{ padding: '3px 8px', fontSize: '0.78rem' }} onClick={() => setActiveTag('')}>
                    Clear
                  </button>
                </div>
              )}
            </div>

            <StoriesBar
              currentUser={user}
              onAuthRequired={requireAuth}
              onOpenProfile={openProfile}
              onReplyDm={replyToStoryDm}
              showToast={showToast}
            />

            <div className="daily-prompt-card">
              <div className="daily-prompt-top">
                <span className="daily-prompt-badge">🔥 Daily Prompt</span>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '6px 14px', fontSize: '0.78rem' }}
                  onClick={() =>
                    openComposer({
                      tone: dailyPromptObj.tone,
                      defaultTitle: dailyPromptObj.text,
                      defaultBody: '#DailyPrompt ',
                      openAudio: dailyPromptObj.tone === 'audio',
                    })
                  }
                >
                  Drop Your Take
                </button>
              </div>
              <div className="daily-prompt-text">{dailyPromptObj.text}</div>
            </div>

            <div className="quick-composer">
              <div className="quick-composer-top">
                <Avatar user={user || { displayName: 'You', avatarColor: '#7C3AED' }} size={40} />
                <button type="button" className="quick-composer-prompt" onClick={() => openComposer()}>
                  Share a thought, tell a story, start a debate, or drop a voice note…
                </button>
              </div>
              <div className="quick-composer-actions">
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'thought' })}>💭 Thought</button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'story' })}>📖 Story</button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'critical' })}>🔥 Critical Take</button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'funny' })}>😂 Funny</button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'audio', openAudio: true })}>
                  <Mic size={13} style={{ color: 'var(--accent)' }} /> Audio
                </button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'story' })}>
                  <ImagePlus size={13} style={{ color: 'var(--blue)' }} /> Photo
                </button>
                <button type="button" className="qc-chip" onClick={() => openComposer({ tone: 'video' })}>
                  🎬 Video
                </button>
              </div>
            </div>
          </>
        )}

        {/* COMMUNITIES DIRECTORY */}
        {view === 'communities' && (
          <>
            <div className="page-hero">
              <div>
                <h1 className="page-title">Communities</h1>
                <p className="page-subtitle">Public topic rooms for shared passions, stories, humor, and honest debates.</p>
              </div>
              <button type="button" className="btn-primary" onClick={() => (user ? setShowCreateComm(true) : requireAuth())}>
                <Plus size={17} /> Create Community
              </button>
            </div>

            <div className="tone-filter-row" style={{ marginBottom: 16 }}>
              {COMMUNITY_CATEGORIES.map((cat) => (
                <button key={cat} type="button" className={`tone-pill ${commCategory === cat ? 'active' : ''}`} onClick={() => setCommCategory(cat)}>
                  {cat}
                </button>
              ))}
            </div>

            {filteredCommunities.length === 0 ? (
              <div className="empty-state">
                <div className="empty-emoji">🌐</div>
                <h3 className="empty-title">No communities yet</h3>
                <p className="empty-text">Launch the first community on Logiveil — pick a name, vibe, icon, banner, and rules.</p>
                <button type="button" className="btn-primary" onClick={() => (user ? setShowCreateComm(true) : requireAuth())}>
                  <Plus size={16} /> Create first community
                </button>
              </div>
            ) : (
              <div className="comm-grid">
                {filteredCommunities.map((c) => (
                  <div key={c.id} className="comm-card">
                    <div
                      className="comm-card-banner"
                      style={{
                        background: c.bannerUrl ? `center/cover url(${c.bannerUrl})` : `linear-gradient(135deg, ${c.color}, ${c.color}88)`,
                        cursor: 'pointer',
                      }}
                      onClick={() => openCommunity(c.slug)}
                    />
                    <div className="comm-card-body">
                      <div className="comm-card-top">
                        <div className="comm-icon-lg" style={{ background: c.color, cursor: 'pointer' }} onClick={() => openCommunity(c.slug)}>
                          {c.icon}
                        </div>
                        <button
                          type="button"
                          className={c.joined ? 'btn-secondary' : 'btn-primary'}
                          style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                          onClick={() => handleJoinCommunity(c.id)}
                        >
                          {c.joined ? 'Joined' : 'Join'}
                        </button>
                      </div>
                      <div>
                        <h3 className="comm-card-name" onClick={() => openCommunity(c.slug)}>{c.name}</h3>
                        <div className="comm-card-slug">c/{c.slug} · {c.category}</div>
                      </div>
                      <p className="comm-card-tagline">{c.tagline}</p>
                      <div className="comm-card-footer">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Users size={13} /> {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                        </span>
                        <span>{c.postCount} {c.postCount === 1 ? 'post' : 'posts'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* SINGLE COMMUNITY VIEW */}
        {view === 'community' && activeCommunity && (
          <>
            <button type="button" className="btn-ghost" style={{ marginBottom: 10 }} onClick={() => setView('communities')}>
              <ArrowLeft size={16} /> All communities
            </button>
            <div className="comm-hero">
              <div
                className="comm-hero-banner"
                style={{
                  background: activeCommunity.bannerUrl
                    ? `center/cover url(${activeCommunity.bannerUrl})`
                    : `linear-gradient(135deg, ${activeCommunity.color}, ${activeCommunity.color}88)`,
                }}
              />
              <div className="comm-hero-content">
                <div className="comm-hero-top">
                  <div className="comm-hero-icon" style={{ background: activeCommunity.color }}>{activeCommunity.icon}</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className={activeCommunity.joined ? 'btn-secondary' : 'btn-primary'} onClick={() => handleJoinCommunity(activeCommunity.id)}>
                      {activeCommunity.joined ? 'Joined' : 'Join Community'}
                    </button>
                    <button type="button" className="btn-primary" onClick={() => openComposer({ communityId: activeCommunity.id })}>
                      <Plus size={16} /> Post Here
                    </button>
                  </div>
                </div>
                <h1 className="page-title" style={{ fontSize: '1.75rem' }}>{activeCommunity.name}</h1>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--ink-faint)', marginBottom: 8 }}>
                  c/{activeCommunity.slug} · {activeCommunity.category} · {activeCommunity.memberCount} {activeCommunity.memberCount === 1 ? 'member' : 'members'} · {activeCommunity.postCount} {activeCommunity.postCount === 1 ? 'post' : 'posts'}
                </div>
                <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.94rem', lineHeight: 1.55 }}>
                  {activeCommunity.description || activeCommunity.tagline}
                </p>
                {activeCommunity.rules?.length > 0 && (
                  <details style={{ marginTop: 12 }}>
                    <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700, color: 'var(--accent)' }}>
                      Community norms ({activeCommunity.rules.length})
                    </summary>
                    <ol className="rules-list">
                      {activeCommunity.rules.map((r, i) => <li key={i}>{r}</li>)}
                    </ol>
                  </details>
                )}
              </div>
            </div>

            <div className="tone-filter-row" style={{ marginBottom: 14 }}>
              <button type="button" className={`tone-pill ${toneFilter === 'all' ? 'active' : ''}`} onClick={() => setToneFilter('all')}>All</button>
              {TONES.map((t) => (
                <button key={t.id} type="button" className={`tone-pill ${toneFilter === t.id ? 'active' : ''}`} onClick={() => setToneFilter(t.id)}>
                  <span>{t.emoji}</span> {t.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* GROUPS */}
        {view === 'groups' && (
          <GroupsView
            currentUser={user}
            onAuthRequired={requireAuth}
            onOpenCreateGroup={() => (user ? setShowCreateGroup(true) : requireAuth())}
            onOpenChat={openChat}
            showToast={showToast}
            refreshKey={groupsRefreshKey}
          />
        )}

        {/* MESSAGES */}
        {view === 'messages' && user && (
          <MessagesView
            currentUser={user}
            initialConversationId={activeChatId}
            onClearInitial={() => setActiveChatId(null)}
            onOpenCreateGroup={() => setShowCreateGroup(true)}
            onOpenProfile={openProfile}
            onOpenLightbox={setLightboxUrl}
            onBadgesRefresh={refreshBadges}
            showToast={showToast}
          />
        )}

        {/* NOTIFICATIONS */}
        {view === 'notifications' && user && (
          <NotificationsView
            onOpenPost={setSelectedPost}
            onOpenProfile={openProfile}
            onOpenChat={openChat}
            onBadgesRefresh={refreshBadges}
          />
        )}

        {/* PEOPLE */}
        {view === 'people' && (
          <PeopleView
            currentUser={user}
            onAuthRequired={requireAuth}
            onOpenProfile={openProfile}
            onMessageUser={messageUser}
            showToast={showToast}
          />
        )}

        {/* AUDIO LOUNGE */}
        {view === 'audio' && (
          <div className="page-hero">
            <div>
              <h1 className="page-title">🎙️ Audio Lounge</h1>
              <p className="page-subtitle">Voice notes, spoken stories, and midnight memos across Logiveil.</p>
            </div>
            <button type="button" className="btn-primary" onClick={() => openComposer({ tone: 'audio', openAudio: true })}>
              <Mic size={16} /> Record Voice Note
            </button>
          </div>
        )}

        {/* SAVED */}
        {view === 'saved' && (
          <div className="page-hero">
            <div>
              <h1 className="page-title">Saved Posts</h1>
              <p className="page-subtitle">Stories, debates, and voice notes you bookmarked for later.</p>
            </div>
          </div>
        )}

        {/* OWNER / MODERATOR CONSOLE */}
        {view === 'admin' && user && (user.role === 'owner' || user.role === 'moderator') && (
          <AdminView
            currentUser={user}
            onAnnouncementUpdated={setAnnouncement}
            onDailyPromptUpdated={setCustomDailyPrompt}
            onOpenProfile={openProfile}
            showToast={showToast}
          />
        )}

        {/* PROFILE */}
        {view === 'profile' && (
          <ProfileView
            username={activeProfileUsername || user?.username}
            currentUser={user}
            onAuthRequired={requireAuth}
            onUserUpdated={(updated) => setUser(updated)}
            onLogout={handleLogout}
            onOpenComposer={() => openComposer()}
            onMessageUser={messageUser}
            onOpenPost={setSelectedPost}
            onOpenCommunity={openCommunity}
            onOpenProfile={openProfile}
            onHashtagClick={openHashtag}
            onReact={handleReact}
            onBookmark={handleBookmark}
            onVote={handleVote}
            onEditPost={(p) => openComposer({ editPost: p })}
            onDeletePost={handleDeletePost}
            onQuotePost={(p) => openComposer({ quotePost: p })}
            onReportPost={(p) => (user ? setReportTarget({ targetType: 'post', targetId: p.id, targetLabel: p.title || p.body.slice(0, 100) }) : requireAuth())}
            onReportUser={(u) => (user ? setReportTarget({ targetType: 'user', targetId: u.id, targetLabel: `${u.displayName} (@${u.username})` }) : requireAuth())}
            onShare={handleShare}
            onShareCard={setShareCardPost}
            onOpenLightbox={setLightboxUrl}
            showToast={showToast}
          />
        )}

        {/* POST STREAM */}
        {['home', 'community', 'audio', 'saved'].includes(view) && (
          <div className="feed-list">
            {loadingPosts ? (
              <div className="empty-state">
                <div className="empty-emoji">✨</div>
                <p className="empty-text" style={{ margin: 0 }}>Loading conversations…</p>
              </div>
            ) : posts.length === 0 ? (
              <div className="empty-state welcome-card">
                <div className="empty-emoji">{view === 'saved' ? '🔖' : view === 'audio' ? '🎙️' : '🚀'}</div>
                <h3 className="empty-title">
                  {view === 'saved'
                    ? 'No saved posts yet'
                    : searchQuery || activeTag
                      ? 'No posts match your filter'
                      : 'Welcome to Logiveil — a clean slate'}
                </h3>
                <p className="empty-text">
                  {view === 'saved'
                    ? 'Bookmark any thought, story, or voice note to keep it handy here.'
                    : 'No fake posts here. Create your account, start a community or group, and publish the very first story, take, photo, or voice note!'}
                </p>
                {view !== 'saved' && (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {!user ? (
                      <button type="button" className="btn-primary" onClick={() => setAuthModalMode('register')}>
                        <Sparkles size={16} /> Create Your Account
                      </button>
                    ) : (
                      <button type="button" className="btn-primary" onClick={() => openComposer({ tone: view === 'audio' ? 'audio' : 'thought', openAudio: view === 'audio' })}>
                        <Plus size={16} /> Write First Post
                      </button>
                    )}
                    <button type="button" className="btn-secondary" onClick={() => (user ? setShowCreateComm(true) : requireAuth())}>
                      <Compass size={15} /> Create Community
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => (user ? setShowCreateGroup(true) : requireAuth())}>
                      <Users size={15} /> Create Group
                    </button>
                  </div>
                )}
              </div>
            ) : (
              posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  currentUser={user}
                  onOpenPost={setSelectedPost}
                  onOpenCommunity={openCommunity}
                  onOpenProfile={openProfile}
                  onHashtagClick={openHashtag}
                  onReact={handleReact}
                  onBookmark={handleBookmark}
                  onVote={handleVote}
                  onEdit={(p) => openComposer({ editPost: p })}
                  onDelete={handleDeletePost}
                  onQuote={(p) => openComposer({ quotePost: p })}
                  onReport={(p) => (user ? setReportTarget({ targetType: 'post', targetId: p.id, targetLabel: p.title || p.body.slice(0, 100) }) : requireAuth())}
                  onShare={handleShare}
                  onShareCard={setShareCardPost}
                  onOpenLightbox={setLightboxUrl}
                />
              ))
            )}
          </div>
        )}
      </main>

      {/* Right Discover Sidebar (hidden on Messages split view) */}
      {view !== 'messages' && (
        <aside className="sidebar-right">
          <div style={{ position: 'relative' }}>
            <div className="search-box">
              <Search size={16} />
              <input
                className="search-input"
                placeholder="Search users (@username), posts…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search users, posts, and communities"
              />
              {searchQuery && (
                <button type="button" className="search-clear" onClick={() => setSearchQuery('')} aria-label="Clear search">
                  <X size={15} />
                </button>
              )}
            </div>

            {searchQuery.trim() && (
              <div className="search-results-card search-dropdown">
                <div className="search-results-label">People</div>
                {searchingUsers ? (
                  <div className="search-results-empty">Searching users…</div>
                ) : userResults.length === 0 ? (
                  <div className="search-results-empty">No users match “{searchQuery.trim()}”</div>
                ) : (
                  userResults.map((u) => (
                    <div key={u.id} className="search-user-row">
                      <button
                        type="button"
                        style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'left' }}
                        onClick={() => {
                          openProfile(u.username);
                          setSearchQuery('');
                        }}
                      >
                        <Avatar user={u} size={34} />
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span className="comm-nav-name" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.86rem' }}>
                            {u.displayName}
                            {u.role === 'owner' && <Crown size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                          </span>
                          <span className="comm-nav-sub" style={{ display: 'block' }}>@{u.username}</span>
                        </span>
                      </button>
                      {user && user.id !== u.id && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '4px 10px', fontSize: '0.72rem', flexShrink: 0 }}
                          onClick={async () => {
                            try {
                              const data = await api(`/api/users/${u.id}/follow`, { method: 'POST' });
                              setUserResults((prev) => prev.map((x) => (x.id === u.id ? data.user : x)));
                              showToast(data.user.isFollowing ? `Following @${u.username}` : `Unfollowed @${u.username}`);
                            } catch (err) {
                              showToast(err.message);
                            }
                          }}
                        >
                          {u.isFollowing ? 'Following' : 'Follow'}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {discover.trendingTags?.length > 0 && (
            <section className="side-card">
              <h3 className="side-card-title">
                <Hash size={17} style={{ color: 'var(--blue)' }} /> Trending Tags
              </h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {discover.trendingTags.map((t) => (
                  <button key={t.tag} type="button" className="tone-pill" onClick={() => openHashtag(t.tag)}>
                    #{t.tag} <span style={{ color: 'var(--ink-faint)' }}>{t.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {discover.hotDebates?.length > 0 && (
            <section className="side-card">
              <h3 className="side-card-title">
                <Flame size={17} style={{ color: 'var(--accent)' }} /> Heated Discussions
              </h3>
              <div className="side-list">
                {discover.hotDebates.map((p) => (
                  <button key={p.id} type="button" className="debate-item" onClick={() => setSelectedPost(p)}>
                    <div className="debate-item-meta">
                      <span>{p.community ? `${p.community.icon} c/${p.community.slug}` : `@${p.author.username}`}</span>
                      <span>{p.commentCount} {p.commentCount === 1 ? 'reply' : 'replies'}</span>
                    </div>
                    <div className="debate-item-title">{p.title || p.body}</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {discover.audioHighlights?.length > 0 && (
            <section className="side-card">
              <h3 className="side-card-title">
                <Headphones size={17} style={{ color: 'var(--purple)' }} /> Fresh Voice Notes
              </h3>
              <div className="side-list">
                {discover.audioHighlights.map((p) => {
                  const aud = (p.media || []).find((m) => m.kind === 'audio');
                  if (!aud) return null;
                  const isPlaying = player.track?.id === aud.id && player.isPlaying;
                  return (
                    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <button
                        type="button"
                        className="audio-play-btn"
                        style={{ width: 32, height: 32 }}
                        onClick={() =>
                          player.toggleTrack({
                            id: aud.id,
                            url: aud.url,
                            title: p.title || `${p.author.displayName}'s voice note`,
                            subtitle: `@${p.author.username}`,
                            durationHint: aud.durationSec,
                          })
                        }
                      >
                        {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" style={{ marginLeft: 1 }} />}
                      </button>
                      <button type="button" style={{ flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => setSelectedPost(p)}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {p.title || `${p.author.displayName}'s note`}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>
                          {p.author.displayName} · {formatDuration(aud.durationSec)}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {discover.suggestedUsers?.length > 0 && (
            <section className="side-card">
              <h3 className="side-card-title">
                <UserPlus size={17} style={{ color: 'var(--purple)' }} /> People on Logiveil
              </h3>
              <div className="side-list">
                {discover.suggestedUsers.map((u) => (
                  <div key={u.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <button type="button" className="comm-nav-item" style={{ padding: 4 }} onClick={() => openProfile(u.username)}>
                      <Avatar user={u} size={32} />
                      <span className="comm-nav-meta">
                        <span className="comm-nav-name" style={{ fontSize: '0.84rem' }}>{u.displayName}</span>
                        <span className="comm-nav-sub">@{u.username}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={u.isFollowing ? 'btn-ghost' : 'btn-secondary'}
                      style={{ padding: '4px 10px', fontSize: '0.73rem', flexShrink: 0 }}
                      onClick={() => handleFollowFromSidebar(u.id)}
                    >
                      {u.isFollowing ? 'Following' : 'Follow'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="side-card invite-card">
            <h3 className="side-card-title">
              <Sparkles size={17} style={{ color: 'var(--accent)' }} /> Invite Friends
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', margin: '0 0 10px' }}>
              {user
                ? `Share your link — ${user.referralCount || 0} ${(user.referralCount || 0) === 1 ? 'friend has' : 'friends have'} joined with your code!`
                : 'Grow Logiveil! Sign in to get your personal invite link and track who joins.'}
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1, padding: '8px 12px', fontSize: '0.78rem' }}
                onClick={() => {
                  navigator.clipboard?.writeText(personalInviteUrl).catch(() => {});
                  showToast(user ? 'Personal invite link copied!' : 'Logiveil link copied!');
                }}
              >
                <Copy size={13} /> Copy Link
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '8px 12px', fontSize: '0.78rem' }}
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({
                      title: 'Join me on Logiveil',
                      text: 'Share thoughts, stories, debates & voice notes on Logiveil!',
                      url: personalInviteUrl,
                    }).catch(() => {});
                  } else {
                    navigator.clipboard?.writeText(personalInviteUrl).catch(() => {});
                    showToast('Invite link copied!');
                  }
                }}
              >
                <Share2 size={13} /> Share
              </button>
            </div>
          </section>

          <section className="side-card">
            <h3 className="side-card-title">
              <Compass size={17} style={{ color: 'var(--blue)' }} /> {discover.topCommunities?.length ? 'Communities' : 'Start Something'}
            </h3>
            {discover.topCommunities?.length > 0 ? (
              <div className="side-list">
                {discover.topCommunities.map((c) => (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <button type="button" className="comm-nav-item" style={{ padding: 4 }} onClick={() => openCommunity(c.slug)}>
                      <span className="comm-badge-dot" style={{ background: `${c.color}28` }}>{c.icon}</span>
                      <span className="comm-nav-meta">
                        <span className="comm-nav-name" style={{ fontSize: '0.84rem' }}>{c.name}</span>
                        <span className="comm-nav-sub">{c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={c.joined ? 'btn-ghost' : 'btn-secondary'}
                      style={{ padding: '4px 10px', fontSize: '0.74rem', flexShrink: 0 }}
                      onClick={() => handleJoinCommunity(c.id)}
                    >
                      {c.joined ? 'Joined' : 'Join'}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', margin: 0 }}>
                  Launch the first topic community or private friend group on Logiveil.
                </p>
                <button type="button" className="btn-secondary" style={{ width: '100%' }} onClick={() => (user ? setShowCreateComm(true) : requireAuth())}>
                  <Plus size={14} /> Create Community
                </button>
                <button type="button" className="btn-secondary" style={{ width: '100%' }} onClick={() => (user ? setShowCreateGroup(true) : requireAuth())}>
                  <Users size={14} /> Create Group
                </button>
              </div>
            )}
          </section>
        </aside>
      )}

      {/* Mobile Bottom Nav */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button type="button" className={`mob-nav-btn ${view === 'home' ? 'active' : ''}`} onClick={() => setView('home')}>
          <Home size={20} /> Feed
        </button>
        <button type="button" className={`mob-nav-btn ${view === 'groups' || view === 'communities' ? 'active' : ''}`} onClick={() => setView('groups')}>
          <Users size={20} /> Groups
        </button>
        <button type="button" className="mob-fab" onClick={() => openComposer()} aria-label="New post">
          <Plus size={22} />
        </button>
        <button
          type="button"
          className={`mob-nav-btn ${view === 'messages' ? 'active' : ''}`}
          style={{ position: 'relative' }}
          onClick={() => (user ? setView('messages') : requireAuth())}
        >
          <MessageCircle size={20} /> Chat
          {badges.unreadMessages > 0 && <span className="nav-dot" />}
        </button>
        <button
          type="button"
          className={`mob-nav-btn ${view === 'profile' ? 'active' : ''}`}
          onClick={() => (user ? openProfile(user.username) : requireAuth())}
        >
          <User size={20} /> Me
        </button>
      </nav>

      <MiniAudioBar />

      {/* Modals */}
      {selectedPost && (
        <PostDetailModal
          post={selectedPost}
          currentUser={user}
          onClose={() => setSelectedPost(null)}
          onAuthRequired={requireAuth}
          onOpenCommunity={openCommunity}
          onOpenProfile={openProfile}
          onHashtagClick={openHashtag}
          onReact={handleReact}
          onBookmark={handleBookmark}
          onVote={handleVote}
          onEditPost={(p) => openComposer({ editPost: p })}
          onDeletePost={handleDeletePost}
          onQuotePost={(p) => openComposer({ quotePost: p })}
          onShare={handleShare}
          onShareCard={setShareCardPost}
          onOpenLightbox={setLightboxUrl}
          onCommentCountChange={handleCommentCountChange}
        />
      )}

      {composerState && (
        <ComposerModal
          communities={communities}
          defaultCommunityId={composerState.communityId}
          defaultTone={composerState.tone}
          defaultTitle={composerState.defaultTitle}
          defaultBody={composerState.defaultBody}
          openAudioInitially={composerState.openAudio}
          quotePost={composerState.quotePost}
          editPost={composerState.editPost}
          onClose={() => setComposerState(null)}
          onSaved={(savedPost, wasEdit) => {
            setComposerState(null);
            if (wasEdit) {
              updatePostInState(savedPost);
              showToast('Post updated!');
            } else {
              setPosts((prev) => [savedPost, ...prev]);
              if (savedPost.community) {
                setCommunities((prev) =>
                  prev.map((c) => (c.id === savedPost.community.id ? { ...c, postCount: c.postCount + 1, joined: true } : c))
                );
              }
              loadBootstrap();
              showToast('Published to Logiveil!');
            }
          }}
        />
      )}

      {showCreateComm && (
        <CreateCommunityModal
          onClose={() => setShowCreateComm(false)}
          onCreated={(newComm) => {
            setShowCreateComm(false);
            setCommunities((prev) => [newComm, ...prev]);
            showToast(`Launched c/${newComm.slug}!`);
            openCommunity(newComm.slug);
          }}
        />
      )}

      {showCreateGroup && user && (
        <CreateGroupModal
          currentUser={user}
          onClose={() => setShowCreateGroup(false)}
          onCreated={(newGroup) => {
            setShowCreateGroup(false);
            setGroupsRefreshKey((k) => k + 1);
            showToast(`Created group "${newGroup.name}"!`);
            openChat(newGroup.id);
          }}
        />
      )}

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onSuccess={(authedUser) => {
            setUser(authedUser);
            setAuthModalMode(null);
            showToast(`Welcome, ${authedUser.displayName}!`);
            loadBootstrap();
            loadPosts();
          }}
        />
      )}

      {reportTarget && (
        <ReportModal
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          targetLabel={reportTarget.targetLabel}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            showToast('Report submitted — thank you for keeping Logiveil safe.');
          }}
        />
      )}

      {shareCardPost && (
        <ShareCardModal
          post={shareCardPost}
          currentUser={user}
          onClose={() => setShareCardPost(null)}
          showToast={showToast}
        />
      )}

      {showInstallHelp && (
        <div className="modal-backdrop" onClick={() => setShowInstallHelp(false)}>
          <div className="modal-panel narrow" role="dialog" aria-modal="true" aria-label="Install Logiveil App" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src="/icon.svg?v=2" alt="Logiveil" style={{ width: 30, height: 30, borderRadius: 8 }} />
                Install Logiveil App
              </h2>
              <button type="button" className="icon-btn" onClick={() => setShowInstallHelp(false)}><X size={20} /></button>
            </div>
            <div className="modal-body" style={{ fontSize: '0.9rem', lineHeight: 1.6, color: 'var(--ink-muted)' }}>
              <p style={{ marginTop: 0 }}>Install Logiveil right on your home screen for free—no app store needed:</p>
              <p><strong style={{ color: 'var(--ink)' }}>Android (Chrome):</strong> Tap <strong>⋮</strong> (top-right) → <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
              <p><strong style={{ color: 'var(--ink)' }}>iPhone / iPad (Safari):</strong> Tap the <strong>Share</strong> button → <strong>Add to Home Screen</strong>.</p>
              <p style={{ marginBottom: 0 }}><strong style={{ color: 'var(--ink)' }}>PC / Laptop (Chrome / Edge):</strong> Click the <strong>Install</strong> icon inside the right side of the address bar.</p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-primary" onClick={() => setShowInstallHelp(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}

      {legalTab && <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />}

      {lightboxUrl && (
        <div className="lightbox" onClick={() => setLightboxUrl(null)}>
          <button type="button" className="lightbox-close" onClick={() => setLightboxUrl(null)} aria-label="Close lightbox">
            <X size={24} />
          </button>
          <img src={lightboxUrl} alt="Full size view" onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default function App() {
  return (
    <AudioProvider>
      <LogiveilApp />
    </AudioProvider>
  );
}
