// DeutschFlow Virtual Auditorium — Realistic Back-Facing Audience Personas & Picker.
// Visual representation ONLY for the audience seating arena — never replaces
// the user's official account identity, profile photo, or speaker-stage avatar.

import React, { useId } from 'react';
import { Check, Sparkles, UserCheck, X } from 'lucide-react';
import type { UILanguage } from '../../types/media';

export interface AuditoriumPersonaSpec {
  id: string;
  label: { ar: string; en: string; de: string };
  hairType: 'short-dark' | 'hijab-cream' | 'short-brown' | 'long-chestnut' | 'swept-glasses' | 'low-bun' | 'short-shirt' | 'curly-afro' | 'blonde-bob';
  skinTone: string;
  skinShadow: string;
  hairColor: string;
  hairHighlight: string;
  outfitMain: string;
  outfitAccent: string;
  glasses?: boolean;
}

export const AUDITORIUM_PERSONAS: AuditoriumPersonaSpec[] = [
  {
    id: 'ahmed',
    label: { ar: 'أحمد · بدلة داكنة ونظارة', en: 'Ahmed · Navy blazer & glasses', de: 'Ahmed · Dunkles Sakko & Brille' },
    hairType: 'short-dark',
    skinTone: '#D49E7A',
    skinShadow: '#A97150',
    hairColor: '#14171D',
    hairHighlight: '#3B4856',
    outfitMain: '#13273D',
    outfitAccent: '#8DA9C4',
    glasses: true,
  },
  {
    id: 'aisha',
    label: { ar: 'عائشة · حجاب بيج أنيق', en: 'Aisha · Cream hijab & blazer', de: 'Aisha · Cremefarbener Hijab' },
    hairType: 'hijab-cream',
    skinTone: '#D8A37D',
    skinShadow: '#AF7855',
    hairColor: '#DFCBB8',
    hairHighlight: '#F4E8DC',
    outfitMain: '#BDA693',
    outfitAccent: '#E7D8C9',
  },
  {
    id: 'david',
    label: { ar: 'دافيد · سترة رسمية', en: 'David · Classic suit jacket', de: 'David · Klassischer Anzug' },
    hairType: 'short-brown',
    skinTone: '#E0B296',
    skinShadow: '#B88469',
    hairColor: '#2B1F1B',
    hairHighlight: '#5A453B',
    outfitMain: '#152538',
    outfitAccent: '#CBD5E1',
  },
  {
    id: 'maria',
    label: { ar: 'ماريا · شعر كستنائي منسدل', en: 'Maria · Long chestnut hair', de: 'Maria · Langes kastanienbraunes Haar' },
    hairType: 'long-chestnut',
    skinTone: '#DFB095',
    skinShadow: '#B78469',
    hairColor: '#4A2B20',
    hairHighlight: '#7C4B38',
    outfitMain: '#8A7368',
    outfitAccent: '#C5B0A5',
  },
  {
    id: 'ali',
    label: { ar: 'علي · سترة زرقاء ونظارة', en: 'Ali · Slate blazer & glasses', de: 'Ali · Blauer Blazer & Brille' },
    hairType: 'swept-glasses',
    skinTone: '#CFA07E',
    skinShadow: '#A07050',
    hairColor: '#17191E',
    hairHighlight: '#414B59',
    outfitMain: '#2D4872',
    outfitAccent: '#B7CBE6',
    glasses: true,
  },
  {
    id: 'sara',
    label: { ar: 'سارة · كعكة شعر أنيقة', en: 'Sara · Low bun & dark blazer', de: 'Sara · Tiefer Dutt & Blazer' },
    hairType: 'low-bun',
    skinTone: '#E2B49A',
    skinShadow: '#BA886E',
    hairColor: '#1C1616',
    hairHighlight: '#483B3B',
    outfitMain: '#19222C',
    outfitAccent: '#64748B',
  },
  {
    id: 'yusuf',
    label: { ar: 'يوسف · قميص فاتح ونظارة', en: 'Yusuf · Light shirt & glasses', de: 'Yusuf · Helles Hemd & Brille' },
    hairType: 'short-shirt',
    skinTone: '#D49E7A',
    skinShadow: '#A97150',
    hairColor: '#191C22',
    hairHighlight: '#465261',
    outfitMain: '#C7CCD8',
    outfitAccent: '#E2E8F0',
    glasses: true,
  },
  {
    id: 'elena',
    label: { ar: 'إيلينا · شعر أشقر ناعم', en: 'Elena · Blonde waves & teal knit', de: 'Elena · Blondes Haar & Strick' },
    hairType: 'blonde-bob',
    skinTone: '#EAC3AC',
    skinShadow: '#C7997E',
    hairColor: '#B88D48',
    hairHighlight: '#E6C67D',
    outfitMain: '#1B4947',
    outfitAccent: '#3EF2DF',
  },
  {
    id: 'tariq',
    label: { ar: 'طارق · شعر مجعد وسترة دافئة', en: 'Tariq · Textured curls & jacket', de: 'Tariq · Lockiges Haar & Jacke' },
    hairType: 'curly-afro',
    skinTone: '#8C583A',
    skinShadow: '#643A22',
    hairColor: '#141316',
    hairHighlight: '#36343D',
    outfitMain: '#28363D',
    outfitAccent: '#E5B94F',
  },
];

const PERSONA_STORAGE_PREFIX = 'df_auditorium_persona_v1:';

export function getDefaultPersonaForUser(userId: string): string {
  if (!userId) return AUDITORIUM_PERSONAS[0].id;
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return AUDITORIUM_PERSONAS[hash % AUDITORIUM_PERSONAS.length].id;
}

export function loadSavedPersona(userId: string): string | null {
  try {
    if (!userId) return null;
    const raw = window.localStorage.getItem(`${PERSONA_STORAGE_PREFIX}${userId}`);
    if (raw && AUDITORIUM_PERSONAS.some((p) => p.id === raw)) return raw;
  } catch {
    // ignore storage restriction
  }
  return null;
}

export function savePersona(userId: string, personaId: string): void {
  try {
    if (!userId) return;
    window.localStorage.setItem(`${PERSONA_STORAGE_PREFIX}${userId}`, personaId);
  } catch {
    // ignore storage restriction
  }
}

export function resolvePersona(personaId?: string | null, fallbackUserId?: string): AuditoriumPersonaSpec {
  if (personaId) {
    const found = AUDITORIUM_PERSONAS.find((p) => p.id === personaId);
    if (found) return found;
  }
  const fallbackId = getDefaultPersonaForUser(fallbackUserId || '');
  return AUDITORIUM_PERSONAS.find((p) => p.id === fallbackId) || AUDITORIUM_PERSONAS[0];
}

export const AuditoriumPersonaFigure: React.FC<{
  personaId?: string | null;
  fallbackUserId?: string;
  className?: string;
}> = ({ personaId, fallbackUserId, className = 'w-full h-full' }) => {
  const uid = useId().replace(/:/g, '');
  const p = resolvePersona(personaId, fallbackUserId);

  const rimGrad = `rim_${uid}`;
  const hairGrad = `hair_${uid}`;
  const coatGrad = `coat_${uid}`;
  const hijabGrad = `hijab_${uid}`;

  return (
    <svg
      viewBox="0 0 120 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={rimGrad} x1="60" y1="0" x2="60" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6AF6E8" stopOpacity="0.45" />
          <stop offset="45%" stopColor="#F3CF68" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#041918" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={hairGrad} x1="60" y1="8" x2="60" y2="75" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.hairHighlight} />
          <stop offset="45%" stopColor={p.hairColor} />
          <stop offset="100%" stopColor="#0A0E13" />
        </linearGradient>
        <linearGradient id={coatGrad} x1="60" y1="54" x2="60" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.outfitMain} />
          <stop offset="100%" stopColor="#08141A" />
        </linearGradient>
        <linearGradient id={hijabGrad} x1="35" y1="12" x2="85" y2="95" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.hairHighlight} />
          <stop offset="55%" stopColor={p.hairColor} />
          <stop offset="100%" stopColor="#8F7B6A" />
        </linearGradient>
      </defs>

      {/* Subtle stage-screen rim glow behind head & shoulders */}
      <ellipse cx="60" cy="40" rx="34" ry="28" fill={`url(#${rimGrad})`} />

      {/* Torso & shoulders (seen from behind facing the stage) */}
      <path
        d="M12 110 C14 78, 28 62, 46 58 L74 58 C92 62, 106 78, 108 110 Z"
        fill={`url(#${coatGrad})`}
      />
      {/* Shoulder specular stage highlight */}
      <path
        d="M18 90 C24 72, 34 64, 48 60 M102 90 C96 72, 86 64, 72 60"
        stroke="#63F2E2"
        strokeOpacity="0.28"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Collar / seam / jacket contour */}
      <path
        d="M46 58 Q60 66 74 58 L70 67 Q60 72 50 67 Z"
        fill={p.outfitAccent}
        fillOpacity="0.85"
      />
      <path d="M60 68 L60 108" stroke="#000000" strokeOpacity="0.18" strokeWidth="1.2" />

      {/* Neck */}
      {p.hairType !== 'hijab-cream' && p.hairType !== 'long-chestnut' && p.hairType !== 'blonde-bob' && (
        <path d="M51 44 L69 44 L71 61 Q60 66 49 61 Z" fill={p.skinShadow} />
      )}

      {/* Ears (3/4 or rear silhouette) */}
      {p.hairType !== 'hijab-cream' && p.hairType !== 'long-chestnut' && p.hairType !== 'blonde-bob' && (
        <>
          <ellipse cx="42.5" cy="34" rx="3.2" ry="5.5" fill={p.skinTone} />
          <ellipse cx="77.5" cy="34" rx="3.2" ry="5.5" fill={p.skinTone} />
        </>
      )}

      {/* Subtle temple glasses arms */}
      {p.glasses && (
        <>
          <path d="M40 31 L44 33" stroke="#0E1726" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M76 33 L80 31" stroke="#0E1726" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}

      {/* Head & Hair Styles */}
      {p.hairType === 'hijab-cream' ? (
        <>
          {/* Draped hijab head + flowing shoulder shawl */}
          <path
            d="M39 34 C39 17, 48 11, 60 11 C72 11, 81 17, 81 34 C81 48, 86 64, 92 78 C74 88, 46 88, 28 78 C34 64, 39 48, 39 34 Z"
            fill={`url(#${hijabGrad})`}
          />
          {/* Natural fabric folds */}
          <path
            d="M44 46 Q60 55 77 45 M39 62 Q60 73 82 61 M45 76 Q60 82 75 76"
            stroke="#8B7361"
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M44 17 Q60 11 76 17"
            stroke="#FFFDF9"
            strokeOpacity="0.55"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </>
      ) : p.hairType === 'long-chestnut' ? (
        <>
          <path
            d="M36 35 C36 16, 46 10, 60 10 C74 10, 84 16, 84 35 C86 56, 87 74, 83 92 C70 98, 50 98, 37 92 C33 74, 34 56, 36 35 Z"
            fill={`url(#${hairGrad})`}
          />
          {/* Hair wave highlights */}
          <path
            d="M44 26 Q42 54 44 84 M60 20 Q58 52 60 86 M75 26 Q78 54 75 84"
            stroke={p.hairHighlight}
            strokeOpacity="0.48"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      ) : p.hairType === 'blonde-bob' ? (
        <>
          <path
            d="M37 35 C37 16, 46 10, 60 10 C74 10, 83 16, 83 35 C85 50, 83 64, 78 74 C67 78, 53 78, 42 74 C37 64, 35 50, 37 35 Z"
            fill={`url(#${hairGrad})`}
          />
          <path
            d="M46 22 Q45 48 47 68 M60 18 L60 70 M73 22 Q75 48 73 68"
            stroke="#FFF4CC"
            strokeOpacity="0.45"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      ) : p.hairType === 'low-bun' ? (
        <>
          {/* Back of head */}
          <path
            d="M41 34 C41 17, 49 11, 60 11 C71 11, 79 17, 79 34 C79 44, 73 51, 60 51 C47 51, 41 44, 41 34 Z"
            fill={`url(#${hairGrad})`}
          />
          {/* Neat low chignon/bun */}
          <circle cx="60" cy="45" r="10.5" fill={p.hairColor} stroke={p.hairHighlight} strokeWidth="1.2" />
          <path d="M53 43 Q60 39 67 43" stroke={p.hairHighlight} strokeOpacity="0.55" strokeWidth="1.3" />
        </>
      ) : p.hairType === 'curly-afro' ? (
        <>
          <path
            d="M39 34 C37 16, 46 9, 60 9 C74 9, 83 16, 81 34 C81 44, 73 50, 60 50 C47 50, 39 44, 39 34 Z"
            fill={`url(#${hairGrad})`}
          />
          <circle cx="48" cy="18" r="7" fill={p.hairColor} />
          <circle cx="60" cy="14" r="8" fill={p.hairColor} />
          <circle cx="72" cy="18" r="7" fill={p.hairColor} />
          <circle cx="43" cy="27" r="6" fill={p.hairColor} />
          <circle cx="77" cy="27" r="6" fill={p.hairColor} />
          <path d="M47 16 Q60 11 73 16" stroke="#63F2E2" strokeOpacity="0.25" strokeWidth="1.2" />
        </>
      ) : (
        <>
          {/* Tailored short back hairline with natural nape */}
          <path
            d="M42 36 C41 18, 49 11, 60 11 C71 11, 79 18, 78 36 L75 47 C68 50, 52 50, 45 47 Z"
            fill={`url(#${hairGrad})`}
          />
          <path
            d="M48 18 Q60 13 72 18"
            stroke="#63F2E2"
            strokeOpacity="0.32"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
};

const T = {
  ar: {
    title: 'اختر شخصيتك في قاعة الجمهور',
    subtitle: 'تظهر هذه الشخصية فقط في مقاعد المستمعين وأنت تواجه المنصة. صورتك الشخصية الرسمية تبقى محفوظة عند التحدث.',
    previewSeat: 'معاينة مقعدك في القاعة',
    confirm: 'تأكيد المقعد',
    useDefault: 'استخدام الافتراضي',
    close: 'إغلاق',
  },
  en: {
    title: 'Choose Your Auditorium Persona',
    subtitle: 'Displayed only on your audience seat facing the stage. Your official account profile photo remains unchanged on stage.',
    previewSeat: 'Audience seat preview',
    confirm: 'Confirm Seat',
    useDefault: 'Use Default',
    close: 'Close',
  },
  de: {
    title: 'Wähle deine Publikums-Persona',
    subtitle: 'Wird nur auf deinem Sitzplatz im Publikum angezeigt. Dein offizielles Profilbild bleibt auf der Sprecherbühne erhalten.',
    previewSeat: 'Sitzplatz-Vorschau',
    confirm: 'Platz bestätigen',
    useDefault: 'Standard wählen',
    close: 'Schließen',
  },
} as const;

export const AuditoriumPersonaPickerModal: React.FC<{
  open: boolean;
  lang: UILanguage;
  userName: string;
  selectedPersonaId: string;
  onSelect: (personaId: string) => void;
  onClose: () => void;
}> = ({ open, lang, userName, selectedPersonaId, onSelect, onClose }) => {
  const [draft, setDraft] = React.useState(selectedPersonaId);
  React.useEffect(() => {
    if (open) setDraft(selectedPersonaId);
  }, [open, selectedPersonaId]);

  if (!open) return null;
  const t = T[lang];

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
    >
      <div className="relative w-full max-w-xl overflow-hidden rounded-[26px] border border-[#3EF2DF]/30 bg-gradient-to-b from-[#062825] via-[#041C1B] to-[#021213] text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        {/* Top glowing edge */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#3EF2DF]/70 to-transparent" />

        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#F3CF68]">
              <Sparkles className="h-4 w-4 text-[#3EF2DF]" />
              {t.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-white/75">{t.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Chair Preview */}
        <div className="mx-5 mt-4 flex items-center gap-4 rounded-2xl border border-[#3EF2DF]/20 bg-[#031617]/80 px-4 py-3">
          <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-[#3EF2DF]/20 bg-gradient-to-b from-[#072B2E] to-[#031417]">
            <AuditoriumPersonaFigure personaId={draft} className="h-full w-full" />
            <div className="inset-x-1.5 bottom-1 rounded-md border border-[#3EF2DF]/35 bg-[#041E22]/90 px-1.5 py-0.5 text-center text-[10px] font-bold text-white shadow">
              {userName}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#3EF2DF]">{t.previewSeat}</p>
            <p className="mt-0.5 truncate text-sm font-extrabold text-white">
              {AUDITORIUM_PERSONAS.find((p) => p.id === draft)?.label[lang] || userName}
            </p>
          </div>
        </div>

        {/* Grid of Personas */}
        <div className="grid max-h-[44vh] grid-cols-3 gap-2.5 overflow-y-auto p-5">
          {AUDITORIUM_PERSONAS.map((persona) => {
            const active = draft === persona.id;
            return (
              <button
                key={persona.id}
                type="button"
                onClick={() => setDraft(persona.id)}
                className={`group relative flex flex-col items-center rounded-2xl border p-2.5 text-center transition ${
                  active
                    ? 'border-[#3EF2DF] bg-[#0B3C3A]/85 shadow-[0_0_20px_rgba(62,242,223,0.22)]'
                    : 'border-white/10 bg-white/5 hover:border-[#E5B94F]/60 hover:bg-white/10'
                }`}
              >
                {active && (
                  <span className="absolute end-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#3EF2DF] text-[#041B18]">
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
                <div className="h-16 w-20 overflow-hidden rounded-xl bg-gradient-to-b from-[#072729] to-[#041618]">
                  <AuditoriumPersonaFigure personaId={persona.id} className="h-full w-full" />
                </div>
                <span className="mt-1.5 line-clamp-2 text-[10.5px] font-bold leading-snug text-white/90">
                  {persona.label[lang]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onSelect(selectedPersonaId);
              onClose();
            }}
            className="rounded-xl border border-white/20 px-3.5 py-2 text-xs font-bold text-white/85 hover:bg-white/10"
          >
            {t.useDefault}
          </button>
          <button
            type="button"
            onClick={() => {
              onSelect(draft);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F3CF68] via-[#E5B94F] to-[#D4A238] px-5 py-2 text-xs font-extrabold text-[#041B18] shadow-lg transition hover:brightness-105"
          >
            <UserCheck className="h-3.5 w-3.5" />
            {t.confirm}
          </button>
        </div>
      </div>
    </div>
  );
};
