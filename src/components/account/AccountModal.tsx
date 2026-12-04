import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Flame,
  ImagePlus,
  Link2,
  Loader2,
  LogOut,
  Medal,
  Pencil,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SocialSection } from '../social/SocialSection';
import {
  avatarUrl,
  deleteAccountForever,
  fetchAccountMe,
  type AccountMeResponse,
} from '../../services/accountApi';
import type { CEFRLevel, UILanguage } from '../../types/media';

const TEXT = {
  ar: {
    title: 'ملفي وحسابي',
    subtitle: 'هويتك الموحّدة — بيانات تعلّمك محفوظة على الخادم للأبد',
    memberSince: 'عضو منذ',
    xp: 'نقاط الخبرة',
    streak: 'السلسلة النشطة',
    vocab: 'كلمات',
    achievements: 'إنجازات',
    linked: 'طرق الدخول المرتبطة',
    passkey: 'بصمة الجهاز (Passkey)',
    google: 'حساب Google',
    linkGoogle: 'ربط حساب Google',
    edit: 'تعديل البروفايل',
    save: 'حفظ التعديلات',
    cancel: 'إلغاء',
    saved: 'تم الحفظ ✓',
    displayName: 'الاسم المعروض',
    country: 'الدولة',
    level: 'المستوى',
    avatar: 'تغيير الصورة',
    avatarHint: 'اضغط الصورة لاختيار صورة أيقونة جديدة (JPG / PNG / WEBP — تُصغَّر تلقائياً)',
    logout: 'تسجيل الخروج',
    logoutHint: 'الخروج لا يحذف سجل تعلّمك — يمكنك العودة من أي جهاز.',
    dangerZone: 'منطقة الخطر',
    deleteTitle: 'حذف الحساب نهائياً',
    deleteDesc: 'يحذف ملفك، بيانات تعلّمك، إنجازاتك، مفرداتك وسجلّك بالكامل، ويلغي كل الجلسات النشطة. لا يمكن التراجع.',
    deleteType: 'اكتب DELETE للتأكيد، واسم المستخدم للتحقق النهائي:',
    deleteBtn: 'حذف نهائي',
    deleting: 'جارٍ الحذف…',
    deleted: 'تم حذف الحساب نهائياً.',
    backupNote: 'ملاحظة: تُستبعد النسخ الاحتياطية للخادم وفق سياسة مزود الاستضافة (حتى 30 يوماً).',
    close: 'إغلاق',
    tabAccount: 'ملفي وحسابي',
    tabSocial: 'الترتيب والأصدقاء',
    dbOffline: 'قاعدة البيانات غير مُفعّلة — البيانات محفوظة محلياً على هذا الجهاز فقط.',
  },
  de: {
    title: 'Profil & Konto',
    subtitle: 'Deine einheitliche Identität — Lerndaten dauerhaft gespeichert',
    memberSince: 'Mitglied seit',
    xp: 'XP',
    streak: 'Streak',
    vocab: 'Wörter',
    achievements: 'Erfolge',
    linked: 'Verknüpfte Anmeldungen',
    passkey: 'Geräte-Passkey',
    google: 'Google-Konto',
    linkGoogle: 'Google verknüpfen',
    edit: 'Profil bearbeiten',
    save: 'Änderungen speichern',
    cancel: 'Abbrechen',
    saved: 'Gespeichert ✓',
    displayName: 'Anzeigename',
    country: 'Land',
    level: 'Niveau',
    avatar: 'Bild ändern',
    avatarHint: 'Tippe aufs Bild für ein neues Profilbild (JPG / PNG / WEBP — wird automatisch verkleinert)',
    logout: 'Abmelden',
    logoutHint: 'Abmelden löscht deinen Lernverlauf nicht.',
    dangerZone: 'Gefahrenzone',
    deleteTitle: 'Konto endgültig löschen',
    deleteDesc: 'Löscht Profil, Lernfortschritt, Erfolge, Wortschatz und Verlauf — endgültig.',
    deleteType: 'Tippe DELETE und deinen Benutzernamen zur Bestätigung:',
    deleteBtn: 'Endgültig löschen',
    deleting: 'Löscht…',
    deleted: 'Konto endgültig gelöscht.',
    backupNote: 'Backups entfallen gemäß Aufbewahrungsrichtlinie des Hosters (bis zu 30 Tage).',
    close: 'Schließen',
    tabAccount: 'Profil & Konto',
    tabSocial: 'Rangliste & Freunde',
    dbOffline: 'Datenbank nicht aktiv — Daten nur lokal gespeichert.',
  },
  en: {
    title: 'Profile & account',
    subtitle: 'Your unified identity — learning data stored for good',
    memberSince: 'Member since',
    xp: 'XP',
    streak: 'Streak',
    vocab: 'words',
    achievements: 'achievements',
    linked: 'Linked sign-in methods',
    passkey: 'Device passkey',
    google: 'Google account',
    linkGoogle: 'Link Google account',
    edit: 'Edit profile',
    save: 'Save changes',
    cancel: 'Cancel',
    saved: 'Saved ✓',
    displayName: 'Display name',
    country: 'Country',
    level: 'Level',
    avatar: 'Change picture',
    avatarHint: 'Tap the picture to pick a new icon image (JPG / PNG / WEBP — auto-resized)',
    logout: 'Sign out',
    logoutHint: 'Signing out never deletes your learning history.',
    dangerZone: 'Danger zone',
    deleteTitle: 'Permanently delete account',
    deleteDesc: 'Removes your profile, learning data, achievements, vocabulary and history, and revokes all sessions. Irreversible.',
    deleteType: 'Type DELETE, plus your username to confirm:',
    deleteBtn: 'Delete forever',
    deleting: 'Deleting…',
    deleted: 'Account permanently deleted.',
    backupNote: 'Backups expire per the hosting provider retention policy (up to 30 days).',
    close: 'Close',
    tabAccount: 'Profile & account',
    tabSocial: 'Leaderboard & friends',
    dbOffline: 'Database not enabled — data saved locally on this device only.',
  },
} as const;

export const AccountModal: React.FC<{ open: boolean; lang: UILanguage; onClose: () => void }> = ({ open, lang, onClose }) => {
  const t = TEXT[lang];
  const { session, capabilities, updateProfile, signOut, startGoogleSignIn, refreshSession } = useAuth();
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  // Two tabs inside the avatar modal: the account profile itself and the
  // leaderboard/friends panel (moved off the home grid into here).
  const [view, setView] = useState<'account' | 'social'>('account');

  const [me, setMe] = useState<AccountMeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [country, setCountry] = useState('');
  const [level, setLevel] = useState<CEFRLevel | ''>('');
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarBust, setAvatarBust] = useState(0);
  const [pendingAvatar, setPendingAvatar] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [confirmUsername, setConfirmUsername] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deletedNote, setDeletedNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (!open || !session) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAccountMe();
      setMe(data);
      setDisplayName(data.profile.display_name || '');
      setCountry(data.profile.country || '');
      setLevel((data.profile.german_level as CEFRLevel) || '');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر التحميل.');
    } finally {
      setLoading(false);
    }
  }, [open, session]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) {
      setConfirmText('');
      setConfirmUsername('');
      setEditing(false);
      setPendingAvatar(null);
      setError(null);
      setDeletedNote(null);
    }
  }, [open]);

  if (!open || !session) return null;

  const resizeToDataUrl = async (file: File): Promise<string> => {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.82);
  };

  // Quick change from view mode: saves immediately. Avatar-only — with the
  // AuthContext guard this never hits PATCH /profile, so no "no valid fields".
  const handleAvatar = async (file: File | undefined) => {
    if (!file) return;
    setAvatarBusy(true);
    setError(null);
    try {
      const dataUrl = await resizeToDataUrl(file);
      await updateProfile({ avatarDataUrl: dataUrl });
      setAvatarBust(Date.now());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الصورة.');
    } finally {
      setAvatarBusy(false);
    }
  };

  // Edit mode: pick only — kept as a live preview, uploaded on save.
  const handlePickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setPendingAvatar(await resizeToDataUrl(file));
    } catch {
      setError('تعذر قراءة الصورة. جرّب صيغة JPG أو PNG.');
    }
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    setError(null);
    try {
      const prev = me?.profile;
      const patch: { display_name?: string; country?: string; german_level?: string; avatarDataUrl?: string } = {};
      if (displayName.trim() && displayName.trim() !== (prev?.display_name || '')) patch.display_name = displayName.trim();
      if (country && country !== (prev?.country || '')) patch.country = country;
      if (level && level !== (prev?.german_level || '')) patch.german_level = level;
      if (pendingAvatar) patch.avatarDataUrl = pendingAvatar;
      if (Object.keys(patch).length === 0) {
        // Nothing changed — close quietly instead of a confusing error.
        setEditing(false);
        return;
      }
      await updateProfile(patch);
      if (patch.avatarDataUrl) setAvatarBust(Date.now());
      setPendingAvatar(null);
      setSavedFlag(true);
      setEditing(false);
      setTimeout(() => setSavedFlag(false), 2500);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الحفظ.');
    } finally {
      setSaving(false);
    }
  };

  const cancelEdit = () => {
    setEditing(false);
    setPendingAvatar(null);
    setError(null);
    setDisplayName(me?.profile.display_name || '');
    setCountry(me?.profile.country || '');
    setLevel((me?.profile.german_level as CEFRLevel) || '');
  };

  const handleDelete = async () => {
    if (!me) return;
    setDeleting(true);
    setError(null);
    try {
      const note = await deleteAccountForever(confirmUsername.trim() || me.profile.username);
      setDeletedNote(note);
      // Signal the landing auth panel to show the green "permanently deleted"
      // confirmation once the gate re-locks (AuthPanel consumes + clears it).
      try {
        sessionStorage.setItem('df_account_deleted_v1', '1');
      } catch {
        // Ignore
      }
      await refreshSession().catch(() => {});
      signOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الحساب.');
    } finally {
      setDeleting(false);
    }
  };

  const hasGoogle = Boolean(me?.identities.some((i) => i.identity_type === 'google'));
  const dbReady = capabilities?.database.configured === true;
  const profile = me?.profile;

  return (
    <div className="fixed inset-0 z-[94] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-6" dir={dir}>
      <div className="df-card w-full max-w-lg rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#05201D] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#0D4A42]/10 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#093D38] dark:text-white">{t.title}</h2>
            <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] truncate">{t.subtitle}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-[#0E4F47]/10 dark:hover:bg-white/10" aria-label={t.close}>
            <X className="w-5 h-5 text-[#52615D] dark:text-[#A4C8C1]" />
          </button>
        </div>

        {/* Tab switcher: account profile / leaderboard & friends */}
        <div className="flex gap-1.5 px-5 pt-3" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'account'}
            onClick={() => setView('account')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              view === 'account'
                ? 'bg-[#E8C35A] text-[#3A2E05]'
                : 'bg-[#0E4F47]/8 dark:bg-white/8 text-[#52615D] dark:text-[#A4C8C1] hover:bg-[#0E4F47]/15 dark:hover:bg-white/15'
            }`}
          >
            <UserRound className="w-3.5 h-3.5" /> {t.tabAccount}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'social'}
            onClick={() => setView('social')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              view === 'social'
                ? 'bg-[#E8C35A] text-[#3A2E05]'
                : 'bg-[#0E4F47]/8 dark:bg-white/8 text-[#52615D] dark:text-[#A4C8C1] hover:bg-[#0E4F47]/15 dark:hover:bg-white/15'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> {t.tabSocial}
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          {view === 'social' ? (
            <SocialSection lang={lang} onBack={() => setView('account')} embedded />
          ) : (
          <>
          {loading && (
            <div className="flex items-center justify-center py-8 text-[#52615D] dark:text-[#A4C8C1]">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          )}
          {loadError && <div className="text-xs text-[#B3261E] bg-[#B3261E]/8 rounded-lg px-3 py-2">{loadError}</div>}
          {!dbReady && (
            <div className="text-[11px] rounded-xl bg-[#FFF9E8] dark:bg-[#3A2E05]/60 border border-[#C8962E]/30 text-[#6E4F12] dark:text-[#FBE8A6] px-3 py-2">
              {t.dbOffline}
            </div>
          )}

          {profile && (
            <>
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  {pendingAvatar || profile.has_avatar ? (
                    <img
                      src={pendingAvatar || avatarUrl(profile.user_id, avatarBust)}
                      alt=""
                      className={`w-16 h-16 rounded-2xl object-cover border-2 ${pendingAvatar ? 'border-[#3EF2DF] ring-2 ring-[#3EF2DF]/40' : 'border-[#E8C35A]'}`}
                    />
                  ) : (
                    <span className="w-16 h-16 rounded-2xl bg-[#0E4F47]/10 dark:bg-white/10 flex items-center justify-center text-xl font-extrabold text-[#0E4F47] dark:text-[#3EF2DF]">
                      {(profile.display_name || profile.username).slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title={t.avatar}
                    aria-label={t.avatar}
                    className="absolute -bottom-1.5 -end-1.5 w-7 h-7 rounded-full bg-[#E8C35A] border-2 border-white dark:border-[#05201D] flex items-center justify-center shadow-md hover:scale-110 transition-transform cursor-pointer"
                  >
                    {avatarBusy ? (
                      <Loader2 className="w-3.5 h-3.5 text-[#3A2E05] animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-[#3A2E05]" />
                    )}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (editing) void handlePickAvatar(f);
                      else void handleAvatar(f);
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-[#093D38] dark:text-white truncate flex items-center gap-1.5">
                    {profile.display_name}
                    {profile.profile_complete && <BadgeCheck className="w-4 h-4 text-[#E8C35A]" />}
                  </p>
                  <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] truncate" dir="ltr">@{profile.username}</p>
                  {editing && pendingAvatar && (
                    <p className="mt-1 text-[10px] font-bold text-[#0E4F47] dark:text-[#3EF2DF]">{t.avatar} ✓</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[
                  { icon: Sparkles, value: profile.total_xp, label: t.xp },
                  { icon: Flame, value: profile.streak_current, label: t.streak },
                  { icon: Medal, value: me?.counts.vocabulary ?? 0, label: t.vocab },
                  { icon: BadgeCheck, value: me?.counts.achievements ?? 0, label: t.achievements },
                ].map(({ icon: Icon, value, label }) => (
                  <div key={label} className="rounded-xl bg-[#0E4F47]/6 dark:bg-white/6 border border-[#0D4A42]/10 dark:border-white/10 px-2 py-2.5 text-center">
                    <Icon className="w-4 h-4 mx-auto text-[#E8C35A]" />
                    <p className="text-sm font-extrabold text-[#093D38] dark:text-white mt-0.5">{value}</p>
                    <p className="text-[9px] text-[#52615D] dark:text-[#A4C8C1]">{label}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#0D4A42]/12 dark:border-white/12 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#093D38] dark:text-white">
                    {t.memberSince} {new Date(profile.created_at).toLocaleDateString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB')}
                  </p>
                  {savedFlag && <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">{t.saved}</span>}
                  {!editing && (
                    <button
                      type="button"
                      onClick={() => {
                        setDisplayName(profile.display_name || '');
                        setCountry(profile.country || '');
                        setLevel((profile.german_level as CEFRLevel) || '');
                        setEditing(true);
                        setError(null);
                      }}
                      className="text-[11px] font-extrabold rounded-lg border-2 border-[#E8C35A]/60 bg-[#FFF9E8]/70 dark:bg-[#3A2E05]/40 px-2.5 py-1.5 text-[#6E4F12] dark:text-[#FBE8A6] hover:border-[#C8962E] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" /> {t.edit}
                    </button>
                  )}
                </div>
                {editing ? (
                  <div className="space-y-2">
                    <p className="text-[10px] leading-relaxed text-[#52615D] dark:text-[#A4C8C1]">
                      {t.avatarHint}
                    </p>
                    <input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={t.displayName}
                      className="w-full rounded-lg border border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3 py-2 text-xs text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <select
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="flex-1 rounded-lg border border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-2 py-2 text-xs text-[#093D38] dark:text-white"
                      >
                        <option value="">{t.country}</option>
                        {(capabilities?.countries || []).map((c) => (
                          <option key={c.code} value={c.code}>{lang === 'en' ? c.en : c.ar}</option>
                        ))}
                      </select>
                      <select
                        value={level}
                        onChange={(e) => setLevel(e.target.value as CEFRLevel)}
                        className="w-24 rounded-lg border border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-2 py-2 text-xs font-bold text-[#093D38] dark:text-white"
                      >
                        {(['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[]).map((lv) => (
                          <option key={lv} value={lv}>{lv}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveProfile()}
                        disabled={saving}
                        className="flex-1 rounded-lg bg-[#0E4F47] text-white py-2 text-xs font-extrabold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {t.save}
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="rounded-lg border border-[#0D4A42]/15 dark:border-white/15 px-3 py-2 text-xs font-bold text-[#52615D] dark:text-[#A4C8C1] hover:bg-[#0E4F47]/8 dark:hover:bg-white/8 cursor-pointer"
                      >
                        {t.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {profile.country && (
                      <span className="text-[10px] font-bold rounded-full bg-[#0E4F47]/10 dark:bg-white/10 px-2.5 py-1 text-[#093D38] dark:text-[#A4C8C1]">
                        {profile.country}
                      </span>
                    )}
                    {profile.german_level && (
                      <span className="text-[10px] font-bold rounded-full bg-[#E8C35A]/20 px-2.5 py-1 text-[#6E4F12] dark:text-[#FBE8A6]">
                        {t.level}: {profile.german_level}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#0D4A42]/12 dark:border-white/12 p-3.5">
                <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2">{t.linked}</p>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[11px] text-[#52615D] dark:text-[#A4C8C1]">
                    <BadgeCheck className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.passkey} · {me?.counts.credentials ?? 0}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] text-[#52615D] dark:text-[#A4C8C1]">
                      <Link2 className={`w-3.5 h-3.5 ${hasGoogle ? 'text-emerald-600 dark:text-emerald-300' : 'text-[#52615D]/50'}`} />
                      {t.google} {hasGoogle ? '✓' : ''}
                    </div>
                    {!hasGoogle && capabilities?.google.enabled && (
                      <button
                        type="button"
                        onClick={() => startGoogleSignIn('link')}
                        className="text-[10px] font-bold text-[#0E4F47] dark:text-[#3EF2DF] underline underline-offset-2"
                      >
                        {t.linkGoogle}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {error && <div className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2">{error}</div>}
          {deletedNote && <div className="text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-500/10 rounded-lg px-3 py-2">{deletedNote}</div>}

          {!deletedNote && (
            <button
              type="button"
              onClick={() => {
                signOut();
                onClose();
              }}
              className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-white/15 px-4 py-2.5 text-xs font-extrabold text-[#093D38] dark:text-white hover:bg-[#0E4F47]/8 dark:hover:bg-white/8 inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" /> {t.logout}
            </button>
          )}
          <p className="text-[10px] text-[#52615D]/75 dark:text-[#A4C8C1]/70 text-center">{t.logoutHint}</p>

          {!deletedNote && dbReady && profile && (
            <div className="rounded-xl border border-[#B3261E]/30 bg-[#B3261E]/5 p-3.5 space-y-2">
              <p className="text-xs font-extrabold text-[#B3261E] dark:text-[#FFB4AB] flex items-center gap-1.5">
                <Trash2 className="w-4 h-4" /> {t.deleteTitle}
              </p>
              <p className="text-[10px] leading-relaxed text-[#52615D] dark:text-[#A4C8C1]">{t.deleteDesc}</p>
              <p className="text-[10px] font-bold text-[#52615D] dark:text-[#A4C8C1]">{t.deleteType}</p>
              <div className="flex gap-2">
                <input
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  dir="ltr"
                  className="w-28 rounded-lg border border-[#B3261E]/40 bg-white dark:bg-[#03201D] px-2.5 py-1.5 text-xs font-mono text-[#B3261E] dark:text-[#FFB4AB] focus:outline-none"
                />
                <input
                  value={confirmUsername}
                  onChange={(e) => setConfirmUsername(e.target.value)}
                  placeholder={`@${profile.username}`}
                  dir="ltr"
                  className="flex-1 rounded-lg border border-[#B3261E]/40 bg-white dark:bg-[#03201D] px-2.5 py-1.5 text-xs text-[#093D38] dark:text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={confirmText !== 'DELETE' || !confirmUsername.trim() || deleting}
                className="w-full rounded-lg bg-[#B3261E] text-white py-2 text-xs font-extrabold disabled:opacity-40 inline-flex items-center justify-center gap-1.5"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {deleting ? t.deleting : t.deleteBtn}
              </button>
              <p className="text-[9px] text-[#52615D]/75 dark:text-[#A4C8C1]/70">{t.backupNote}</p>
            </div>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
};
