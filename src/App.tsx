import React, { useCallback, useEffect, useState } from 'react';
import { LearningEngineModal } from './components/learning-engine/LearningEngineModal';
import { FlowJourneyHub } from './components/journey/FlowJourneyHub';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Flame,
  Home,
  Layers,
  Menu,
  Moon,
  Search,
  Sparkles,
  Star,
  Sun,
  Trophy,
  UserRound,
  X,
} from 'lucide-react';
import { PreferencesProvider, usePreferences } from './context/PreferencesContext';
import { UserDataProvider, useUserData } from './context/UserDataContext';
import { useAuth } from './context/AuthContext';
import { OnboardingModal } from './components/account/OnboardingModal';
import { AccountModal } from './components/account/AccountModal';
import { avatarUrl } from './services/accountApi';
import { GlobalAudioProvider } from './components/players/GlobalAudioContext';
import { PersistentAudioBar } from './components/players/PersistentAudioBar';
import { YouTubeModalPlayer } from './components/players/YouTubeModalPlayer';
import { ArticleReaderModal } from './components/readers/ArticleReaderModal';
import { renderSectionSvgIcon } from './components/icons/SectionIcons';
import { evaluateEntryReminder, evaluateReminders, loadCachedPrefs } from './services/notifications';
import { getBrowserTimezone } from './services/api';
import { LandingPage } from './components/landing/LandingPage';
import { OfflineIndicator, PWAInstallButton } from './components/pwa/PWAInstallButton';
import { PWAUpdateBanner } from './components/pwa/PWAUpdateBanner';
import { NotificationsPanel } from './components/notifications/NotificationsPanel';
import { NotificationCenter } from './components/notifications/NotificationCenter';
import { computeUnreadCount } from './services/notificationCenter';
import { HelpCenter } from './components/support/HelpCenter';
import { SupportSuggestions } from './components/support/SupportSuggestions';
import { RadioSection } from './components/sections/RadioSection';
import { RadioKaraokeSection } from './components/radio/RadioKaraokeSection';
import { RoleplaySection } from './components/roleplay/RoleplaySection';
import { SocialSection } from './components/social/SocialSection';
import { LiveCommunitySection } from './components/community/LiveCommunitySection';
import { RoomInviteGateModal } from './components/community/RoomInviteGateModal';
import { LiveRoomProvider } from './services/liveRoomContext';
import { captureInviteFromCurrentUrl, clearPendingInviteToken } from './services/roomInviteHelper';
import { captureNativeHandoffFromUrl } from './services/deviceCapabilities';
import { NewsSection } from './components/sections/NewsSection';
import { NewspapersSection } from './components/sections/NewspapersSection';
import { YouTubeSection } from './components/sections/YouTubeSection';
import { DocumentariesSection } from './components/sections/DocumentariesSection';
import { PodcastsSection } from './components/sections/PodcastsSection';
import { MoviesSection } from './components/sections/MoviesSection';
import { LearningSection } from './components/sections/LearningSection';
import { DictionaryHub } from './components/dictionary/DictionaryHub';
import { FloatingDictionaryButton } from './components/dictionary/FloatingDictionaryButton';
import { SentenceMiningWorkspace } from './components/mining/SentenceMiningWorkspace';
import { LearningIntelligenceDashboard } from './components/intelligence/LearningIntelligenceDashboard';
import { SectionShell } from './components/sections/SectionShell';
import { TopicHubSection } from './components/sections/TopicHubSection';
import { SideDrawer } from './components/drawer/SideDrawer';
import { SuperAdminPanel } from './components/admin/SuperAdminPanel';
import { LegalDocs } from './components/support/LegalDocs';
import { supportApi } from './services/supportApi';
import { FavoritesSection } from './components/sections/FavoritesSection';
import { LibrarySection, type LibraryTab } from './components/sections/LibrarySection';
import { SettingsSection } from './components/sections/SettingsSection';
import { UnifiedSearchModal } from './components/sections/UnifiedSearchModal';
import {
  HOME_SECTION_ORDER,
  MAIN_SECTIONS,
  UI_TEXT,
  getSectionSubtitle,
  getSectionTitle,
} from './i18n/translations';
import type { AppSectionId, NewsArticle, UILanguage, YouTubeVideo } from './types/media';

const VALID_SECTIONS = new Set<AppSectionId>([
  'home',
  'community',
  'flow-journey',
  'dictionary',
  'mining',
  'intelligence',
  'radio',
  'radio-karaoke',
  'roleplay',
  'social',
  'notifications',
  'news',
  'newspapers',
  'youtube',
  'documentaries',
  'podcasts',
  'movies',
  'learning',
  'reading',
  'culture',
  'science',
  'kids',
  'favorites',
  'library',
  'settings',
  'superadmin',
  'help',
  'suggestions',
  'notification-settings',
]);

function readSectionFromHash(): AppSectionId {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#/, '') as AppSectionId;
  return VALID_SECTIONS.has(raw) ? raw : 'home';
}

const ModuleArtwork: React.FC<{
  sectionId: Exclude<AppSectionId, 'home' | 'settings'>;
  title: string;
}> = ({ sectionId, title }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full aspect-[16/10] bg-gradient-to-br from-[#0A463E] to-[#041B18] flex items-center justify-center">
        <div className="df-icon-stage w-16 h-16 rounded-2xl flex items-center justify-center">
          {renderSectionSvgIcon(sectionId, 'w-12 h-12')}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full aspect-[16/10] overflow-hidden bg-[#041E1A]">
      <img
        src={`/assets/illustrations/${sectionId}.webp`}
        alt={title}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.04]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#F7F3EA]/90 via-[#F7F3EA]/20 to-transparent dark:from-[#041D1A] dark:via-[#041D1A]/35 dark:to-transparent"
      />
    </div>
  );
};

// Phase 3 — live reminder scheduler: runs once a minute while the app is
// open, evaluates the learner's notification preferences against real
// learning data (due SM-2 reviews, daily goal, streak) and fires deduped
// local reminders through the service worker. Server push is handled by
// sw-notifications.js independently.
const NotificationSchedulerHost: React.FC = () => {
  const { learnerProfile, data } = useUserData();

  React.useEffect(() => {
    if (!learnerProfile) return;
    const buildContext = () => {
      const completedMinutesToday = Math.round(
        learnerProfile.activityEvents
          .filter((ev) => ev.dateKey === new Date().toISOString().slice(0, 10))
          .reduce((sum, ev) => sum + (ev.durationSeconds || 0), 0) / 60
      );
      return {
        dueReviews: data.vocabulary.filter((v) => {
          if (!v.nextReviewAt) return false;
          return new Date(v.nextReviewAt).getTime() <= Date.now();
        }).length,
        dailyGoalMinutes: learnerProfile.dailyGoalMinutes,
        completedMinutesToday,
        goalDone: learnerProfile.dailyGoalMinutes > 0 && completedMinutesToday >= learnerProfile.dailyGoalMinutes,
        activeToday: completedMinutesToday > 0,
        streak: learnerProfile.streak.currentStreak,
        weeklyXp: learnerProfile.xpTransactions
          .filter((tx) => Date.now() - new Date(tx.createdAt).getTime() < 7 * 86_400_000)
          .reduce((sum, tx) => sum + tx.amount, 0),
      };
    };
    // Entry reminder — the "what matters now" moment when the app opens.
    const prefsAtEntry = learnerProfile.notificationPrefs || loadCachedPrefs();
    void evaluateEntryReminder({
      prefs: prefsAtEntry,
      timezone: learnerProfile.timezone || getBrowserTimezone(),
      context: buildContext(),
    });
    const tick = () => {
      const prefs = learnerProfile.notificationPrefs || loadCachedPrefs();
      if (!prefs.enabled) return;
      void evaluateReminders({
        prefs,
        timezone: learnerProfile.timezone || getBrowserTimezone(),
        context: buildContext(),
      });
    };
    const interval = window.setInterval(tick, 60_000);
    return () => window.clearInterval(interval);
  }, [learnerProfile, data.vocabulary]);

  return null;
};

const DeutschFlowWorkspace: React.FC = () => {
  const { data, learnerProfile, latestXpNotice, dismissXpNotice, streakResetNotice, dismissStreakResetNotice } = useUserData();
  const { lang, setLang, theme, toggleTheme, appConfig } = usePreferences();
  const { session, initializing } = useAuth();

  // Account panel (username, level, avatar, logout, permanent deletion) —
  // reachable from the avatar button in the top bar AND from Settings.
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarBust, setAvatarBust] = useState<number>(() => Date.now());
  useEffect(() => {
    const onProfileUpdated = () => setAvatarBust(Date.now());
    window.addEventListener('deutschflow:profile-updated', onProfileUpdated);
    return () => window.removeEventListener('deutschflow:profile-updated', onProfileUpdated);
  }, []);

  // Side drawer (☰) + super-admin identity + platform notices badge +
  // legal document viewer. The super-admin identity comes from the SERVER
  // (whoami) so no client flag can ever forge owner authority.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [hasUnreadNotices, setHasUnreadNotices] = useState(false);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | 'declarations' | null>(null);

  // Unified notification center (🔔 bottom-nav): the canonical session user
  // id keys the per-device read store; the badge counts owner replies +
  // general notices + today's smart reminder that the user has not seen yet.
  const [sessionUserId, setSessionUserId] = useState<string>('');
  const [notifUnread, setNotifUnread] = useState(0);
  useEffect(() => {
    if (!session) {
      setIsSuperAdmin(false);
      setHasUnreadNotices(false);
      setSessionUserId('');
      setNotifUnread(0);
      return;
    }
    let cancelled = false;
    void supportApi
      .whoami()
      .then((r) => {
        if (!cancelled) {
          setIsSuperAdmin(Boolean(r.isSuperAdmin));
          setSessionUserId(r.userId || '');
        }
      })
      .catch(() => undefined);
    void supportApi
      .listNotices()
      .then((r) => {
        if (cancelled) return;
        let seen = 0;
        try {
          seen = Number(localStorage.getItem('df_seen_notices_at_v1') || 0);
        } catch {
          seen = 0;
        }
        setHasUnreadNotices(r.notices.some((n) => new Date(n.createdAt).getTime() > seen));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Bell badge — refresh on session change, on section change, when the tab
  // regains visibility, and on a light 45s cadence (owner replies land while
  // the learner is inside the app too).
  useEffect(() => {
    if (!session || !sessionUserId) {
      setNotifUnread(0);
      return;
    }
    let alive = true;
    const refresh = () => {
      void computeUnreadCount(sessionUserId)
        .then((n) => {
          if (alive) setNotifUnread(n);
        })
        .catch(() => undefined);
    };
    refresh();
    const interval = window.setInterval(refresh, 45_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, sessionUserId]);

  // Legal document rows inside the drawer dispatch this global event.
  useEffect(() => {
    const openLegal = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'terms' || detail === 'privacy' || detail === 'declarations') {
        setLegalDoc(detail);
      }
    };
    window.addEventListener('df-open-legal', openLegal);
    return () => window.removeEventListener('df-open-legal', openLegal);
  }, []);

  const openDrawer = useCallback(() => {
    try {
      localStorage.setItem('df_seen_notices_at_v1', String(Date.now()));
    } catch {
      // private mode — badge simply reappears
    }
    setHasUnreadNotices(false);
    setDrawerOpen(true);
  }, []);

  // Fingerprint-only entry: the app always starts locked on the landing page.
  // The ONLY code that leaves it is handleContinueFromLanding, which runs
  // after a successful biometric scan — never the URL hash, never a
  // restored session token. Signing out (or deleting the account) clears the
  // session → the gate re-locks immediately.
  const [showLanding, setShowLanding] = useState(true);
  const [activeSection, setActiveSection] = useState<AppSectionId>(() => readSectionFromHash());
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('vocab');
  // Bottom-nav بطاقات المراجعة opens the LEAN hub (review cards + vocabulary
  // toggle); the side-menu مكتبتي التعليمية opens the FULL library. Flow
  // Journey sub-rows pick their destination tab.
  const [libraryMode, setLibraryMode] = useState<'hub' | 'full'>('full');
  const [journeyTab, setJourneyTab] = useState<'overview' | 'cefr' | 'reports'>('overview');
  const [communityRoomId, setCommunityRoomId] = useState<string | undefined>(undefined);
  const [pendingNativeHandoff, setPendingNativeHandoff] = useState<{ roomId: string | null; requestSharePicker: boolean }>(() =>
    captureNativeHandoffFromUrl(true)
  );
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => captureInviteFromCurrentUrl(true));
  const [inviteGateToken, setInviteGateToken] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const syncInvite = () => {
      const tok = captureInviteFromCurrentUrl(true);
      if (tok) setPendingInviteToken(tok);
    };
    window.addEventListener('popstate', syncInvite);
    return () => window.removeEventListener('popstate', syncInvite);
  }, []);

  useEffect(() => {
    if (!initializing && !session) {
      setShowLanding(true);
      setAccountOpen(false);
    }
  }, [initializing, session]);

  useEffect(() => {
    if (showLanding || !session) return;
    if (!pendingNativeHandoff.roomId && !pendingNativeHandoff.requestSharePicker) return;
    const targetRoomId = pendingNativeHandoff.roomId || undefined;
    if (pendingNativeHandoff.requestSharePicker && typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem('df_native_share_pending', '1');
      } catch {
        // ignore restricted storage
      }
    }
    setPendingNativeHandoff({ roomId: null, requestSharePicker: false });
    setActiveSection('community');
    if (targetRoomId) setCommunityRoomId(targetRoomId);
  }, [showLanding, session, pendingNativeHandoff]);

  // Active modals
  const [readingArticle, setReadingArticle] = useState<NewsArticle | null>(null);
  const [activeVideo, setActiveVideo] = useState<{
    video: YouTubeVideo;
    related: YouTubeVideo[];
  } | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      const rawHash = window.location.hash.replace(/^#/, '');
      if (!rawHash) {
        // Back at the bare URL: the app re-locks until the next scan
        setShowLanding(true);
        return;
      }
      // A section hash only changes the destination; it never unlocks
      setActiveSection(readSectionFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateTo = useCallback(
    (
      sec: AppSectionId,
      opts?: { libTab?: LibraryTab; journeyTab?: 'overview' | 'cefr' | 'reports'; libraryMode?: 'hub' | 'full'; communityRoomId?: string }
    ) => {
      if (opts?.libTab) {
        setLibraryTab(opts.libTab);
      } else if (sec === 'library') {
        setLibraryTab('vocab');
      }
      if (opts?.libraryMode) setLibraryMode(opts.libraryMode);
      if (opts?.journeyTab) setJourneyTab(opts.journeyTab);
      if (opts?.communityRoomId !== undefined) setCommunityRoomId(opts.communityRoomId);
      setActiveSection(sec);
      if (typeof window !== 'undefined') {
        const nextHash = sec === 'home' ? '#home' : `#${sec}`;
        if (window.location.hash !== nextHash) {
          window.history.pushState(null, '', nextHash);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    []
  );

  // Called exclusively by the auth panel after the server has verified the
  // credential (password / fingerprint / Google). The owner requirement: a
  // signed-in learner ALWAYS lands on the main interface (الواجهة الرئيسية)
  // with the primary icons — except when resuming a verified room invite deep-link.
  const handleContinueFromLanding = useCallback(() => {
    setShowLanding(false);
    const pending = pendingInviteToken || captureInviteFromCurrentUrl(true);
    if (pending) {
      setInviteGateToken(pending);
      setPendingInviteToken(null);
      navigateTo('community');
      return;
    }
    if (pendingNativeHandoff.roomId || pendingNativeHandoff.requestSharePicker) {
      const targetRoomId = pendingNativeHandoff.roomId || undefined;
      if (pendingNativeHandoff.requestSharePicker && typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem('df_native_share_pending', '1');
        } catch {
          // ignore restricted storage
        }
      }
      setPendingNativeHandoff({ roomId: null, requestSharePicker: false });
      navigateTo('community', { communityRoomId: targetRoomId });
      return;
    }
    navigateTo('home');
  }, [navigateTo, pendingInviteToken, pendingNativeHandoff]);

  const ui = UI_TEXT[lang];
  const isRtl = lang === 'ar';

  if (showLanding) {
    return (
      <>
        <PWAUpdateBanner lang={lang} />
        <LandingPage
          lang={lang}
          onChangeLang={setLang}
          theme={theme}
          onToggleTheme={toggleTheme}
          onContinue={handleContinueFromLanding}
          appConfig={appConfig}
        />
        <OfflineIndicator lang={lang} />
        <PersistentAudioBar hasBottomNav={false} />
      </>
    );
  }

  const hiddenSet = new Set(appConfig?.hiddenModuleIds || []);
  const orderedSections = HOME_SECTION_ORDER
    .map((id) => MAIN_SECTIONS.find((s) => s.id === id))
    // The dictionary lives on its always-visible floating button, and the
    // leaderboard & friends panel moved into the avatar modal — home-grid
    // cards for them are redundant, so they render there only.
    // مكتبتي التعليمية و«المفضلة وقوائمي» انتقلتا إلى القائمة الجانبية ☰
    // (طلب المالك) — تبقيان قسماً كاملين يفتحان من الدرج.
    .filter(
      (s): s is (typeof MAIN_SECTIONS)[number] =>
        Boolean(
          s &&
          !hiddenSet.has(s.id) &&
          s.id !== 'dictionary' &&
          s.id !== 'social' &&
          s.id !== 'favorites' &&
          s.id !== 'library'
        )
    );

  const heroTitle =
    (lang === 'ar'
      ? appConfig?.heroTitleAr
      : lang === 'de'
      ? appConfig?.heroTitleDe
      : appConfig?.heroTitleEn) || ui.tagline;

  const heroSubtitle =
    (lang === 'ar'
      ? appConfig?.heroSubtitleAr
      : lang === 'de'
      ? appConfig?.heroSubtitleDe
      : appConfig?.heroSubtitleEn) ||
    (lang === 'ar'
      ? 'اكتشف، تعلّم واستمتع بمحتوى ألماني أصلي لتطوير لغتك يومياً عبر الإذاعة، الأخبار، الصحف، الفيديو، البودكاست والقراءة التفاعلية.'
      : lang === 'de'
      ? 'Entdecke, lerne und erlebe authentische deutsche Medien – Radio, Nachrichten, Zeitungen, German Studio, Dokus, Podcasts und Leseraum.'
      : 'Discover, learn, and immerse yourself daily with live German radio, news, newspapers, German Studio, documentaries, podcasts, and interactive reading.');

  const announcement =
    lang === 'ar'
      ? appConfig?.announcementAr
      : lang === 'de'
      ? appConfig?.announcementDe
      : appConfig?.announcementEn;

  const bottomNavLabels = {
    flashcards: lang === 'de' ? 'Karten' : lang === 'en' ? 'Review Cards' : 'بطاقات المراجعة',
    flowJourney: 'My Flow Journey',
    favorites: lang === 'de' ? 'Favoriten' : lang === 'en' ? 'Favorites' : 'المفضلة',
    home: lang === 'de' ? 'Start' : lang === 'en' ? 'Home' : 'الرئيسية',
    alerts: lang === 'de' ? 'Hinweise' : lang === 'en' ? 'Alerts' : 'الإشعارات',
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F3EA] text-[#172320] dark:bg-[#041B18] dark:text-[#F4EFE3]">
      {/* Thin Top German Tricolor Hairline */}
      <div className="h-[3px] w-full flex shrink-0" aria-hidden="true">
        <div className="flex-1 bg-[#111111]" />
        <div className="flex-1 bg-[#DD0000]" />
        <div className="flex-1 bg-[#FFCE00]" />
      </div>

      {/* Auto-Update Prompt Banner */}
      <PWAUpdateBanner lang={lang} />

      {/* Official Glassmorphic Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[#F7F3EA]/92 dark:bg-[#041D1A]/88 backdrop-blur-md border-b border-[#0D4A42]/12 dark:border-[#3EF2DF]/22">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Side-drawer opener — the FIRST control of the whole interface,
              placed before the app logo as the entry to the full menu. */}
          <button
            type="button"
            onClick={openDrawer}
            aria-label={lang === 'ar' ? 'القائمة الجانبية' : lang === 'de' ? 'Menü öffnen' : 'Open menu'}
            title={lang === 'ar' ? 'القائمة الجانبية — كل الأقسام والإعدادات' : 'Side menu'}
            className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#093D38] dark:bg-[#08332E] border border-[#3EF2DF]/30 dark:border-[#3EF2DF]/38 text-[#E8C35A] hover:border-[#C8962E] dark:hover:border-[#E8C35A] flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <Menu className="w-5 h-5" />
            {hasUnreadNotices && (
              <span className="absolute top-1 end-1 w-2.5 h-2.5 rounded-full bg-red-500 border-2 border-[#F7F3EA] dark:border-[#041D1A]" />
            )}
          </button>

          {/* Brand Logo + Wordmark */}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex items-center gap-2.5 text-start cursor-pointer whitespace-nowrap shrink-0"
          >
            <img
              src="/brand/deutschflow-logo.png"
              alt="DeutschFlow"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-[#D4AF37]/75 shadow-sm object-cover shrink-0"
            />
            <span className="text-base sm:text-xl font-editorial font-bold tracking-tight text-[#093D38] dark:text-white">
              Deutsch<span className="text-[#C8962E] dark:text-[#E8C35A]">Flow</span>
            </span>
          </button>

          {/* Controls: Account avatar + PWA Install + Theme Toggle + Language Switch + Unified Search */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {session && (
              <button
                type="button"
                onClick={() => {
                  setAvatarBust(Date.now());
                  setAccountOpen(true);
                }}
                aria-label={lang === 'ar' ? 'حسابي' : lang === 'de' ? 'Mein Konto' : 'My account'}
                title={lang === 'ar' ? 'حسابي — الملف، الصورة، الخروج' : lang === 'de' ? 'Mein Konto' : 'My account'}
                className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border-2 border-[#E8C35A]/70 bg-[#0E4F47] hover:border-[#C8962E] flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <UserRound className="w-4 h-4 text-[#E8C35A]" />
                <img
                  src={avatarUrl(session.userId, avatarBust)}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  onLoad={(e) => {
                    e.currentTarget.style.display = '';
                  }}
                />
              </button>
            )}

            <PWAInstallButton lang={lang} variant="header" />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={
                theme === 'dark'
                  ? lang === 'ar'
                    ? 'الوضع الفاتح'
                    : 'Light Mode'
                  : lang === 'ar'
                  ? 'الوضع الداكن'
                  : 'Dark Mode'
              }
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 text-[#093D38] dark:text-[#E8C35A] hover:border-[#C8962E] flex items-center justify-center cursor-pointer transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Language Segmented Pill (EN | DE | AR) */}
            <div
              className="flex items-center bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/30 rounded-full p-0.5 text-[11px] sm:text-xs shadow-2xs"
              role="group"
              aria-label="Interface language"
            >
              {(['en', 'de', 'ar'] as UILanguage[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2 sm:px-2.5 py-1 rounded-full font-semibold uppercase cursor-pointer transition-colors ${
                    lang === code
                      ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                      : 'text-[#52615D] dark:text-[#CFE5E0] hover:text-[#093D38] dark:hover:text-white'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            {/* Unified Search Pill */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[#093D38] text-white hover:bg-[#052522] dark:bg-[#08332E] dark:border dark:border-[#3EF2DF]/38 dark:hover:border-[#E8C35A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              <Search className="w-3.5 h-3.5 text-[#E8C35A]" />
              <span className="hidden sm:inline">{ui.unifiedSearch}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1">
        {/* Live Community room session — HOISTED to app level (owner request §5):
            joining a room keeps its audio alive across ALL navigation; the
            floating room bar (inside the provider) offers Return/Mic/Leave
            while browsing anywhere else in the app. */}
        <LiveRoomProvider lang={lang} onReturnToRoom={() => navigateTo('community')}>
        {/* 7-day inactivity policy notice (server-authoritative): the streak
            and temporary rewards were reset — permanent achievements remain. */}
        {streakResetNotice && (
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4">
            <div className="rounded-2xl bg-[#FFF9E8] dark:bg-[#3A2E05]/60 border border-[#C8962E]/35 px-4 py-3 flex items-start gap-2.5">
              <Flame className="w-4 h-4 text-[#C8962E] dark:text-[#E8C35A] mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#6E4F12] dark:text-[#FBE8A6]">
                  {lang === 'ar'
                    ? 'انقطعتَ 7 أيام متتالية — سلسلتك تبدأ من جديد اليوم!'
                    : lang === 'de'
                    ? '7 Tage ohne Aktivität — deine Serie startet heute neu!'
                    : '7 days away — your streak restarts today!'}
                </p>
                <p className="text-[11px] text-[#6E4F12]/85 dark:text-[#FBE8A6]/80 mt-0.5 leading-relaxed">
                  {lang === 'ar'
                    ? 'وفق سياسة الاستمرارية أُعيد ضبط السلسلة والمكافآت المؤقتة (الهدايا والشارات المؤقتة)، بينما إنجازاتك الدائمة وتقدمك التعليمي محفوظان كما هما.'
                    : lang === 'de'
                    ? 'Serie und temporäre Belohnungen wurden gemäß der Kontinuitätsrichtlinie zurückgesetzt — dauerhafte Erfolge und dein Fortschritt bleiben erhalten.'
                    : 'The streak and temporary rewards were reset per the continuity policy — permanent achievements and your learning progress are kept.'}
                </p>
              </div>
              <button
                type="button"
                onClick={dismissStreakResetNotice}
                aria-label="dismiss"
                className="text-[#6E4F12] dark:text-[#FBE8A6] hover:opacity-70 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {activeSection === 'home' ? (
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-32">
            {announcement && announcement.trim() && (
              <div className="mb-4 rounded-2xl bg-[#D4AF37]/15 border border-[#C8962E]/35 px-4 py-2.5 text-xs font-medium text-[#6E4F12] dark:text-[#FBE8A6] text-center">
                {announcement}
              </div>
            )}

            {/* Official Reference Hero Banner (Brandenburg Gate + Holographic Heart + Berlin Tower) */}
            <section className="relative overflow-hidden rounded-3xl border border-[#0D4A42]/18 dark:border-[#3EF2DF]/32 bg-[#052622] text-white shadow-xl mb-7 min-h-[210px] sm:min-h-[245px] flex items-center">
              {/* Left visual backdrop (Brandenburg Gate + glowing German flag) */}
              <img
                src="/assets/illustrations/hero-left.webp"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-y-0 left-0 w-[56%] sm:w-[48%] h-full object-cover object-left opacity-80 dark:opacity-90"
              />
              {/* Right visual backdrop (Holographic heart + Berlin Fernsehturm) */}
              <img
                src="/assets/illustrations/hero-right.webp"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-y-0 right-0 w-[56%] sm:w-[48%] h-full object-cover object-right opacity-80 dark:opacity-90"
              />
              {/* Atmospheric readable gradient scrim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041B18]/75 via-[#052924]/88 to-[#041B18]/75"
              />

              {/* Centered Editorial Copy & Personal Stats */}
              <div className="relative z-10 w-full px-5 sm:px-10 py-6 sm:py-8 text-center max-w-3xl mx-auto space-y-3.5">
                <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-[#E8C35A]">
                  Your German Media Universe
                </p>
                <h1 className="text-2xl sm:text-4xl font-editorial font-bold text-white leading-tight drop-shadow-sm">
                  {heroTitle}
                </h1>
                <p className="text-xs sm:text-sm text-[#DFECE9] leading-relaxed max-w-2xl mx-auto">
                  {heroSubtitle}
                </p>

                {/* Quick Personal Learning Strip */}
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 text-xs">
                  <div className="px-3.5 py-1.5 rounded-full bg-white/10 border border-[#3EF2DF]/30 backdrop-blur-sm">
                    <strong className="text-[#7FF9EB] font-mono-num me-1.5">
                      {Math.round(data.exposureMinutes)}
                    </strong>
                    <span className="text-[#DFECE9]">{ui.minutesExposure}</span>
                  </div>
                  <div className="px-3.5 py-1.5 rounded-full bg-white/10 border border-[#E8C35A]/35 backdrop-blur-sm">
                    <strong className="text-[#E8C35A] font-mono-num me-1.5">
                      {data.vocabulary.length}
                    </strong>
                    <span className="text-[#DFECE9]">{ui.vocabSavedCount}</span>
                  </div>
                  {data.history[0] && (
                    <button
                      type="button"
                      onClick={openDrawer}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/18 border border-white/20 backdrop-blur-sm max-w-[230px] truncate cursor-pointer text-[#F7F3EA]"
                    >
                      <span className="text-[#E8C35A] me-1">{ui.recentTitle}:</span>
                      <span className="font-german" dir="ltr">
                        {data.history[0].title}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Flow Journey 2.0 Quick Banner */}
            {appConfig?.learningConfig?.featureFlags?.flowJourneyEnabled !== false && (
              <section className="mb-6 df-card rounded-2xl p-4 sm:p-5 border border-[#C8962E]/35 bg-gradient-to-r from-[#093D38]/8 via-white/95 to-[#E8C35A]/12 dark:from-[#072B26] dark:via-[#062420] dark:to-[#0A3730] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] font-bold">
                      Flow Journey 2.0
                    </span>
                    <span className="font-mono-num font-bold text-[#093D38] dark:text-[#7FF9EB]">
                      CEFR {learnerProfile?.cefrLevel || 'A1'}
                    </span>
                    <span className="font-mono-num font-bold text-[#B68934] dark:text-[#E8C35A]">
                      {learnerProfile?.totalXp ?? 0} XP
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num font-bold text-[#D85A40] dark:text-[#FF957E]">
                      <Flame className="w-3.5 h-3.5" />
                      {learnerProfile?.streak.currentStreak ?? 0} {lang === 'en' ? 'days' : 'أيام'}
                    </span>
                    {learnerProfile?.dailyMissions && (
                      <span className="text-[#52615D] dark:text-[#9EC5BE] font-mono-num">
                        · {lang === 'en' ? 'Missions' : 'المهام'}:{' '}
                        {learnerProfile.dailyMissions.filter((m) => m.completed).length}/
                        {learnerProfile.dailyMissions.length}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-[#172320] dark:text-[#E8F3F0]">
                    {lang === 'de'
                      ? 'Tägliche Lernmissionen, strukturierter CEFR-Pfad (A1–B2), KI-Lernstudio & Wochenbericht'
                      : lang === 'en'
                      ? 'Daily Missions, Structured CEFR Path (A1–B2), Smart Vocabulary Bank & Weekly Report'
                      : 'رحلتك اليومية لتعلّم الألمانية: المهام اليومية، مسار المستويات CEFR، بنك المفردات الذكي والتقرير الأسبوعي'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => navigateTo('flow-journey')}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#C8962E] text-[#041B18] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md hover:brightness-105 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {lang === 'de'
                      ? 'Flow Journey öffnen'
                      : lang === 'en'
                      ? 'Open Flow Journey'
                      : 'ابدأ رحلتي اليوم'}
                  </span>
                </button>
              </section>
            )}

            {/* 14 Module Cards Grid matching Reference Images 1 & 2 (3-col RTL Row 3 = reading | learning | documentaries) */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-5">
              {orderedSections.map((sec) => {
                const title = getSectionTitle(sec, lang);
                const subtitle = getSectionSubtitle(sec, lang);

                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => navigateTo(sec.id)}
                    className="group df-module-card rounded-2xl overflow-hidden text-start flex flex-col justify-between cursor-pointer"
                  >
                    <ModuleArtwork sectionId={sec.id} title={title} />

                    <div className="p-3 sm:p-4 flex items-center justify-between gap-2.5 flex-1">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm sm:text-base font-bold text-[#093D38] dark:text-white leading-snug truncate">
                          {title}
                        </h2>
                        <p className="text-[11px] sm:text-xs text-[#52615D] dark:text-[#A9C9C3] leading-relaxed line-clamp-2 mt-0.5">
                          {subtitle}
                        </p>
                      </div>

                      {/* Signature Gold Directional Action Circle */}
                      <span
                        aria-hidden="true"
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] flex items-center justify-center shrink-0 shadow-md transition-transform duration-200 group-hover:scale-110"
                      >
                        {isRtl ? (
                          <ArrowLeft className="w-4 h-4 stroke-[2.4]" />
                        ) : (
                          <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : activeSection === 'intelligence' ? (
          <SectionShell sectionId="intelligence" lang={lang} onBack={() => navigateTo('home')}>
            <LearningIntelligenceDashboard lang={lang} onNavigate={(sec) => navigateTo(sec)} />
          </SectionShell>
        ) : activeSection === 'dictionary' ? (
          <SectionShell sectionId="dictionary" lang={lang} onBack={() => navigateTo('home')}>
            <DictionaryHub lang={lang} onBack={() => navigateTo('home')} />
          </SectionShell>
        ) : activeSection === 'mining' ? (
          <SectionShell sectionId="mining" lang={lang} onBack={() => navigateTo('home')}>
            <SentenceMiningWorkspace lang={lang} />
          </SectionShell>
        ) : activeSection === 'flow-journey' ? (
          <FlowJourneyHub
            lang={lang}
            initialTab={journeyTab}
            onBack={() => navigateTo('home')}
            onNavigate={(sec) => navigateTo(sec)}
          />
        ) : activeSection === 'radio-karaoke' ? (
          <RadioKaraokeSection
            lang={lang}
            onBack={() => navigateTo('home')}
            onGoMining={() => navigateTo('mining')}
          />
        ) : activeSection === 'roleplay' ? (
          <RoleplaySection
            lang={lang}
            onBack={() => navigateTo('home')}
            onNavigate={(sec) => navigateTo(sec)}
          />
        ) : activeSection === 'community' ? (
          <div className="mx-auto max-w-[1420px] px-2 sm:px-5 pt-2 pb-28 sm:pb-24">
            <LiveCommunitySection
              lang={lang}
              onBack={() => navigateTo('home')}
              deepLinkRoomId={communityRoomId}
              onRoomConsumed={() => setCommunityRoomId(undefined)}
            />
          </div>
        ) : activeSection === 'social' ? (
          <SocialSection lang={lang} onBack={() => navigateTo('home')} />
        ) : activeSection === 'notifications' ? (
          <NotificationCenter
            lang={lang}
            userId={sessionUserId}
            onBack={() => navigateTo('home')}
            onNavigate={(target) =>
              target === 'review-cards'
                ? navigateTo('library', { libTab: 'flashcards', libraryMode: 'hub' })
                : navigateTo('home')
            }
            onOpenNotificationSettings={() => navigateTo('notification-settings')}
            onUnreadChange={setNotifUnread}
            onOpenLiveRoom={(roomId) => navigateTo('community', { communityRoomId: roomId })}
          />
        ) : activeSection === 'notification-settings' ? (
          <SectionShell sectionId="notifications" lang={lang} onBack={() => navigateTo('home')}>
            <div className="py-4">
              <NotificationsPanel lang={lang} />
            </div>
          </SectionShell>
        ) : activeSection === 'help' ? (
          <SectionShell sectionId="help" lang={lang} onBack={() => navigateTo('home')}>
            <div className="py-4 max-w-3xl mx-auto">
              <HelpCenter lang={lang} />
            </div>
          </SectionShell>
        ) : activeSection === 'suggestions' ? (
          <SectionShell sectionId="suggestions" lang={lang} onBack={() => navigateTo('home')}>
            <div className="py-4 max-w-3xl mx-auto">
              <SupportSuggestions />
            </div>
          </SectionShell>
        ) : activeSection === 'radio' ? (
          <RadioSection lang={lang} onBack={() => navigateTo('home')} />
        ) : activeSection === 'news' ? (
          <NewsSection
            sectionId="news"
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
          />
        ) : activeSection === 'newspapers' ? (
          <NewspapersSection
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
          />
        ) : activeSection === 'youtube' ? (
          <YouTubeSection
            sectionId="youtube"
            lang={lang}
            onBack={() => navigateTo('home')}
            onSelectVideo={(video, related) => setActiveVideo({ video, related })}
          />
        ) : activeSection === 'documentaries' ? (
          <DocumentariesSection
            lang={lang}
            onBack={() => navigateTo('home')}
            onSelectVideo={(video, related) => setActiveVideo({ video, related })}
          />
        ) : activeSection === 'podcasts' ? (
          <PodcastsSection lang={lang} onBack={() => navigateTo('home')} />
        ) : activeSection === 'movies' ? (
          <MoviesSection lang={lang} onBack={() => navigateTo('home')} />
        ) : activeSection === 'learning' ? (
          <LearningSection
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
            onSelectVideo={(video, related) => setActiveVideo({ video, related })}
          />
        ) : activeSection === 'reading' ? (
          <NewsSection
            sectionId="reading"
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
          />
        ) : activeSection === 'culture' ||
          activeSection === 'science' ||
          activeSection === 'kids' ? (
          <TopicHubSection
            sectionId={activeSection}
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
            onSelectVideo={(video, related) => setActiveVideo({ video, related })}
          />
        ) : activeSection === 'favorites' ? (
          <FavoritesSection
            lang={lang}
            onBack={() => navigateTo('home')}
            onOpenArticle={setReadingArticle}
            onSelectVideo={(video, related) => setActiveVideo({ video, related })}
          />
        ) : activeSection === 'settings' ? (
          <SettingsSection
            onBack={() => navigateTo('home')}
            onNavigate={(sec) => navigateTo(sec)}
          />
        ) : activeSection === 'superadmin' ? (
          <section className="pb-28">
            <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-4">
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className="mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[#093D38] dark:text-[#E8C35A] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                العودة إلى الرئيسية
              </button>
              <SuperAdminPanel lang={lang} denied={!isSuperAdmin} />
            </div>
          </section>
        ) : (
          <LibrarySection
            lang={lang}
            initialTab={libraryTab}
            mode={libraryMode}
            onBack={() => navigateTo('home')}
          />
        )}
        </LiveRoomProvider>
      </main>

      {/* Floating Smart Dictionary shortcut — elegant colorful icon, one tap away from anywhere */}
      {activeSection !== 'dictionary' && (
        <FloatingDictionaryButton lang={lang} onClick={() => navigateTo('dictionary')} />
      )}

      {/* Fixed Glassmorphic Bottom Navigation Bar — 5 entries per the owner's
          redesign: review-cards hub, My Flow Journey, home orb, favorites,
          vocabulary & sentences. Settings live in the side drawer (☰). */}
      <nav
        aria-label="Primary bottom navigation"
        className="df-bottom-nav fixed bottom-2.5 inset-x-2.5 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(640px,calc(100%-2rem))] z-40 rounded-3xl px-2 sm:px-4 py-1.5"
      >
        <div className="grid grid-cols-5 items-center gap-0.5 sm:gap-1">
          {/* 1. Review Cards hub (Right in RTL): review cards + my vocabulary */}
          <button
            type="button"
            onClick={() => navigateTo('library', { libTab: 'flashcards', libraryMode: 'hub' })}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-colors cursor-pointer ${
              activeSection === 'library' && libraryTab === 'flashcards'
                ? 'text-[#C8962E] dark:text-[#E8C35A]'
                : 'text-[#52615D] dark:text-[#B9D7D1] hover:text-[#093D38] dark:hover:text-white'
            }`}
          >
            <Layers className="w-5 h-5" />
            <span className="text-[9.5px] sm:text-[10.5px] font-semibold truncate max-w-full px-0.5">
              {bottomNavLabels.flashcards}
            </span>
          </button>

          {/* 2. My Flow Journey (moved out of the library per the owner) */}
          <button
            type="button"
            onClick={() => navigateTo('flow-journey', { journeyTab: 'overview' })}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-colors cursor-pointer ${
              activeSection === 'flow-journey'
                ? 'text-[#C8962E] dark:text-[#E8C35A]'
                : 'text-[#52615D] dark:text-[#B9D7D1] hover:text-[#093D38] dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-5 h-5" />
            <span className="text-[9.5px] sm:text-[10.5px] font-semibold truncate max-w-full px-0.5">
              {bottomNavLabels.flowJourney}
            </span>
          </button>

          {/* 3. Center Glowing Golden Home Orb */}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex flex-col items-center justify-center -mt-4 cursor-pointer group"
          >
            <span
              className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-transform group-hover:scale-105 ${
                activeSection === 'home'
                  ? 'bg-gradient-to-br from-[#F7D774] via-[#D4AF37] to-[#B8821D] text-[#041B18] border-[#FFF3C4] shadow-[0_0_20px_rgba(232,195,90,0.55)]'
                  : 'bg-[#093D38] text-[#E8C35A] border-[#E8C35A]/65 dark:bg-[#0B463F] shadow-lg'
              }`}
            >
              <Home className="w-5 h-5" />
            </span>
            <span
              className={`text-[9.5px] sm:text-[10.5px] font-bold mt-0.5 ${
                activeSection === 'home'
                  ? 'text-[#093D38] dark:text-[#E8C35A]'
                  : 'text-[#52615D] dark:text-[#B9D7D1]'
              }`}
            >
              {bottomNavLabels.home}
            </span>
          </button>

          {/* 4. Favorites */}
          <button
            type="button"
            onClick={() => navigateTo('favorites')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-colors cursor-pointer ${
              activeSection === 'favorites'
                ? 'text-[#C8962E] dark:text-[#E8C35A]'
                : 'text-[#52615D] dark:text-[#B9D7D1] hover:text-[#093D38] dark:hover:text-white'
            }`}
          >
            <Star className="w-5 h-5" />
            <span className="text-[9.5px] sm:text-[10.5px] font-semibold truncate max-w-full px-0.5">
              {bottomNavLabels.favorites}
            </span>
          </button>

          {/* 5. Unified Notifications bell (replaces مفرداتي وجملي — the
              vocabulary & sentences bank stays inside بطاقات المراجعة): owner
              replies, general notices, today's smart reminder + unread badge. */}
          <button
            type="button"
            onClick={() => navigateTo('notifications')}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-colors cursor-pointer ${
              activeSection === 'notifications'
                ? 'text-[#C8962E] dark:text-[#E8C35A]'
                : 'text-[#52615D] dark:text-[#B9D7D1] hover:text-[#093D38] dark:hover:text-white'
            }`}
            aria-label="الإشعارات"
          >
            <span className="relative">
              <Bell className="w-5 h-5" />
              {notifUnread > 0 && (
                <span className="absolute -top-1.5 -end-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E4B10C] text-[#041B18] text-[9px] font-extrabold flex items-center justify-center border border-[#FFF3C4] shadow-sm">
                  {notifUnread > 9 ? '9+' : notifUnread}
                </span>
              )}
            </span>
            <span className="text-[9.5px] sm:text-[10.5px] font-semibold truncate max-w-full px-0.5">
              {bottomNavLabels.alerts}
            </span>
          </button>
        </div>
      </nav>

      {/* Modals & Persistent Audio Player */}
      <YouTubeModalPlayer
        video={activeVideo?.video || null}
        relatedVideos={activeVideo?.related || []}
        onSelectRelated={(video) =>
          setActiveVideo((prev) => (prev ? { video, related: prev.related } : null))
        }
        onClose={() => setActiveVideo(null)}
      />

      <ArticleReaderModal
        article={readingArticle}
        onClose={() => setReadingArticle(null)}
      />

      <UnifiedSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenArticle={setReadingArticle}
        onSelectVideo={(video, related) => setActiveVideo({ video, related })}
        onNavigateSection={(sec) => navigateTo(sec)}
      />

      <LearningEngineModal />

      {latestXpNotice && (
        <div className="fixed top-20 end-4 z-50 max-w-xs rounded-2xl bg-[#093D38] dark:bg-[#072B26] text-white border border-[#E8C35A]/60 shadow-2xl px-4 py-3 flex items-start gap-3">
          <Trophy className="w-5 h-5 text-[#E8C35A] shrink-0 mt-0.5" />
          <div className="flex-1 text-xs space-y-0.5">
            {latestXpNotice.xpAmount > 0 && (
              <p className="font-bold text-[#E8C35A] font-mono-num">
                +{latestXpNotice.xpAmount} Flow XP
              </p>
            )}
            <p className="font-semibold">
              {lang === 'en' ? latestXpNotice.labelEn : latestXpNotice.labelAr}
            </p>
            {latestXpNotice.achievements.length > 0 && (
              <p className="text-[11px] text-[#7FF9EB]">
                وسام جديد: {latestXpNotice.achievements.map((a) => a.titleAr).join(' · ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={dismissXpNotice}
            className="text-white/75 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator lang={lang} />
      <PersistentAudioBar hasBottomNav />
      <NotificationSchedulerHost />
      {/* Unified account onboarding: username + country + German level wizard,
          shown once after sign-in when the canonical profile is incomplete. */}
      <OnboardingModal lang={lang} />

      {/* Account panel from the top-bar avatar: profile, level, avatar change,
          logout and permanent deletion. */}
      <AccountModal open={accountOpen} lang={lang} onClose={() => setAccountOpen(false)} />

      {/* Side drawer (☰): profile, my library, favorites & lists, the full
          settings tree, language, legal documents, super-admin entry. */}
      <SideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onNavigate={(sec, opts) => navigateTo(sec as AppSectionId, opts)}
        onOpenAccount={() => {
          setAvatarBust(Date.now());
          setAccountOpen(true);
        }}
        isSuperAdmin={isSuperAdmin}
        hasUnreadNotices={hasUnreadNotices}
        onOpenNoticesPanel={() => undefined}
      />

      {/* Legal documents viewer (terms / privacy / user declarations) */}
      {legalDoc && <LegalDocs initial={legalDoc} onClose={() => setLegalDoc(null)} />}

      {/* Authenticated Room Invite Link Gate Modal (§7) */}
      {inviteGateToken && (
        <RoomInviteGateModal
          token={inviteGateToken}
          lang={lang}
          onEnterRoom={(roomId) => {
            clearPendingInviteToken();
            setInviteGateToken(null);
            navigateTo('community', { communityRoomId: roomId });
          }}
          onBrowseRooms={() => {
            clearPendingInviteToken();
            setInviteGateToken(null);
            navigateTo('community');
          }}
          onBrowseFriends={() => {
            clearPendingInviteToken();
            setInviteGateToken(null);
            navigateTo('community');
          }}
          onClose={() => {
            clearPendingInviteToken();
            setInviteGateToken(null);
          }}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <PreferencesProvider>
      <UserDataProvider>
        <GlobalAudioProvider>
          <DeutschFlowWorkspace />
        </GlobalAudioProvider>
      </UserDataProvider>
    </PreferencesProvider>
  );
}
