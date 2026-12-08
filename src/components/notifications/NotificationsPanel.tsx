// DeutschFlow Phase 3 — PWA Notifications settings (Brief §7).
// The permission flow always explains the value FIRST, then requests browser
// permission from an explicit user gesture (§7.2: never on page load).
// Supports local scheduled reminders (timezone + study days + quiet hours +
// dedup) and — when the server has VAPID keys — Web Push subscriptions.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MessageSquareQuote,
  BellRing,
  CalendarCheck,
  Check,
  Clock3,
  Loader2,
  Moon,
  ShieldQuestion,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  currentPermission,
  disablePushSubscription,
  enablePushSubscription,
  evaluateReminders,
  loadCachedPrefs,
  notificationsSupported,
  persistPrefs,
  pushLocallyEnabled,
  pushServerEnabled,
  requestPermissionFromUserGesture,
  serviceWorkerAvailable,
} from '../../services/notifications';
import { useUserData } from '../../context/UserDataContext';
import { getBrowserTimezone } from '../../services/api';
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs, type UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'إشعارات التعلم الذكية',
    subtitle: 'تذكيرات مفيدة في وقتك المفضل — بلا إزعاج، وتحكم كامل بين يديك',
    valueTitle: 'لماذا تفعيل الإشعارات؟',
    valuePoints: [
      'تذكير في وقتك المفضل ليومك الألماني',
      'تنبيه عندما تصبح مفرداتك مستحقة للمراجعة (SM-2)',
      'متابعة سلسلتك وأهدافك الأسبوعية',
      'إشعار عند وصول طلب صداقة',
    ],
    enable: 'تفعيل الإشعارات',
    requesting: 'بانتظار إذن المتصفح…',
    granted: 'الإشعارات مفعّلة ✓',
    denied: 'الإذن مرفوض — فعّله من إعدادات المتصفح لهذا الموقع.',
    unsupported: 'متصفحك لا يدعم الإشعارات.',
    categories: 'أنواع الإشعارات',
    catReminders: 'تذكير التعلم اليومي',
    catReviews: 'مراجعات المفردات المستحقة',
    catProgress: 'التقدم والإنجازات',
    catSocial: 'الطلبات الاجتماعية',
    catScenarios: 'متابعة السيناريوهات',
    catDailyPhrase: 'العبارة اليومية في الحياة الألمانية',
    times: 'أوقات التذكير المفضلة',
    addTime: 'إضافة وقت',
    studyDays: 'أيام الدراسة',
    studyDaysNames: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    quietHours: 'ساعات الهدوء',
    quietFrom: 'من',
    quietTo: 'إلى',
    pushSection: 'الإشعارات الفورية من الخادم (Push)',
    pushEnabled: 'الخدمة مفعّلة على الخادم — الاشتراك نشط ✓',
    pushEnable: 'تفعيل Push',
    pushServerOff: 'الخادم لم يُضبط لهذه الخدمة بعد (يتطلب VAPID). التذكيرات المحلية تعمل بشكل كامل.',
    pushEnabling: 'جاري التفعيل…',
    save: 'حفظ التفضيلات',
    saved: 'تم الحفظ ✓',
    disableAll: 'تعطيل كل الإشعارات',
    tz: 'المنطقة الزمنية',
    testNote: 'إشعار تجريبي',
    testSend: 'جرّب إشعاراً الآن',
    previewTitle: 'شكل الإشعار',
  },
  en: {
    title: 'Smart Learning Notifications',
    subtitle: 'Useful reminders at your preferred time — fully user-controlled',
    valueTitle: 'Why enable notifications?',
    valuePoints: [
      'A nudge at your preferred time for your daily German',
      'Alert when vocabulary becomes due for SM-2 review',
      'Keep your streak and weekly goals on track',
      'Know instantly when a friend request arrives',
    ],
    enable: 'Enable notifications',
    requesting: 'Waiting for browser permission…',
    granted: 'Notifications enabled ✓',
    denied: 'Permission denied — enable it for this site in browser settings.',
    unsupported: 'Your browser does not support notifications.',
    categories: 'Notification categories',
    catReminders: 'Daily learning reminder',
    catReviews: 'Due vocabulary reviews',
    catProgress: 'Progress & milestones',
    catSocial: 'Social activity',
    catScenarios: 'Scenario continuations',
    catDailyPhrase: 'Daily German-life phrase',
    times: 'Preferred reminder times',
    addTime: 'Add time',
    studyDays: 'Study days',
    studyDaysNames: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    quietHours: 'Quiet hours',
    quietFrom: 'From',
    quietTo: 'To',
    pushSection: 'Server push notifications',
    pushEnabled: 'Server push enabled — subscription active ✓',
    pushEnable: 'Enable push',
    pushServerOff: 'Server push is not configured yet (requires VAPID keys). Local reminders work fully.',
    pushEnabling: 'Enabling…',
    save: 'Save preferences',
    saved: 'Saved ✓',
    disableAll: 'Disable all notifications',
    tz: 'Timezone',
    testNote: 'Test notification',
    testSend: 'Send a test now',
    previewTitle: 'Preview',
  },
  de: {
    title: 'Smarte Lern-Benachrichtigungen',
    subtitle: 'Nützliche Erinnerungen zur gewünschten Zeit — vollständig steuerbar',
    valueTitle: 'Warum Benachrichtigungen aktivieren?',
    valuePoints: [
      'Erinnerung zur Wunschzeit für dein tägliches Deutsch',
      'Hinweis, wenn Vokabeln zur SM-2-Wiederholung fällig sind',
      'Serie und Wochenziele im Blick behalten',
      'Sofort über Freundschaftsanfragen Bescheid wissen',
    ],
    enable: 'Benachrichtigungen aktivieren',
    requesting: 'Warte auf Browser-Berechtigung…',
    granted: 'Benachrichtigungen aktiv ✓',
    denied: 'Berechtigung abgelehnt — in den Browser-Einstellungen aktivieren.',
    unsupported: 'Dein Browser unterstützt keine Benachrichtigungen.',
    categories: 'Benachrichtigungskategorien',
    catReminders: 'Tägliche Lern-Erinnerung',
    catReviews: 'Fällige Vokabel-Wiederholungen',
    catProgress: 'Fortschritt & Meilensteine',
    catSocial: 'Soziale Aktivität',
    catScenarios: 'Szenario-Fortsetzungen',
    catDailyPhrase: 'Tägliche Alltagsphrase',
    times: 'Bevorzugte Erinnerungszeiten',
    addTime: 'Zeit hinzufügen',
    studyDays: 'Lerntage',
    studyDaysNames: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
    quietHours: 'Ruhezeiten',
    quietFrom: 'Von',
    quietTo: 'Bis',
    pushSection: 'Server-Push-Benachrichtigungen',
    pushEnabled: 'Server-Push aktiv — Abo aktiv ✓',
    pushEnable: 'Push aktivieren',
    pushServerOff: 'Server-Push noch nicht konfiguriert (VAPID nötig). Lokale Erinnerungen funktionieren vollständig.',
    pushEnabling: 'Aktiviere…',
    save: 'Einstellungen speichern',
    saved: 'Gespeichert ✓',
    disableAll: 'Alle Benachrichtigungen deaktivieren',
    tz: 'Zeitzone',
    testNote: 'Testbenachrichtigung',
    testSend: 'Jetzt testen',
    previewTitle: 'Vorschau',
  },
} as const;

const WEEKDAY_INDEX = [1, 2, 3, 4, 5, 6, 0]; // display Mon..Sun order

export const NotificationsPanel: React.FC<{ lang: UILanguage; onClose?: () => void }> = ({ lang, onClose }) => {
  const t = T[lang];
  const { learnerProfile, data, refreshLearnerProfile } = useUserData();
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => learnerProfile?.notificationPrefs || loadCachedPrefs());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => currentPermission());
  const [swOk, setSwOk] = useState<boolean | null>(null);
  const [pushServer, setPushServer] = useState<boolean | null>(null);
  const [pushActive, setPushActive] = useState(pushLocallyEnabled());
  const [pushBusy, setPushBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [showValue, setShowValue] = useState(true);

  useEffect(() => {
    void serviceWorkerAvailable().then(setSwOk);
    void pushServerEnabled().then(setPushServer);
  }, []);

  const dueReviews = useMemo(() => {
    const now = Date.now();
    return (learnerProfile?.vocabulary || data.vocabulary).filter((v) => {
      if (!v.nextReviewAt) return false;
      return new Date(v.nextReviewAt).getTime() <= now;
    }).length;
  }, [learnerProfile, data.vocabulary]);

  const update = useCallback((patch: Partial<NotificationPrefs>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const persisted = await persistPrefs(prefs);
      setPrefs(persisted);
      setSavedTick(true);
      window.setTimeout(() => setSavedTick(false), 2200);
      void refreshLearnerProfile();
    } finally {
      setSaving(false);
    }
  }, [prefs, refreshLearnerProfile]);

  const handleEnable = useCallback(async () => {
    // Value explanation first, then the browser prompt from this gesture.
    setShowValue(false);
    const perm = await requestPermissionFromUserGesture();
    setPermission(perm);
    const next = { ...prefs, enabled: perm === 'granted', permissionState: perm };
    setPrefs(next);
    await persistPrefs(next);
  }, [prefs]);

  const handleTest = useCallback(async () => {
    await evaluateReminders({
      prefs: { ...prefs, enabled: true },
      timezone: getBrowserTimezone(),
      context: {
        dueReviews: dueReviews || 3,
        dailyGoalMinutes: learnerProfile?.dailyGoalMinutes || 15,
        completedMinutesToday: 0,
        goalDone: false,
        activeToday: false,
        streak: learnerProfile?.streak.currentStreak || 0,
        weeklyXp: 0,
      },
    });
  }, [prefs, dueReviews, learnerProfile]);

  const handlePush = useCallback(async () => {
    setPushBusy(true);
    try {
      const res = await enablePushSubscription();
      setPushActive(res.ok);
    } finally {
      setPushBusy(false);
    }
  }, []);

  const handleDisableAll = useCallback(async () => {
    const next: NotificationPrefs = { ...prefs, enabled: false, permissionState: permission === 'unsupported' ? undefined : permission };
    setPrefs(next);
    await persistPrefs(next);
    await disablePushSubscription();
    setPushActive(false);
  }, [prefs, permission]);

  const toggleCategory = (key: keyof NotificationPrefs['categories'], checked: boolean) =>
    update({ categories: { ...prefs.categories, [key]: checked } });

  const timeValid = /^\d{2}:\d{2}$/;

  return (
    <div className="df-card rounded-2xl p-4 sm:p-5 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-3">
        <div className="inline-flex items-center gap-2">
          <span className="w-9 h-9 rounded-xl bg-[#093D38] dark:bg-[#E8C35A]/15 flex items-center justify-center">
            <BellRing className="w-4 h-4 text-[#E8C35A]" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.title}</h3>
            <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">{t.subtitle}</p>
          </div>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="cursor-pointer text-[#52615D]" aria-label="close">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {!notificationsSupported() ? (
        <p className="rounded-xl bg-[#FFF9E8] dark:bg-[#3A2E05]/50 border border-[#C8962E]/35 px-3.5 py-2.5 text-xs text-[#6E4F12] dark:text-[#FBE8A6]">
          {t.unsupported}
        </p>
      ) : (
        <>
          {/* Permission flow: value first (§7.2) */}
          {permission === 'default' && (
            <div className="rounded-2xl border border-[#C8962E]/35 bg-gradient-to-br from-[#FFF9E8] to-[#FFFDF5] dark:from-[#3A2E05]/50 dark:to-[#2A2205]/50 p-4 mb-3">
              {showValue && (
                <>
                  <p className="text-sm font-bold text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-center gap-2 mb-2">
                    <Sparkles className="w-4 h-4" /> {t.valueTitle}
                  </p>
                  <ul className="space-y-1.5 mb-3">
                    {t.valuePoints.map((p) => (
                      <li key={p} className="text-xs text-[#6E4F12]/90 dark:text-[#FBE8A6]/90 flex items-start gap-1.5">
                        <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#C8962E]" /> {p}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleEnable()}
                className="w-full py-2.5 rounded-xl bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] text-sm font-bold cursor-pointer hover:brightness-110"
              >
                {t.enable}
              </button>
            </div>
          )}
          {permission === 'granted' && (
            <p className="rounded-xl bg-[#E9FBF0] dark:bg-[#0F3A28]/60 border border-[#1F7A46]/35 px-3.5 py-2.5 text-xs font-bold text-[#1F7A46] dark:text-[#7FE8B0] mb-3 inline-flex items-center gap-2">
              <Check className="w-3.5 h-3.5" /> {t.granted}
            </p>
          )}
          {permission === 'denied' && (
            <p className="rounded-xl bg-[#FDECEA] dark:bg-[#3A1208]/50 border border-[#B0463C]/35 px-3.5 py-2.5 text-xs text-[#B0463C] dark:text-[#FF957E] mb-3">
              {t.denied}
            </p>
          )}

          {/* Master switch */}
          <label className="flex items-center justify-between py-3 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 cursor-pointer">
            <span className="text-sm font-bold text-[#172320] dark:text-[#E8F3F0] inline-flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#C8962E] dark:text-[#E8C35A]" />
              {lang === 'ar' ? 'الإشعارات مفعّلة' : lang === 'de' ? 'Benachrichtigungen aktiv' : 'Notifications enabled'}
            </span>
            <input
              type="checkbox"
              checked={prefs.enabled}
              disabled={permission !== 'granted'}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="w-5 h-5 accent-[#0D4A42] dark:accent-[#3EF2DF] cursor-pointer"
            />
          </label>

          {/* Categories */}
          <fieldset className="border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-1">
            <legend className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.categories}</legend>
            {(
              [
                { key: 'learningReminders', label: t.catReminders, icon: <BellRing className="w-3.5 h-3.5" /> },
                { key: 'vocabReviews', label: t.catReviews, icon: <CalendarCheck className="w-3.5 h-3.5" /> },
                { key: 'progress', label: t.catProgress, icon: <Sparkles className="w-3.5 h-3.5" /> },
                { key: 'social', label: t.catSocial, icon: <ShieldQuestion className="w-3.5 h-3.5" /> },
                { key: 'scenarios', label: t.catScenarios, icon: <Clock3 className="w-3.5 h-3.5" /> },
                { key: 'dailyPhrase', label: t.catDailyPhrase, icon: <MessageSquareQuote className="w-3.5 h-3.5" /> },
              ] as const
            ).map((c) => (
              <label key={c.key} className="flex items-center justify-between py-2 cursor-pointer">
                <span className="text-xs font-semibold text-[#172320] dark:text-[#E8F3F0] inline-flex items-center gap-2">
                  <span className="text-[#C8962E] dark:text-[#E8C35A]">{c.icon}</span>
                  {c.label}
                </span>
                <input
                  type="checkbox"
                  checked={prefs.categories[c.key]}
                  onChange={(e) => toggleCategory(c.key, e.target.checked)}
                  className="w-4.5 h-4.5 accent-[#0D4A42] dark:accent-[#3EF2DF] cursor-pointer"
                />
              </label>
            ))}
          </fieldset>

          {/* Reminder times */}
          <div className="border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-2">
            <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.times}</p>
            <div className="flex flex-wrap items-center gap-2">
              {prefs.reminderTimes.map((time, i) => (
                <div key={i} className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#062924] px-2.5 py-1.5">
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => {
                      const times = [...prefs.reminderTimes];
                      times[i] = e.target.value;
                      update({ reminderTimes: times });
                    }}
                    className="bg-transparent text-sm font-mono-num focus:outline-none"
                  />
                  {prefs.reminderTimes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => update({ reminderTimes: prefs.reminderTimes.filter((x) => x !== time) })}
                      className="text-[#52615D] cursor-pointer"
                      aria-label="remove"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
              {prefs.reminderTimes.length < 3 && (
                <button
                  type="button"
                  onClick={() => update({ reminderTimes: [...prefs.reminderTimes, '20:00'] })}
                  className="px-2.5 py-1.5 rounded-xl border border-dashed border-[#C8962E]/50 text-xs font-bold text-[#C8962E] dark:text-[#E8C35A] cursor-pointer"
                >
                  + {t.addTime}
                </button>
              )}
            </div>
          </div>

          {/* Study days */}
          <div className="border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-2">
            <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.studyDays}</p>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_INDEX.map((idx) => {
                const on = prefs.studyDays.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      update({
                        studyDays: on ? prefs.studyDays.filter((d) => d !== idx) : [...prefs.studyDays, idx].sort(),
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors ${
                      on
                        ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                        : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                    }`}
                  >
                    {t.studyDaysNames[idx]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quiet hours */}
          <div className="border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-2">
            <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider inline-flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-[#0D4A42] dark:text-[#7FF9EB]" /> {t.quietHours}
            </p>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#52615D]">{t.quietFrom}</span>
              <input
                type="time"
                value={prefs.quietHours?.from || '22:00'}
                onChange={(e) => update({ quietHours: { from: e.target.value, to: prefs.quietHours?.to || '07:00' } })}
                className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#062924] px-2 py-1.5 font-mono-num"
              />
              <span className="text-[#52615D]">{t.quietTo}</span>
              <input
                type="time"
                value={prefs.quietHours?.to || '07:00'}
                onChange={(e) => update({ quietHours: { from: prefs.quietHours?.from || '22:00', to: e.target.value } })}
                className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#062924] px-2 py-1.5 font-mono-num"
              />
            </div>
          </div>

          {/* Push section — honest capability display */}
          <div className="border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-2">
            <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.pushSection}</p>
            {pushServer ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-[#1F7A46] dark:text-[#7FE8B0] font-semibold inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" /> {pushActive ? t.pushEnabled : t.pushServerOff}
                </p>
                {!pushActive && (
                  <button
                    type="button"
                    onClick={() => void handlePush()}
                    disabled={pushBusy || permission !== 'granted'}
                    className="px-3 py-1.5 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {pushBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : t.pushEnable}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">{t.pushServerOff}</p>
            )}
            {swOk === false && (
              <p className="text-[11px] text-[#B0463C] mt-2">
                {lang === 'ar' ? 'Service Worker غير متاح في هذه الجلسة.' : lang === 'de' ? 'Service Worker in dieser Sitzung nicht verfügbar.' : 'Service Worker unavailable in this session.'}
              </p>
            )}
          </div>

          {/* Test + save */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3 mt-2">
            {permission === 'granted' && (
              <button
                type="button"
                onClick={() => void handleTest()}
                className="px-3 py-2 rounded-xl border border-[#3EF2DF]/35 text-xs font-bold text-[#0D4A42] dark:text-[#7FF9EB] cursor-pointer hover:bg-[#3EF2DF]/10"
              >
                {t.testSend}
              </button>
            )}
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {savedTick ? t.saved : t.save}
            </button>
            {prefs.enabled && (
              <button
                type="button"
                onClick={() => void handleDisableAll()}
                className="px-3 py-2 rounded-xl border border-[#B0463C]/40 text-xs font-bold text-[#B0463C] dark:text-[#FF957E] cursor-pointer"
              >
                {t.disableAll}
              </button>
            )}
            <span className="ms-auto text-[10px] text-[#52615D]/70 dark:text-[#9EC5BE]/70 font-mono-num">
              {t.tz}: {getBrowserTimezone()}
            </span>
          </div>
        </>
      )}
    </div>
  );
};

// Re-exported for Settings integration
export { DEFAULT_NOTIFICATION_PREFS };
