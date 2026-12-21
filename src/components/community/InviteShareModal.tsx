import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createRoomInviteLink,
  listRoomInviteLinks,
  revokeRoomInviteLink,
  sendPartnerInvitation,
  type PartnerCandidate,
  type RoomInviteLinkRecord,
} from '../../services/liveCommunityApi';
import { buildRoomInviteUrl } from '../../services/roomInviteHelper';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

interface InviteShareModalProps {
  open: boolean;
  onClose: () => void;
  lang: UILanguage;
  roomId: string;
  roomTitle: string;
  hostName: string;
  scheduledAt?: string | null;
  friends: PartnerCandidate[];
  friendsLoading: boolean;
  canManageLinks: boolean;
  initialTab?: 'link' | 'friends';
}

const T = {
  ar: {
    title: 'دعوة ومشاركة الغرفة',
    tabLink: 'رابط الغرفة',
    tabFriends: 'دعوة الأصدقاء',
    subtitle: 'شارك رابطاً آمناً للانضمام المباشر كزائر أو بحساب DeutschFlow — يظهر في واتساب بصورة الغرفة وتفاصيلها.',
    createLink: 'إنشاء رابط دعوة',
    regenerate: 'توليد رابط جديد',
    expiryLabel: 'مدة الصلاحية',
    exp1h: 'ساعة واحدة',
    exp24h: '24 ساعة',
    exp7d: '7 أيام',
    maxUsesLabel: 'حد الاستخدام',
    unlimited: 'غير محدود',
    uses5: '5 أشخاص',
    uses20: '20 شخصاً',
    copyLink: 'نسخ الرابط',
    copiedLink: 'تم نسخ الرابط ✓',
    copyMsg: 'نسخ رسالة الدعوة',
    copiedMsg: 'تم نسخ رسالة الدعوة ✓',
    whatsappShare: 'مشاركة عبر واتساب',
    nativeShare: 'مشاركة عبر التطبيقات',
    activeLinks: 'الروابط النشطة لهذه الغرفة',
    revoke: 'إلغاء',
    revoked: 'تم الإلغاء',
    usesCount: 'الاستخدامات',
    expiresAt: 'ينتهي في',
    noLinkPermission: 'يمكن للمضيف أو المشرفين فقط إنشاء روابط دعوة لهذه الغرفة.',
    copyFailed: 'تعذر النسخ التلقائي — حدد الرابط وانسخه يدوياً.',
    errCreate: 'تعذر إنشاء رابط الدعوة الآن.',
    inviteBtn: 'دعوة',
    invited: 'أُرسلت الدعوة ✓',
    noFriends: 'لا أصدقاء بعد — أضف أصدقاء من تبويب أصدقائي.',
    joinNote: 'ملاحظة: الغرف العامة تقبل الدخول المباشر بالرابط، والخاصة تحترم صلاحيات المضيف.',
    close: 'إغلاق',
    msgTemplate: (roomTitle: string, hostName: string, url: string, sched?: string | null) =>
      `دعوة للانضمام إلى غرفة DeutschFlow المباشرة:\n📌 ${roomTitle}\n👤 المضيف: ${hostName}${
        sched ? `\n🗓 الموعد: ${new Date(sched).toLocaleString('ar')}` : ''
      }\n\n✨ انضم مباشرة عبر الرابط (لا يلزم تسجيل دخول للغرف العامة):\n${url}`,
  },
  en: {
    title: 'Invite & Share Room',
    tabLink: 'Room Link',
    tabFriends: 'Invite Friends',
    subtitle: 'Share a secure invite URL for instant Zoom-like entry — WhatsApp previews the room title and cover image.',
    createLink: 'Create Invite Link',
    regenerate: 'Regenerate Link',
    expiryLabel: 'Expiration',
    exp1h: '1 hour',
    exp24h: '24 hours',
    exp7d: '7 days',
    maxUsesLabel: 'Max uses',
    unlimited: 'Unlimited',
    uses5: '5 uses',
    uses20: '20 uses',
    copyLink: 'Copy Link',
    copiedLink: 'Link Copied ✓',
    copyMsg: 'Copy Invite Message',
    copiedMsg: 'Message Copied ✓',
    whatsappShare: 'Share on WhatsApp',
    nativeShare: 'Share via Apps',
    activeLinks: 'Active Links',
    revoke: 'Revoke',
    revoked: 'Revoked',
    usesCount: 'Uses',
    expiresAt: 'Expires',
    noLinkPermission: 'Only the host or moderators can generate invite links for this room.',
    copyFailed: 'Clipboard unavailable — please copy the link manually below.',
    errCreate: 'Could not create invite link right now.',
    inviteBtn: 'Invite',
    invited: 'Sent ✓',
    noFriends: 'No friends yet — add friends from the My Friends tab.',
    joinNote: 'Public rooms allow direct link entry; private rooms enforce host permissions.',
    close: 'Close',
    msgTemplate: (roomTitle: string, hostName: string, url: string, sched?: string | null) =>
      `Join my DeutschFlow Live session:\n📌 ${roomTitle}\n👤 Host: ${hostName}${
        sched ? `\n🗓 Scheduled: ${new Date(sched).toLocaleString('en-US')}` : ''
      }\n\n✨ Join directly via this link (no sign-in required for public rooms):\n${url}`,
  },
  de: {
    title: 'Einladen & Raum teilen',
    tabLink: 'Raum-Link',
    tabFriends: 'Freunde einladen',
    subtitle: 'Sicheren Einladungslink für direkten Beitritt teilen — mit Vorschau in WhatsApp.',
    createLink: 'Einladungslink erstellen',
    regenerate: 'Neuen Link erstellen',
    expiryLabel: 'Gültigkeit',
    exp1h: '1 Stunde',
    exp24h: '24 Stunden',
    exp7d: '7 Tage',
    maxUsesLabel: 'Max. Nutzungen',
    unlimited: 'Unbegrenzt',
    uses5: '5 Mal',
    uses20: '20 Mal',
    copyLink: 'Link kopieren',
    copiedLink: 'Link kopiert ✓',
    copyMsg: 'Einladungstext kopieren',
    copiedMsg: 'Text kopiert ✓',
    whatsappShare: 'Per WhatsApp teilen',
    nativeShare: 'Teilen',
    activeLinks: 'Aktive Links',
    revoke: 'Widerrufen',
    revoked: 'Widerrufen',
    usesCount: 'Nutzungen',
    expiresAt: 'Läuft ab',
    noLinkPermission: 'Nur Gastgeber oder Moderatoren können Einladungslinks erstellen.',
    copyFailed: 'Zwischenablage blockiert — bitte Link manuell kopieren.',
    errCreate: 'Link konnte nicht erstellt werden.',
    inviteBtn: 'Einladen',
    invited: 'Gesendet ✓',
    noFriends: 'Noch keine Freunde — füge Freunde über „Meine Freunde“ hinzu.',
    joinNote: 'Öffentliche Räume erlauben direkten Link-Beitritt; private prüfen Berechtigungen.',
    close: 'Schließen',
    msgTemplate: (roomTitle: string, hostName: string, url: string, sched?: string | null) =>
      `Einladung zu meinem DeutschFlow Live-Raum:\n📌 ${roomTitle}\n👤 Gastgeber: ${hostName}${
        sched ? `\n🗓 Termin: ${new Date(sched).toLocaleString('de-DE')}` : ''
      }\n\n✨ Direkt per Link beitreten (ohne Anmeldung für öffentliche Räume):\n${url}`,
  },
} as const;

export const InviteShareModal: React.FC<InviteShareModalProps> = ({
  open,
  onClose,
  lang,
  roomId,
  roomTitle,
  hostName,
  scheduledAt,
  friends,
  friendsLoading,
  canManageLinks,
  initialTab,
}) => {
  const t = T[lang];
  const [tab, setTab] = useState<'link' | 'friends'>(initialTab || (canManageLinks ? 'link' : 'friends'));
  const [expiresHours, setExpiresHours] = useState<number>(24);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string>('');
  const [links, setLinks] = useState<RoomInviteLinkRecord[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [creating, setCreating] = useState(false);
  const [linkError, setLinkError] = useState<string>('');
  const [copyOk, setCopyOk] = useState<'none' | 'link' | 'msg'>('none');
  const [friendInviteStatus, setFriendInviteStatus] = useState<Record<string, 'sent' | 'fail'>>({});

  const nativeShareAvailable =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const loadLinks = useCallback(async () => {
    if (!canManageLinks) return;
    setLoadingLinks(true);
    try {
      const res = await listRoomInviteLinks(roomId);
      setLinks(res.links.filter((l) => !l.revokedAt));
    } catch {
      setLinks([]);
    } finally {
      setLoadingLinks(false);
    }
  }, [canManageLinks, roomId]);

  useEffect(() => {
    if (open) {
      if (initialTab) setTab(initialTab);
      if (canManageLinks) {
        void loadLinks();
      }
    } else {
      setLinkError('');
      setCopyOk('none');
    }
  }, [open, initialTab, canManageLinks, loadLinks]);

  const handleGenerate = async (regenerate = false) => {
    setCreating(true);
    setLinkError('');
    try {
      const res = await createRoomInviteLink(roomId, {
        expiresHours,
        maxUses,
        regenerate,
      });
      setGeneratedUrl(buildRoomInviteUrl(res.token));
      await loadLinks();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : t.errCreate);
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (linkId: number) => {
    try {
      await revokeRoomInviteLink(roomId, linkId);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
      if (generatedUrl) {
        setGeneratedUrl('');
      }
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : t.errCreate);
    }
  };

  const handleCopy = async (kind: 'link' | 'msg') => {
    if (!generatedUrl) return;
    const text =
      kind === 'link'
        ? generatedUrl
        : t.msgTemplate(roomTitle, hostName, generatedUrl, scheduledAt);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        setCopyOk(kind);
        setLinkError('');
        window.setTimeout(() => setCopyOk('none'), 2800);
        return;
      }
      setLinkError(t.copyFailed);
    } catch {
      setLinkError(t.copyFailed);
    }
  };

  const handleNativeShare = async () => {
    if (!generatedUrl || !nativeShareAvailable) return;
    try {
      await navigator.share({
        title: roomTitle,
        text: t.msgTemplate(roomTitle, hostName, generatedUrl, scheduledAt),
        url: generatedUrl,
      });
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setLinkError(t.copyFailed);
      }
    }
  };

  const inviteFriend = async (userId: string) => {
    try {
      await sendPartnerInvitation(userId);
      setFriendInviteStatus((s) => ({ ...s, [userId]: 'sent' }));
    } catch {
      setFriendInviteStatus((s) => ({ ...s, [userId]: 'fail' }));
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[92] flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white border border-[#3EF2DF]/20 p-5 pb-7 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
            <UserPlus className="h-4 w-4 text-[#F3CF68]" />
            <span>{t.title}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="text-white/70 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode switcher inside existing Invite dialog */}
        <div className="flex gap-1.5 rounded-full bg-white/8 p-1 border border-white/10">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-extrabold transition ${
              tab === 'link'
                ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18]'
                : 'text-white/75 hover:text-white'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{t.tabLink}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-extrabold transition ${
              tab === 'friends'
                ? 'bg-[#064E42] text-[#3EF2DF]'
                : 'text-white/75 hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>{t.tabFriends}</span>
          </button>
        </div>

        {tab === 'link' ? (
          canManageLinks ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-white/75">{t.subtitle}</p>

              {/* Expiration + Max uses options */}
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] font-bold text-white/75">
                  {t.expiryLabel}
                  <select
                    value={expiresHours}
                    onChange={(e) => setExpiresHours(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#041B18] px-2.5 py-2 text-xs font-bold text-white"
                  >
                    <option value={1}>{t.exp1h}</option>
                    <option value={24}>{t.exp24h}</option>
                    <option value={168}>{t.exp7d}</option>
                  </select>
                </label>

                <label className="text-[11px] font-bold text-white/75">
                  {t.maxUsesLabel}
                  <select
                    value={maxUses === null ? 'unlimited' : String(maxUses)}
                    onChange={(e) =>
                      setMaxUses(e.target.value === 'unlimited' ? null : Number(e.target.value))
                    }
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#041B18] px-2.5 py-2 text-xs font-bold text-white"
                  >
                    <option value="unlimited">{t.unlimited}</option>
                    <option value="5">{t.uses5}</option>
                    <option value="20">{t.uses20}</option>
                  </select>
                </label>
              </div>

              {!generatedUrl ? (
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleGenerate(false)}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-sm font-extrabold text-[#041B18] shadow disabled:opacity-60"
                >
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                  <span>{t.createLink}</span>
                </button>
              ) : (
                <div className="space-y-2.5 rounded-2xl border border-[#3EF2DF]/30 bg-[#041B18]/85 p-3">
                  <input
                    readOnly
                    value={generatedUrl}
                    dir="ltr"
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 font-mono text-[11px] text-[#3EF2DF] focus:outline-none"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy('link')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#064E42] py-2 text-xs font-extrabold text-[#3EF2DF] hover:bg-[#086253]"
                    >
                      {copyOk === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copyOk === 'link' ? t.copiedLink : t.copyLink}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy('msg')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white/10 py-2 text-xs font-extrabold text-white hover:bg-white/15"
                    >
                      {copyOk === 'msg' ? <Check className="h-3.5 w-3.5 text-[#3EF2DF]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copyOk === 'msg' ? t.copiedMsg : t.copyMsg}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        t.msgTemplate(roomTitle, hostName, generatedUrl, scheduledAt)
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#25D366] py-2 px-3 text-xs font-extrabold text-[#041B18] hover:brightness-95"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>{t.whatsappShare}</span>
                    </a>
                    {nativeShareAvailable ? (
                      <button
                        type="button"
                        onClick={() => void handleNativeShare()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2 px-3 text-xs font-extrabold text-[#041B18]"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>{t.nativeShare}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleGenerate(true)}
                      className="inline-flex items-center justify-center gap-1 rounded-full border border-white/20 px-3 py-2 text-[11px] font-bold text-white/85 hover:bg-white/10"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${creating ? 'animate-spin' : ''}`} />
                      <span>{t.regenerate}</span>
                    </button>
                  </div>
                </div>
              )}

              {linkError ? (
                <p className="rounded-xl border border-amber-400/40 bg-amber-950/60 px-3 py-2 text-xs font-semibold text-amber-200">
                  {linkError}
                </p>
              ) : null}

              {/* Active links management (revoke / inspect uses) */}
              {loadingLinks ? (
                <div className="flex justify-center py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#E5B94F]" />
                </div>
              ) : links.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-extrabold text-white/75">{t.activeLinks}</p>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pe-1">
                    {links.map((lk) => (
                      <div
                        key={lk.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white">
                            {t.usesCount}: {lk.useCount}
                            {lk.maxUses ? ` / ${lk.maxUses}` : ''}
                          </p>
                          <p className="text-[10px] text-white/60">
                            {lk.expiresAt ? (
                              <>
                                {t.expiresAt}:{' '}
                                {new Date(lk.expiresAt).toLocaleString(
                                  lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-US'
                                )}
                              </>
                            ) : null}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevoke(lk.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-600/20 px-2.5 py-1 text-[10px] font-extrabold text-red-300 hover:bg-red-600/35"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{t.revoke}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="flex items-center gap-1.5 text-[10px] text-white/55">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#3EF2DF]" />
                <span>{t.joinNote}</span>
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center text-xs font-semibold text-white/75">
              {t.noLinkPermission}
            </div>
          )
        ) : friendsLoading ? (
          <div className="grid place-items-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-[#E5B94F]" />
          </div>
        ) : friends.length === 0 ? (
          <p className="py-4 text-center text-xs text-white/70">{t.noFriends}</p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto pe-1">
            {friends.map((f) => (
              <div
                key={f.userId}
                className="flex items-center gap-2.5 rounded-2xl bg-white/8 border border-white/10 px-3 py-2"
              >
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#064E42]">
                  <img
                    src={usernameAvatarUrl(f.username, f.avatarV)}
                    alt={f.displayName}
                    className="h-full w-full object-cover"
                  />
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-white">
                  {f.displayName}
                </span>
                {friendInviteStatus[f.userId] === 'sent' ? (
                  <span className="text-xs font-bold text-[#3EF2DF]">{t.invited}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void inviteFriend(f.userId)}
                    className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3.5 py-1.5 text-xs font-extrabold text-[#041B18]"
                  >
                    {t.inviteBtn}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
