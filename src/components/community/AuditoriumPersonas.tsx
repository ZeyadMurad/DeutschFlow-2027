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
  /**
   * Draw the theatre chair (headrest + back panel) behind the person so the figure
   * reads as ONE "person + chair" unit exactly like the reference auditorium.
   * The bottom edge of the artwork is the chair-back top line — the nameplate sits
   * exactly there. Turn OFF only where a separate chair element already continues
   * below (the 2.5D seat cards).
   */
  showChair?: boolean;
}> = ({ personaId, fallbackUserId, className = 'w-full h-full', showChair = true }) => {
  const uid = useId().replace(/:/g, '');
  const p = resolvePersona(personaId, fallbackUserId);

  const rimGrad = `rim_${uid}`;
  const hairGrad = `hair_${uid}`;
  const coatGrad = `coat_${uid}`;
  const hijabGrad = `hijab_${uid}`;
  const chairGrad = `chair_${uid}`;
  const chairHeadGrad = `chairhead_${uid}`;

  const longHair = p.hairType === 'hijab-cream' || p.hairType === 'long-chestnut' || p.hairType === 'blonde-bob';

  const hairArt = () => {
    switch (p.hairType) {
      case 'hijab-cream':
        return (
          <>
            {/* Draped hijab head + flowing shoulder shawl */}
            <path
              d="M77 32 C77 12, 87 5, 100 5 C113 5, 123 12, 123 32 C123 46, 129 62, 137 77 C114 89, 86 89, 63 77 C71 62, 77 46, 77 32 Z"
              fill={`url(#${hijabGrad})`}
            />
            {/* Natural fabric folds */}
            <path
              d="M84 44 Q100 53 116 43 M77 60 Q100 72 123 59 M85 75 Q100 81 116 75"
              stroke="#8B7361"
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M85 14 Q100 8 115 14"
              stroke="#FFFDF9"
              strokeOpacity="0.55"
              strokeWidth="1.6"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'long-chestnut':
        return (
          <>
            <path
              d="M75 33 C75 11, 86 4, 100 4 C114 4, 125 11, 125 33 C127 55, 128 76, 122 94 C107 100, 93 100, 78 94 C72 76, 73 55, 75 33 Z"
              fill={`url(#${hairGrad})`}
            />
            {/* Hair wave highlights */}
            <path
              d="M85 23 Q83 52 85 84 M100 17 Q98 50 100 86 M115 23 Q117 52 115 84"
              stroke={p.hairHighlight}
              strokeOpacity="0.48"
              strokeWidth="2"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'blonde-bob':
        return (
          <>
            <path
              d="M76 33 C76 11, 86 4, 100 4 C114 4, 124 11, 124 33 C126 48, 124 62, 118 73 C107 78, 93 78, 82 73 C76 62, 74 48, 76 33 Z"
              fill={`url(#${hairGrad})`}
            />
            <path
              d="M87 19 Q86 44 88 63 M100 15 L100 68 M113 19 Q114 44 112 63"
              stroke="#FFF4CC"
              strokeOpacity="0.45"
              strokeWidth="1.8"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
      case 'low-bun':
        return (
          <>
            {/* Back of head */}
            <path
              d="M80 32 C80 13, 88 5, 100 5 C112 5, 120 13, 120 32 C120 43, 112 50, 100 50 C88 50, 80 43, 80 32 Z"
              fill={`url(#${hairGrad})`}
            />
            {/* Neat low chignon/bun */}
            <circle cx="100" cy="45" r="11" fill={p.hairColor} stroke={p.hairHighlight} strokeWidth="1.3" />
            <path d="M92 43 Q100 38 108 43" stroke={p.hairHighlight} strokeOpacity="0.55" strokeWidth="1.4" fill="none" />
          </>
        );
      case 'curly-afro':
        return (
          <>
            <path
              d="M78 32 C76 11, 87 3, 100 3 C113 3, 124 11, 122 32 C122 43, 113 49, 100 49 C87 49, 78 43, 78 32 Z"
              fill={`url(#${hairGrad})`}
            />
            <circle cx="86" cy="13" r="8" fill={p.hairColor} />
            <circle cx="100" cy="9" r="9" fill={p.hairColor} />
            <circle cx="114" cy="13" r="8" fill={p.hairColor} />
            <circle cx="80" cy="23" r="7" fill={p.hairColor} />
            <circle cx="120" cy="23" r="7" fill={p.hairColor} />
            <path d="M85 11 Q100 5 115 11" stroke="#63F2E2" strokeOpacity="0.25" strokeWidth="1.3" fill="none" />
          </>
        );
      default:
        /* Tailored short back hairline with natural nape */
        return (
          <>
            <path
              d="M78 34 C77 14, 87 5, 100 5 C113 5, 123 14, 122 34 L119 46 C111 50, 89 50, 81 46 Z"
              fill={`url(#${hairGrad})`}
            />
            <path
              d="M86 13 Q100 7 114 13"
              stroke="#63F2E2"
              strokeOpacity="0.3"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
          </>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 200 100"
      preserveAspectRatio="xMidYMax meet"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={rimGrad} x1="100" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6AF6E8" stopOpacity="0.4" />
          <stop offset="45%" stopColor="#F3CF68" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#041918" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={hairGrad} x1="100" y1="4" x2="100" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.hairHighlight} />
          <stop offset="45%" stopColor={p.hairColor} />
          <stop offset="100%" stopColor="#0A0E13" />
        </linearGradient>
        <linearGradient id={coatGrad} x1="100" y1="50" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.outfitMain} />
          <stop offset="100%" stopColor="#08141A" />
        </linearGradient>
        <linearGradient id={hijabGrad} x1="70" y1="8" x2="130" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.hairHighlight} />
          <stop offset="55%" stopColor={p.hairColor} />
          <stop offset="100%" stopColor="#8F7B6A" />
        </linearGradient>
        {/* Theatre chair — matches the room's dark-teal chairs */}
        <linearGradient id={chairGrad} x1="100" y1="30" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#12494F" />
          <stop offset="45%" stopColor="#083036" />
          <stop offset="100%" stopColor="#021014" />
        </linearGradient>
        <linearGradient id={chairHeadGrad} x1="100" y1="14" x2="100" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#175058" />
          <stop offset="100%" stopColor="#0A343B" />
        </linearGradient>
      </defs>

      {/* Subtle stage-screen rim glow behind head & shoulders */}
      <ellipse cx="100" cy="34" rx="42" ry="30" fill={`url(#${rimGrad})`} />

      {/* Theatre chair behind the person: headrest + high back panel. The bottom edge
          of the artwork IS the chair-back top line, so the room's own chair continues
          seamlessly below it and the live nameplate overlays exactly there. */}
      {showChair ? (
        <>
          <rect x="58" y="14" width="84" height="34" rx="11" fill={`url(#${chairHeadGrad})`} stroke="#3EF2DF" strokeOpacity="0.14" />
          <rect x="22" y="30" width="156" height="70" rx="13" fill={`url(#${chairGrad})`} stroke="#3EF2DF" strokeOpacity="0.2" />
          <path d="M30 32 H170" stroke="#63F2E2" strokeOpacity="0.22" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : null}

      {/* Neck (back silhouette) */}
      {!longHair && <path d="M91 42 L109 42 L112 60 Q100 66 88 60 Z" fill={p.skinShadow} />}

      {/* Ears (3/4 or rear silhouette) */}
      {!longHair && (
        <>
          <ellipse cx="79" cy="29" rx="3.6" ry="6" fill={p.skinTone} />
          <ellipse cx="121" cy="29" rx="3.6" ry="6" fill={p.skinTone} />
        </>
      )}

      {longHair ? (
        <>
          {/* Jacket first: long hair / hijab drapes OVER it, exactly as seen from behind */}
          <path
            d="M36 100 C38 72, 50 56, 68 53 C78 51, 90 50, 100 50 C110 50, 122 51, 132 53 C150 56, 162 72, 164 100 Z"
            fill={`url(#${coatGrad})`}
          />
          {hairArt()}
        </>
      ) : (
        <>
          {hairArt()}
          {/* Torso & shoulders (seen from behind, seated into the chair) */}
          <path
            d="M36 100 C38 72, 50 56, 68 53 C78 51, 90 50, 100 50 C110 50, 122 51, 132 53 C150 56, 162 72, 164 100 Z"
            fill={`url(#${coatGrad})`}
          />
        </>
      )}

      {/* Shoulder specular stage highlight */}
      <path
        d="M48 88 C54 72, 64 62, 78 58 M152 88 C146 72, 136 62, 122 58"
        stroke="#63F2E2"
        strokeOpacity="0.26"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      {/* Collar / seam / jacket contour */}
      {!longHair && (
        <>
          <path d="M86 57 Q100 65 114 57 L110 65 Q100 70 90 65 Z" fill={p.outfitAccent} fillOpacity="0.85" />
          <path d="M100 70 L100 96" stroke="#000000" strokeOpacity="0.16" strokeWidth="1.4" />
        </>
      )}

      {/* Subtle temple glasses arms over the hair */}
      {p.glasses && (
        <>
          <path d="M76 26 L82 30" stroke="#0E1726" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M118 30 L124 26" stroke="#0E1726" strokeWidth="2.4" strokeLinecap="round" />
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
          <div className="relative h-[54px] w-24 shrink-0 overflow-hidden rounded-xl border border-[#3EF2DF]/20 bg-gradient-to-b from-[#072B2E] to-[#031417]">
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
                <div className="h-11 w-20 overflow-hidden rounded-xl bg-gradient-to-b from-[#072729] to-[#041618]">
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
