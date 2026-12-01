// DeutschFlow — account input validation (Brief §4).
// Username rules, searchable country list, German CEFR levels A0–C2.

export const GERMAN_LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type GermanLevel = (typeof GERMAN_LEVELS)[number];

const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const USERNAME_LEAD_RE = /^[a-z0-9_]/;

export function isValidUsername(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    USERNAME_RE.test(raw) &&
    USERNAME_LEAD_RE.test(raw) &&
    !raw.endsWith('.') &&
    !raw.includes('..')
  );
}

export function isValidGermanLevel(raw: unknown): raw is GermanLevel {
  return typeof raw === 'string' && (GERMAN_LEVELS as readonly string[]).includes(raw);
}

/** Normalise a free-form legacy/user id into the canonical username space.
 *  Returns null when nothing sensible remains. */
export function sanitizeUsername(raw: string): string | null {
  const lowered = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]+/g, '_')
    .replace(/^_+/, '')
    .replace(/_+/g, '_')
    .replace(/\.+/g, '.')
    .replace(/_\.|\._/g, '_')
    .slice(0, 32)
    .replace(/[_.]+$/, '');
  if (!lowered || lowered.length < 3 || !USERNAME_LEAD_RE.test(lowered)) return null;
  return lowered;
}

/** ISO-3166 alpha-2 → Arabic + English names (searchable select on the client). */
export const COUNTRIES: ReadonlyArray<{ code: string; ar: string; en: string }> = [
  { code: 'DE', ar: 'ألمانيا', en: 'Germany' },
  { code: 'SA', ar: 'السعودية', en: 'Saudi Arabia' },
  { code: 'EG', ar: 'مصر', en: 'Egypt' },
  { code: 'AE', ar: 'الإمارات', en: 'United Arab Emirates' },
  { code: 'KW', ar: 'الكويت', en: 'Kuwait' },
  { code: 'QA', ar: 'قطر', en: 'Qatar' },
  { code: 'BH', ar: 'البحرين', en: 'Bahrain' },
  { code: 'OM', ar: 'عُمان', en: 'Oman' },
  { code: 'JO', ar: 'الأردن', en: 'Jordan' },
  { code: 'PS', ar: 'فلسطين', en: 'Palestine' },
  { code: 'LB', ar: 'لبنان', en: 'Lebanon' },
  { code: 'SY', ar: 'سوريا', en: 'Syria' },
  { code: 'IQ', ar: 'العراق', en: 'Iraq' },
  { code: 'YE', ar: 'اليمن', en: 'Yemen' },
  { code: 'SD', ar: 'السودان', en: 'Sudan' },
  { code: 'LY', ar: 'ليبيا', en: 'Libya' },
  { code: 'TN', ar: 'تونس', en: 'Tunisia' },
  { code: 'DZ', ar: 'الجزائر', en: 'Algeria' },
  { code: 'MA', ar: 'المغرب', en: 'Morocco' },
  { code: 'MR', ar: 'موريتانيا', en: 'Mauritania' },
  { code: 'SO', ar: 'الصومال', en: 'Somalia' },
  { code: 'DJ', ar: 'جيبوتي', en: 'Djibouti' },
  { code: 'KM', ar: 'جزر القمر', en: 'Comoros' },
  { code: 'TR', ar: 'تركيا', en: 'Turkey' },
  { code: 'US', ar: 'الولايات المتحدة', en: 'United States' },
  { code: 'GB', ar: 'المملكة المتحدة', en: 'United Kingdom' },
  { code: 'CA', ar: 'كندا', en: 'Canada' },
  { code: 'FR', ar: 'فرنسا', en: 'France' },
  { code: 'IT', ar: 'إيطاليا', en: 'Italy' },
  { code: 'ES', ar: 'إسبانيا', en: 'Spain' },
  { code: 'NL', ar: 'هولندا', en: 'Netherlands' },
  { code: 'BE', ar: 'بلجيكا', en: 'Belgium' },
  { code: 'AT', ar: 'النمسا', en: 'Austria' },
  { code: 'CH', ar: 'سويسرا', en: 'Switzerland' },
  { code: 'SE', ar: 'السويد', en: 'Sweden' },
  { code: 'NO', ar: 'النرويج', en: 'Norway' },
  { code: 'DK', ar: 'الدنمارك', en: 'Denmark' },
  { code: 'FI', ar: 'فنلندا', en: 'Finland' },
  { code: 'PL', ar: 'بولندا', en: 'Poland' },
  { code: 'IE', ar: 'أيرلندا', en: 'Ireland' },
  { code: 'PT', ar: 'البرتغال', en: 'Portugal' },
  { code: 'GR', ar: 'اليونان', en: 'Greece' },
  { code: 'RU', ar: 'روسيا', en: 'Russia' },
  { code: 'UA', ar: 'أوكرانيا', en: 'Ukraine' },
  { code: 'CN', ar: 'الصين', en: 'China' },
  { code: 'JP', ar: 'اليابان', en: 'Japan' },
  { code: 'KR', ar: 'كوريا الجنوبية', en: 'South Korea' },
  { code: 'IN', ar: 'الهند', en: 'India' },
  { code: 'PK', ar: 'باكستان', en: 'Pakistan' },
  { code: 'BD', ar: 'بنغلاديش', en: 'Bangladesh' },
  { code: 'ID', ar: 'إندونيسيا', en: 'Indonesia' },
  { code: 'MY', ar: 'ماليزيا', en: 'Malaysia' },
  { code: 'BR', ar: 'البرازيل', en: 'Brazil' },
  { code: 'MX', ar: 'المكسيك', en: 'Mexico' },
  { code: 'AR', ar: 'الأرجنتين', en: 'Argentina' },
  { code: 'AU', ar: 'أستراليا', en: 'Australia' },
  { code: 'NZ', ar: 'نيوزيلندا', en: 'New Zealand' },
  { code: 'ZA', ar: 'جنوب أفريقيا', en: 'South Africa' },
  { code: 'NG', ar: 'نيجيريا', en: 'Nigeria' },
  { code: 'KE', ar: 'كينيا', en: 'Kenya' },
  { code: 'ET', ar: 'إثيوبيا', en: 'Ethiopia' },
  { code: 'IR', ar: 'إيران', en: 'Iran' },
  { code: 'AF', ar: 'أفغانستان', en: 'Afghanistan' },
  { code: 'UZ', ar: 'أوزبكستان', en: 'Uzbekistan' },
  { code: 'KZ', ar: 'كازاخستان', en: 'Kazakhstan' },
  { code: 'AZ', ar: 'أذربيجان', en: 'Azerbaijan' },
  { code: 'OTHER', ar: 'دولة أخرى', en: 'Other' },
];

export function isValidCountry(raw: unknown): raw is string {
  return typeof raw === 'string' && COUNTRIES.some((c) => c.code === raw);
}

export interface ProfilePatch {
  username?: string;
  display_name?: string;
  country?: string;
  german_level?: GermanLevel;
}

/** Parse + validate a profile patch; returns {ok, patch} or {ok, error}. */
export function validateProfilePatch(
  body: Record<string, unknown>,
  { allowUsername = true }: { allowUsername?: boolean } = {}
): { ok: true; patch: ProfilePatch } | { ok: false; error: string } {
  const patch: ProfilePatch = {};

  if (body.username !== undefined) {
    if (!allowUsername) return { ok: false, error: 'لا يمكن تغيير اسم المستخدم.' };
    const username = String(body.username || '').trim().toLowerCase();
    if (!isValidUsername(username)) {
      return {
        ok: false,
        error: 'اسم المستخدم غير صالح: 3–32 حرفاً إنجليزياً صغيراً أو أرقام أو _ أو . ويبدأ بحرف أو رقم.',
      };
    }
    patch.username = username;
  }

  if (body.display_name !== undefined) {
    const dn = String(body.display_name || '').trim().slice(0, 60);
    if (dn.length < 1) return { ok: false, error: 'اسم العرض لا يمكن أن يكون فارغاً.' };
    patch.display_name = dn;
  }

  if (body.country !== undefined) {
    const country = String(body.country || '').trim().toUpperCase();
    if (!isValidCountry(country)) return { ok: false, error: 'رمز الدولة غير صالح.' };
    patch.country = country;
  }

  if (body.german_level !== undefined) {
    const level = String(body.german_level || '').trim().toUpperCase();
    if (!isValidGermanLevel(level)) return { ok: false, error: 'المستوى يجب أن يكون أحد: A0 حتى C2.' };
    patch.german_level = level;
  }

  if (Object.keys(patch).length === 0) return { ok: false, error: 'لا توجد حقول صالحة للتحديث.' };
  return { ok: true, patch };
}
