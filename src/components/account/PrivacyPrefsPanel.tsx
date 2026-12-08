// DeutschFlow — Privacy preferences panel (إعدادات الخصوصية).
// The exact five toggles the owner approved (screenshot reference): control
// what other users can see about you — your email and private data are NEVER
// shown. Shared by Settings screen and the side drawer's settings subtree.
// Backed by PATCH /api/social/privacy (server-authoritative social_prefs).
import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  ShieldCheck,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { fetchSocialMe, updateSocialPrivacy, type SocialMe, type SocialPrefs } from '../../services/phase3Api';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';

const LABELS = {
  ar: {
    title: 'الخصوصية',
    desc: 'تحكم فيما يراه الآخرون عنك. لا يظهر بريدك أو بياناتك الخاصة أبداً.',
    showOnLeaderboard: 'ظهور في لوحة الترتيب',
    showDisplayName: 'إظهار اسمي المعروض',
    showLevel: 'إظهار المستوى',
    showStreak: 'إظهار السلسلة',
    allowRequests: 'استقبال طلبات الصداقة',
    saved: 'تم الحفظ ✓',
    signIn: 'سجّل الدخول بحسابك لضبط خصوصيتك.',
    footnote: 'بريدك الإلكتروني وبيانات حسابك الخاصة لا تظهر أبداً لأي مستخدم آخر.',
  },
  de: {
    title: 'Datenschutz',
    desc: 'Bestimme, was andere über dich sehen. Deine E-Mail und privaten Daten bleiben immer privat.',
    showOnLeaderboard: 'In der Rangliste erscheinen',
    showDisplayName: 'Meinen Anzeigenamen zeigen',
    showLevel: 'Mein Niveau zeigen',
    showStreak: 'Meine Serie zeigen',
    allowRequests: 'Freundschaftsanfragen erlauben',
    saved: 'Gespeichert ✓',
    signIn: 'Melde dich an, um deine Privatsphäre zu steuern.',
    footnote: 'Deine E-Mail und private Kontodaten werden nie anderen Nutzern angezeigt.',
  },
  en: {
    title: 'Privacy',
    desc: 'Control what others can see about you. Your email and private data are never shown.',
    showOnLeaderboard: 'Appear on the leaderboard',
    showDisplayName: 'Show my display name',
    showLevel: 'Show my level',
    showStreak: 'Show my streak',
    allowRequests: 'Receive friend requests',
    saved: 'Saved ✓',
    signIn: 'Sign in to control your privacy.',
    footnote: 'Your email and private account data are never shown to other users.',
  },
} as const;

export function PrivacyPrefsPanel() {
  const { session } = useAuth();
  const { lang } = usePreferences();
  const [me, setMe] = useState<SocialMe | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const t = LABELS[lang];

  useEffect(() => {
    if (!session) {
      setMe(null);
      return;
    }
    void fetchSocialMe()
      .then(setMe)
      .catch(() => setMe(null));
  }, [session]);

  const updatePrivacy = async (patch: Partial<SocialPrefs>) => {
    setSaving(true);
    try {
      const res = await updateSocialPrivacy(patch);
      setMe((prev) => (prev ? { ...prev, prefs: res.prefs } : prev));
      setSavedTick(true);
      window.setTimeout(() => setSavedTick(false), 2200);
    } catch {
      // keep previous state; the row simply stays as it was
    } finally {
      setSaving(false);
    }
  };

  if (!session) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-4 py-3.5">
        <p className="text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3] inline-flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1F7A46] dark:text-[#7FE8B0]" /> {t.signIn}
        </p>
      </div>
    );
  }

  const rows: Array<{ key: keyof SocialPrefs; label: string; icon: React.ReactNode }> = [
    { key: 'leaderboardVisible', label: t.showOnLeaderboard, icon: <Trophy className="w-4 h-4" /> },
    { key: 'showDisplayName', label: t.showDisplayName, icon: <Eye className="w-4 h-4" /> },
    { key: 'showLevel', label: t.showLevel, icon: <BadgeCheck className="w-4 h-4" /> },
    { key: 'showStreak', label: t.showStreak, icon: <Flame className="w-4 h-4" /> },
    { key: 'friendRequestsEnabled', label: t.allowRequests, icon: <UserPlus className="w-4 h-4" /> },
  ];

  return (
    <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-4 py-3.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="w-5 h-5 text-[#1F7A46] dark:text-[#7FE8B0] shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.title}</h3>
          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] mt-0.5 leading-relaxed">{t.desc}</p>
        </div>
      </div>
      <div className="mt-2">
        {rows.map((row) => {
          const checked = me ? Boolean(me.prefs[row.key]) : true;
          return (
            <label
              key={row.key}
              className="flex items-center justify-between gap-3 py-2.5 border-t border-[#0D4A42]/8 dark:border-[#3EF2DF]/12 cursor-pointer"
            >
              <span className="text-[13px] font-semibold text-[#172320] dark:text-[#E8F3F0] inline-flex items-center gap-2">
                <span className="text-[#C8962E] dark:text-[#E8C35A]">{row.icon}</span>
                {row.label}
              </span>
              <span className="flex items-center gap-2">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#52615D]" />}
                {savedTick && <span className="text-[11px] text-[#1F7A46] font-bold">{t.saved}</span>}
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!me || saving}
                  onChange={(e) => void updatePrivacy({ [row.key]: e.target.checked } as Partial<SocialPrefs>)}
                  className="w-5 h-5 accent-[#0D4A42] dark:accent-[#3EF2DF] cursor-pointer"
                />
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-[11px] text-[#52615D]/80 dark:text-[#9EC5BE]/80 mt-2.5 inline-flex items-center gap-1.5">
        <EyeOff className="w-3 h-3" /> {t.footnote}
      </p>
    </div>
  );
}
