// ---------------------------------------------------------------------------
// Deterministic Offline Linguistic Engine (Honest Non-AI Fallback)
// ---------------------------------------------------------------------------
// Runs ONLY when Gemini is unconfigured or unavailable/quota-limited.
// Always labeled honestly as offline_fallback / structured_fallback — NEVER
// disguised as Gemini AI. Built strictly from the actual source text with
// proper German noun casing, English-noise filtering, expanded grammar
// detection, provenance refs, and multi-format assessment generation.
import { lookupGermanDictionary } from './dictionary.js';
import type {
  CEFRLevel,
  LearningContentInput,
  LearningLesson,
  LessonExpressionItem,
  LessonGrammarPoint,
  LessonQuizQuestion,
  LessonSentenceItem,
  LessonVocabularyItem,
  TranscriptSegment,
  WritingEvaluationResult,
} from '../src/types/media.js';

const FUNCTION_WORDS: Record<string, { role: string; ar: string }> = {
  der: { role: 'أداة تعريف', ar: 'الـ (مذكر/مفرد)' },
  die: { role: 'أداة تعريف', ar: 'الـ (مؤنث/جمع)' },
  das: { role: 'أداة تعريف', ar: 'الـ (محايد)' },
  den: { role: 'أداة تعريف', ar: 'الـ (نصب مذكر / جر جمع)' },
  dem: { role: 'أداة تعريف', ar: 'الـ (جر)' },
  des: { role: 'أداة تعريف', ar: 'الـ (إضافة)' },
  ein: { role: 'أداة تنكير', ar: 'أداة تنكير' },
  eine: { role: 'أداة تنكير', ar: 'أداة تنكير (مؤنث)' },
  einen: { role: 'أداة تنكير', ar: 'أداة تنكير (نصب)' },
  einem: { role: 'أداة تنكير', ar: 'أداة تنكير (جر)' },
  einer: { role: 'أداة تنكير', ar: 'أداة تنكير (جر مؤنث)' },
  eines: { role: 'أداة تنكير', ar: 'أداة تنكير (إضافة)' },
  und: { role: 'أداة ربط', ar: 'و' },
  oder: { role: 'أداة ربط', ar: 'أو' },
  aber: { role: 'أداة ربط', ar: 'لكن' },
  denn: { role: 'أداة ربط', ar: 'لأنّ' },
  sondern: { role: 'أداة ربط', ar: 'بل' },
  sowie: { role: 'أداة ربط', ar: 'وكذلك' },
  weil: { role: 'رابط سببي', ar: 'لأنّ' },
  dass: { role: 'رابط تكميلي', ar: 'أنّ' },
  obwohl: { role: 'رابط تنازي', ar: 'رغم أنّ' },
  damit: { role: 'رابط غائي', ar: 'لكي' },
  während: { role: 'رابط زمني', ar: 'بينما/أثناء' },
  nachdem: { role: 'رابط زمني', ar: 'بعد أن' },
  bevor: { role: 'رابط زمني', ar: 'قبل أن' },
  seitdem: { role: 'رابط زمني', ar: 'منذ أن' },
  falls: { role: 'رابط شرطي', ar: 'في حال' },
  wenn: { role: 'رابط شرطي/زمني', ar: 'إذا/عندما' },
  ob: { role: 'رابط استفهامي', ar: 'ما إذا' },
  in: { role: 'حرف جر', ar: 'في' },
  im: { role: 'حرف جر', ar: 'في الـ' },
  am: { role: 'حرف جر', ar: 'في/عند' },
  auf: { role: 'حرف جر', ar: 'على' },
  mit: { role: 'حرف جر', ar: 'مع' },
  von: { role: 'حرف جر', ar: 'من/عن' },
  vom: { role: 'حرف جر', ar: 'من الـ' },
  zu: { role: 'حرف جر', ar: 'إلى' },
  zum: { role: 'حرف جر', ar: 'إلى الـ' },
  zur: { role: 'حرف جر', ar: 'إلى الـ (مؤنث)' },
  bei: { role: 'حرف جر', ar: 'عند/لدى' },
  beim: { role: 'حرف جر', ar: 'عند الـ' },
  nach: { role: 'حرف جر', ar: 'بعد/وفقاً لـ' },
  aus: { role: 'حرف جر', ar: 'من' },
  für: { role: 'حرف جر', ar: 'من أجل' },
  um: { role: 'حرف جر', ar: 'حول/لأجل' },
  über: { role: 'حرف جر', ar: 'حول/فوق' },
  unter: { role: 'حرف جر', ar: 'تحت/بين' },
  zwischen: { role: 'حرف جر', ar: 'بين' },
  seit: { role: 'حرف جر', ar: 'منذ' },
  trotz: { role: 'حرف جر', ar: 'رغم' },
  gegen: { role: 'حرف جر', ar: 'ضد' },
  ohne: { role: 'حرف جر', ar: 'بدون' },
  aufgrund: { role: 'حرف جر', ar: 'بسبب/بناءً على' },
  wegen: { role: 'حرف جر', ar: 'بسبب' },
  laut: { role: 'حرف جر', ar: 'وفقاً لـ' },
  als: { role: 'أداة مقارنة', ar: 'كـ/عندما' },
  wie: { role: 'أداة مقارنة', ar: 'مثل/كيف' },
  ich: { role: 'ضمير', ar: 'أنا' },
  du: { role: 'ضمير', ar: 'أنت' },
  er: { role: 'ضمير', ar: 'هو' },
  sie: { role: 'ضمير', ar: 'هي/هم' },
  es: { role: 'ضمير', ar: 'هو (محايد)' },
  wir: { role: 'ضمير', ar: 'نحن' },
  ihr: { role: 'ضمير', ar: 'أنتم' },
  man: { role: 'ضمير', ar: 'المرء' },
  sich: { role: 'ضمير انعكاسي', ar: 'نفسه/نفسها' },
  nicht: { role: 'أداة نفي', ar: 'لا/ليس' },
  auch: { role: 'ظرف', ar: 'أيضاً' },
  noch: { role: 'ظرف', ar: 'ما زال' },
  nur: { role: 'ظرف', ar: 'فقط' },
  schon: { role: 'ظرف', ar: 'بالفعل' },
  mehr: { role: 'ظرف', ar: 'أكثر' },
  sehr: { role: 'ظرف', ar: 'جداً' },
  heute: { role: 'ظرف زمان', ar: 'اليوم' },
  jetzt: { role: 'ظرف زمان', ar: 'الآن' },
  hier: { role: 'ظرف مكان', ar: 'هنا' },
  ist: { role: 'فعل مساعد', ar: 'يكون' },
  sind: { role: 'فعل مساعد', ar: 'يكونون' },
  war: { role: 'فعل مساعد', ar: 'كان' },
  waren: { role: 'فعل مساعد', ar: 'كانوا' },
  sei: { role: 'فعل (Konjunktiv I)', ar: 'يُقال إنه/يكون' },
  seien: { role: 'فعل (Konjunktiv I)', ar: 'يُقال إنهم' },
  habe: { role: 'فعل (Konjunktiv I)', ar: 'يُقال إنه يملك' },
  hat: { role: 'فعل مساعد', ar: 'يملك/قد' },
  haben: { role: 'فعل مساعد', ar: 'يملكون/لديهم' },
  hatte: { role: 'فعل مساعد', ar: 'كان يملك' },
  hatten: { role: 'فعل مساعد', ar: 'كانوا يملكون' },
  wird: { role: 'فعل مساعد', ar: 'يصبح/سـ' },
  werden: { role: 'فعل مساعد', ar: 'يصبحون/سـ' },
  wurde: { role: 'فعل مساعد', ar: 'أصبح/تمّ' },
  wurden: { role: 'فعل مساعد', ar: 'أصبحوا/تمّ' },
  werde: { role: 'فعل (Konjunktiv I)', ar: 'يُقال إنه سيـ' },
  kann: { role: 'فعل ناقص', ar: 'يستطيع' },
  können: { role: 'فعل ناقص', ar: 'يستطيعون' },
  konnte: { role: 'فعل ناقص', ar: 'استطاع' },
  muss: { role: 'فعل ناقص', ar: 'يجب أن' },
  müssen: { role: 'فعل ناقص', ar: 'يجب عليهم' },
  musste: { role: 'فعل ناقص', ar: 'اضطرّ' },
  soll: { role: 'فعل ناقص', ar: 'ينبغي/يُفترض' },
  sollen: { role: 'فعل ناقص', ar: 'ينبغي عليهم' },
  sollte: { role: 'فعل ناقص', ar: 'ينبغي' },
  will: { role: 'فعل ناقص', ar: 'يريد' },
  wollen: { role: 'فعل ناقص', ar: 'يريدون' },
  wollte: { role: 'فعل ناقص', ar: 'أراد' },
  darf: { role: 'فعل ناقص', ar: 'يُسمح له' },
  dürfen: { role: 'فعل ناقص', ar: 'يُسمح لهم' },
  möchte: { role: 'فعل ناقص', ar: 'يرغب' },
  wäre: { role: 'فعل (Konjunktiv II)', ar: 'لو كان' },
  hätte: { role: 'فعل (Konjunktiv II)', ar: 'لو ملك' },
  hätten: { role: 'فعل (Konjunktiv II)', ar: 'لو ملكوا' },
  könnte: { role: 'فعل (Konjunktiv II)', ar: 'قد يستطيع' },
  würde: { role: 'فعل (Konjunktiv II)', ar: 'قد/سيـ' },
  würden: { role: 'فعل (Konjunktiv II)', ar: 'قد' },
  müsste: { role: 'فعل (Konjunktiv II)', ar: 'كان يجب' },
};

const KNOWN_VERBS: Record<string, { inf: string; third: string; past: string; perf: string }> = {
  sagt: { inf: 'sagen', third: 'sagt', past: 'sagte', perf: 'hat gesagt' },
  sagte: { inf: 'sagen', third: 'sagt', past: 'sagte', perf: 'hat gesagt' },
  sagen: { inf: 'sagen', third: 'sagt', past: 'sagte', perf: 'hat gesagt' },
  erklärt: { inf: 'erklären', third: 'erklärt', past: 'erklärte', perf: 'hat erklärt' },
  erklärte: { inf: 'erklären', third: 'erklärt', past: 'erklärte', perf: 'hat erklärt' },
  fordert: { inf: 'fordern', third: 'fordert', past: 'forderte', perf: 'hat gefordert' },
  fordern: { inf: 'fordern', third: 'fordert', past: 'forderte', perf: 'hat gefordert' },
  warnt: { inf: 'warnen', third: 'warnt', past: 'warnte', perf: 'hat gewarnt' },
  zeigt: { inf: 'zeigen', third: 'zeigt', past: 'zeigte', perf: 'hat gezeigt' },
  gibt: { inf: 'geben', third: 'gibt', past: 'gab', perf: 'hat gegeben' },
  geht: { inf: 'gehen', third: 'geht', past: 'ging', perf: 'ist gegangen' },
  kommt: { inf: 'kommen', third: 'kommt', past: 'kam', perf: 'ist gekommen' },
  bleibt: { inf: 'bleiben', third: 'bleibt', past: 'blieb', perf: 'ist geblieben' },
  macht: { inf: 'machen', third: 'macht', past: 'machte', perf: 'hat gemacht' },
  nimmt: { inf: 'nehmen', third: 'nimmt', past: 'nahm', perf: 'hat genommen' },
  findet: { inf: 'finden', third: 'findet', past: 'fand', perf: 'hat gefunden' },
  steigt: { inf: 'steigen', third: 'steigt', past: 'stieg', perf: 'ist gestiegen' },
  sinkt: { inf: 'sinken', third: 'sinkt', past: 'sank', perf: 'ist gesunken' },
  führt: { inf: 'führen', third: 'führt', past: 'führte', perf: 'hat geführt' },
  plant: { inf: 'planen', third: 'plant', past: 'plante', perf: 'hat geplant' },
  diskutiert: { inf: 'diskutieren', third: 'diskutiert', past: 'diskutierte', perf: 'hat diskutiert' },
  beschließt: { inf: 'beschließen', third: 'beschließt', past: 'beschloss', perf: 'hat beschlossen' },
  entscheidet: { inf: 'entscheiden', third: 'entscheidet', past: 'entschied', perf: 'hat entschieden' },
  beginnt: { inf: 'beginnen', third: 'beginnt', past: 'begann', perf: 'hat begonnen' },
  erwartet: { inf: 'erwarten', third: 'erwartet', past: 'erwartete', perf: 'hat erwartet' },
  entwickelt: { inf: 'entwickeln', third: 'entwickelt', past: 'entwickelte', perf: 'hat entwickelt' },
  trifft: { inf: 'treffen', third: 'trifft', past: 'traf', perf: 'hat getroffen' },
  schreibt: { inf: 'schreiben', third: 'schreibt', past: 'schrieb', perf: 'hat geschrieben' },
  gilt: { inf: 'gelten', third: 'gilt', past: 'galt', perf: 'hat gegolten' },
  hilft: { inf: 'helfen', third: 'hilft', past: 'half', perf: 'hat geholfen' },
  arbeitet: { inf: 'arbeiten', third: 'arbeitet', past: 'arbeitete', perf: 'hat gearbeitet' },
  berichtet: { inf: 'berichten', third: 'berichtet', past: 'berichtete', perf: 'hat berichtet' },
  kündigt: { inf: 'ankündigen', third: 'kündigt an', past: 'kündigte an', perf: 'hat angekündigt' },
  stellt: { inf: 'stellen', third: 'stellt', past: 'stellte', perf: 'hat gestellt' },
  sieht: { inf: 'sehen', third: 'sieht', past: 'sah', perf: 'hat gesehen' },
  spricht: { inf: 'sprechen', third: 'spricht', past: 'sprach', perf: 'hat gesprochen' },
  hält: { inf: 'halten', third: 'hält', past: 'hielt', perf: 'hat gehalten' },
};

const FINITE_VERBS = new Set([
  ...Object.keys(KNOWN_VERBS),
  'betont', 'betonte', 'betonen', 'warnte', 'warnen', 'zeigte', 'zeigen', 'gab', 'geben',
  'ging', 'gehen', 'kam', 'kommen', 'blieb', 'bleiben', 'liegt', 'lag', 'liegen',
  'setzt', 'setzte', 'setzen', 'steht', 'stand', 'stehen', 'machte', 'machen',
  'nahm', 'nehmen', 'fand', 'finden', 'stieg', 'steigen', 'sank', 'sinken',
  'wächst', 'wuchs', 'wachsen', 'fällt', 'fiel', 'fallen', 'führte', 'führen',
  'plante', 'planen', 'kündigte', 'kündigen', 'untersucht', 'untersuchte',
  'beschloss', 'beschließen', 'entschied', 'entscheiden', 'begann', 'beginnen',
  'erwartete', 'erwarten', 'entwickelte', 'verstärkt', 'verstärkte', 'senkt', 'senkte',
  'erhöht', 'erhöhte', 'traf', 'treffen', 'schrieb', 'schreiben', 'nennt', 'nannte',
  'galt', 'gelten', 'dürfte', 'scheint', 'schien', 'droht', 'drohte', 'half', 'helfen',
  'arbeitete', 'arbeiten', 'wohnte', 'wohnen', 'braucht', 'brauchte', 'brauchen',
  'fordert', 'forderte', 'erreicht', 'erreichte', 'verliert', 'verlor', 'gewinnt', 'gewann',
]);

const STOPWORDS = new Set([
  ...Object.keys(FUNCTION_WORDS),
  'so', 'dann', 'doch', 'ganz', 'viel', 'viele', 'alle', 'jede', 'jeder', 'jedes',
  'dies', 'diese', 'dieser', 'dieses', 'diesen', 'diesem', 'dazu', 'dafür', 'dagegen',
  'dabei', 'daran', 'darauf', 'etwa', 'immer', 'wieder', 'bereits', 'jedoch', 'dennoch',
  'trotzdem', 'hingegen', 'zudem', 'ferner', 'weiter', 'welche', 'welcher', 'welches',
  'ihre', 'ihrer', 'ihren', 'ihrem', 'sein', 'seine', 'seiner', 'seinen', 'seinem',
  'unser', 'unsere', 'euer', 'hierbei', 'dorthin', 'heute', 'gestern', 'morgen',
  'vom', 'beim', 'ins', 'ans', 'aufs', 'durch', 'gegenüber', 'innerhalb', 'außerhalb',
  'nach', 'seit', 'über', 'unter', 'zwischen', 'mehr', 'weniger', 'erst', 'schon',
  'noch', 'auch', 'aber', 'oder', 'und', 'sowie', 'damit', 'weil', 'dass', 'wenn',
]);

// Non-German / English-noise tokens commonly leaked in news headlines (e.g. "Black Friday", "Breaking")
const ENGLISH_NOISE_TOKENS = new Set([
  'black', 'friday', 'cyber', 'monday', 'breaking', 'live', 'stream', 'update',
  'news', 'subscribe', 'youtube', 'channel', 'podcast', 'episode', 'video', 'watch',
  'online', 'follow', 'share', 'newsletter', 'click', 'here', 'read', 'more', 'daily',
  'best', 'sale', 'deals', 'deal', 'special', 'edition', 'report', 'today', 'world',
  'journal', 'heute', 'tagesschau', 'zdfheute', 'deutschland', 'germany',
]);

const TOPIC_MAP: Array<{ keywords: RegExp; topicAr: string; topicEn: string; topicDe: string }> = [
  { keywords: /rente|renten|alter|pension|arbeitsminister|gewerkschaft|tarif|lohn/i, topicAr: 'العمل والتقاعد والنقابات', topicEn: 'Labour, Pensions & Unions', topicDe: 'Arbeit, Rente und Sozialpolitik' },
  { keywords: /verkehr|autobahn|stra(?:ss|ß)e|fahrer|lkw|lasten|polizei|unfall|tempo|stau/i, topicAr: 'المرور وسلامة الطرق', topicEn: 'Traffic & Road Safety', topicDe: 'Verkehr und Straßenverkehr' },
  { keywords: /klima|wetter|erwärmung|erwaermung|co2|umwelt|emission|energie/i, topicAr: 'المناخ والطاقة والبيئة', topicEn: 'Climate, Energy & Environment', topicDe: 'Klima, Energie und Umwelt' },
  { keywords: /wirtschaft|börse|boerse|inflation|unternehmen|arbeitsmarkt|steuern|handel/i, topicAr: 'الاقتصاد وسوق العمل', topicEn: 'Economy & Labour', topicDe: 'Wirtschaft und Arbeit' },
  { keywords: /gesundheit|krankheit|medizin|krankenhaus|arzt|impfung|pflege/i, topicAr: 'الصحة والطب', topicEn: 'Health & Medicine', topicDe: 'Gesundheit und Medizin' },
  { keywords: /technik|digital|internet|computer|künstliche|kuenstliche|software|handy|ki\b/i, topicAr: 'التقنية والرقمنة والذكاء الاصطناعي', topicEn: 'Technology & Digital Life', topicDe: 'Technik und Digitalisierung' },
  { keywords: /kultur|kino|musik|kunst|buch|film|theater|museum/i, topicAr: 'الثقافة والفنون', topicEn: 'Culture & Arts', topicDe: 'Kultur und Kunst' },
  { keywords: /sport|fu(?:ss|ß)ball|spiel|liga|turnier|saison|bundesliga/i, topicAr: 'الرياضة', topicEn: 'Sports', topicDe: 'Sport' },
  { keywords: /politik|regierung|bundestag|wahl|wahlkampf|kanzler|minister|partei|parlament|koalition/i, topicAr: 'السياسة والانتخابات والحكومة', topicEn: 'Politics, Elections & Government', topicDe: 'Politik, Wahlen und Regierung' },
  { keywords: /europa|eu-|international|weltweit|global|ukraine|usa|spanien|frankreich/i, topicAr: 'الشؤون الأوروبية والدولية', topicEn: 'European & World Affairs', topicDe: 'Europa und Internationales' },
  { keywords: /bildung|schule|universität|universitaet|schüler|schueler|studium/i, topicAr: 'التعليم والمدارس', topicEn: 'Education', topicDe: 'Bildung und Schule' },
];

const DISTRACTOR_TOPICS_DE = [
  'Wirtschaft und Finanzen',
  'Sport und Wettbewerbe',
  'Kultur und Veranstaltungen',
  'Technologie und Innovation',
  'Wetter und Klimazonen',
  'Reise und Tourismus',
  'Gesundheit und Medizin',
  'Bildung und Schulen',
];

const COLLOCATIONS: Array<{ pattern: RegExp; de: string; ar: string; note: string; register: LessonExpressionItem['register'] }> = [
  { pattern: /\bes geht um\b/i, de: 'es geht um + Akkusativ', ar: 'يتعلق الأمر بـ / الموضوع يدور حول', note: 'تعبير شائع جداً لتقديم موضوع النقاش في الألمانية.', register: 'collocation' },
  { pattern: /\bin den letzten (Jahren|Monaten|Wochen|Tagen)\b/i, de: 'in den letzten Jahren/Monaten', ar: 'خلال السنوات/الأشهر الأخيرة', note: 'صيغة زمنية متكررة للتعبير عن تطور تدريجي.', register: 'collocation' },
  { pattern: /\blaut\s+[A-ZÄÖÜa-zäöüß]+/i, de: 'laut + Dativ', ar: 'وفقاً لـ / بحسب', note: 'تُستخدم لنقل أقوال المصادر الصحفية دون اقتباس مباشر.', register: 'formal' },
  { pattern: /\b(immer mehr|zunehmend)\b/i, de: 'immer mehr / zunehmend', ar: 'بشكل متزايد', note: 'تعبير إعلامي لوصف اتجاه متصاعد.', register: 'collocation' },
  { pattern: /\bim Vergleich zu\b/i, de: 'im Vergleich zu + Dativ', ar: 'مقارنةً بـ', note: 'صيغة موازنة إحصائية شائعة في التقارير.', register: 'formal' },
  { pattern: /\baufgrund\b/i, de: 'aufgrund + Genitiv', ar: 'بناءً على / بسبب', note: 'حرف سبب رسمي يتبعه مضاف إليه (Genitiv).', register: 'formal' },
  { pattern: /\b(dennoch|trotzdem)\b/i, de: 'dennoch / trotzdem', ar: 'مع ذلك / رغم ذلك', note: 'أداة استدراك تدل على التناقض مع الجملة السابقة.', register: 'collocation' },
  { pattern: /\bmit Blick auf\b/i, de: 'mit Blick auf + Akkusativ', ar: 'بالنظر إلى / فيما يخص', note: 'تعبير صحفي وسياسي رفيع لربط الموضوع بسياقه.', register: 'formal' },
  { pattern: /\bin Bezug auf\b/i, de: 'in Bezug auf + Akkusativ', ar: 'فيما يتعلق بـ', note: 'صيغة رسمية لتحديد موضوع الجملة.', register: 'formal' },
  { pattern: /\bvor allem\b/i, de: 'vor allem', ar: 'قبل كل شيء / خصوصاً', note: 'أداة تركيز شائعة في اللغة المحكية والمكتوبة.', register: 'collocation' },
  { pattern: /\bunter anderem\b/i, de: 'unter anderem (u. a.)', ar: 'من بين أمور أخرى', note: 'تُستخدم لتقديم أمثلة غير حصرية.', register: 'formal' },
  { pattern: /\bin Zukunft\b/i, de: 'in Zukunft', ar: 'في المستقبل', note: 'صيغة زمنية للتطلعات والخطط.', register: 'collocation' },
];

function splitSentences(title: string, text: string): string[] {
  const raw = `${title}. ${text}`.replace(/\s+/g, ' ').trim();
  return raw
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 14 && /[a-zA-ZäöüÄÖÜß]{3,}/.test(s));
}

function tokenize(sentence: string): string[] {
  return sentence
    .split(/\s+/)
    .map((t) => t.replace(/^[„"«(\[\s'–-]+|[.,!?;:»"')\]…\s'–-]+$/g, ''))
    .filter(Boolean);
}

function wordCount(sentence: string): number {
  return tokenize(sentence).length;
}

function isLikelyParticiple(tok: string): boolean {
  const t = tok.toLowerCase();
  return (
    /^ge\w+(t|en|cht|st|bt|lt|nt|mt|kt)$/.test(t) ||
    /^(?:be|er|ver|ent|emp|zer)\w+(t|en)$/.test(t) ||
    /\w+iert$/.test(t)
  );
}

function isLikelyNounToken(tok: string, isSentenceStart: boolean): boolean {
  if (!tok || tok.length < 3) return false;
  const t = tok.toLowerCase();
  if (/(ung|heit|keit|schaft|tion|ität|itaet|tum|ismus|entwurf|kampf|reform|gesetz|plan|markt)$/.test(t)) {
    return true;
  }
  if (/^[A-ZÄÖÜ]/.test(tok) && !isSentenceStart && !STOPWORDS.has(t)) return true;
  return false;
}

function formatProperGermanWord(rawToken: string, isNoun: boolean, lookedWord?: string): string {
  if (lookedWord && /^[A-ZÄÖÜ]/.test(lookedWord)) return lookedWord;
  if (isNoun) {
    const clean = rawToken.trim();
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  return rawToken;
}

function detectVerbInSentence(tokens: string[]): string {
  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (FINITE_VERBS.has(lower) || FUNCTION_WORDS[lower]?.role.includes('فعل')) return tok;
    if (isLikelyParticiple(tok)) return tok;
  }
  if (tokens.length >= 2 && /^(ist|sind|war|waren|hat|haben|wird|werden|kann|muss|soll|will|darf|wurde|sei|habe)$/i.test(tokens[1])) {
    return tokens[1];
  }
  return '';
}

function estimateCefr(sentences: string[]): CEFRLevel {
  if (sentences.length === 0) return 'B1';
  const avgLen = sentences.reduce((acc, s) => acc + wordCount(s), 0) / sentences.length;
  const allWords = sentences.join(' ').split(/\s+/).filter(Boolean);
  const longWordRatio = allWords.filter((w) => w.length >= 13).length / Math.max(1, allWords.length);
  if (avgLen <= 11 && longWordRatio < 0.05) return 'A2';
  if (avgLen <= 15 && longWordRatio < 0.1) return 'B1';
  if (avgLen <= 21 || longWordRatio < 0.16) return 'B2';
  return 'C1';
}

function rotate<T>(items: T[], seed: number): T[] {
  const n = Math.max(0, seed % Math.max(1, items.length));
  return [...items.slice(n), ...items.slice(0, n)];
}

function syllableHint(word: string): string {
  return word.replace(/([aeiouäöüy]{1,2}[^aeiouäöüy])/gi, '$1·').replace(/·+$/, '');
}

function detectTopic(title: string, text: string) {
  const haystack = `${title} ${text.slice(0, 1500)}`;
  for (const t of TOPIC_MAP) {
    if (t.keywords.test(haystack)) return t;
  }
  return null;
}

interface GrammarPattern {
  key: string;
  titleDe: string;
  titleAr: string;
  explanationAr: string;
  structureFormula: string;
  reasonUsedAr: string;
  pattern: RegExp;
  quizPrompt: string;
  quizCorrect: string;
  quizDistractors: string[];
}

const GRAMMAR_PATTERNS: GrammarPattern[] = [
  {
    key: 'passiv',
    titleDe: 'Passiv (Vorgangs-/Zustandspassiv)',
    titleAr: 'المبني للمجهول',
    explanationAr:
      'المبني للمجهول يُركّز على الحدث والإجراء نفسه: نستخدم wird/wurde مع اسم المفعول (Partizip II) في نهاية الجملة.',
    structureFormula: 'wird/wurde + … + Partizip II (+ von/durch)',
    reasonUsedAr: 'أسلوب موضوعي شائع في الأخبار لوصف القرارات والإجراءات دون إبراز الفاعل.',
    pattern: /\b(?:wird|werden|wurde|wurden)\b[\s\S]{0,80}?\b(?:ge\w+(?:t|en)|\w+iert|(?:be|er|ver|ent|besch)\w+(?:t|en))\b/i,
    quizPrompt: 'أي صيغة تعبّر عن المبني للمجهول بشكل صحيح؟',
    quizCorrect: 'Der Entwurf wird im Parlament diskutiert.',
    quizDistractors: [
      'Der Entwurf diskutiert wird im Parlament.',
      'Der Entwurf hat im Parlament diskutiert.',
      'Der Entwurf sein diskutiert worden war.',
    ],
  },
  {
    key: 'konjunktiv1',
    titleDe: 'Konjunktiv I (Indirekte Rede)',
    titleAr: 'صيغة النقل غير المباشر (Konjunktiv I)',
    explanationAr:
      'تستخدم الصحافة الألمانية sei / habe / werde / könne / müsse لنقل تصريحات الآخرين بحياد مهني دون الجزم بصحتها.',
    structureFormula: 'Subjekt + sei / habe / werde / könne …',
    reasonUsedAr: 'أداة أساسية في الأخبار والتقارير الألمانية لنقل مواقف السياسيين والخبراء.',
    pattern: /\b(?:sei|seien|habe|werde|könne|müsse|wolle|solle|dürfe)\b/i,
    quizPrompt: 'لماذا تستخدم الأخبار الألمانية صيغاً مثل sei و habe؟',
    quizCorrect: 'لنقل التصريحات بأسلوب غير مباشر ومحايد',
    quizDistractors: [
      'للتعبير عن الأمر المباشر فقط',
      'لوصف أحداث من العصور الوسطى',
      'لأن الفاعل جمع دائماً',
    ],
  },
  {
    key: 'perfekt',
    titleDe: 'Perfekt (Vollendete Gegenwart)',
    titleAr: 'الماضي التام (Perfekt)',
    explanationAr:
      'للتعبير عن حدث مكتمل في الماضي: الفعل المساعد haben أو sein مصرّفاً في الموضع الثاني + Partizip II في نهاية الجملة.',
    structureFormula: 'haben/sein (V2) + … + Partizip II (Ende)',
    reasonUsedAr: 'يُستخدم في الحوارات والأخبار لوصف تطورات حدثت للتو.',
    pattern: /\b(?:habe|hat|haben|bin|ist|sind)\b[\s\S]{0,80}?\b(?:ge\w+(?:t|en)|\w+iert|beschlossen|begonnen|entschieden|verloren|gewonnen|erklärt|gefordert|gesagt)\b/i,
    quizPrompt: 'أي جملة تستخدم زمن Perfekt بشكل سليم؟',
    quizCorrect: 'Die Regierung hat einen neuen Vorschlag vorgelegt.',
    quizDistractors: [
      'Die Regierung vorgelegt hat einen neuen Vorschlag.',
      'Die Regierung ist einen Vorschlag vorlegen.',
      'Die Regierung hat vorlegen einen Vorschlag.',
    ],
  },
  {
    key: 'praeteritum',
    titleDe: 'Präteritum (Schriftliche Vergangenheit)',
    titleAr: 'الماضي البسيط (Präteritum)',
    explanationAr:
      'صيغة الماضي المعتمدة في السرد المكتوب والتقارير: war, hatte, sagte, kam, beschloss, erklärte.',
    structureFormula: 'Subjekt + Verb (Präteritum) + …',
    reasonUsedAr: 'أقصر من Perfekt وتفضله الصحف والمقالات الرسمية.',
    pattern: /\b(?:war|waren|hatte|hatten|kam|kamen|ging|gingen|sagte|sagten|erklärte|forderte|wurde|wurden|musste|konnte|sollte|wollte|gab|blieb|stand|lag)\b/i,
    quizPrompt: 'أي فعل يأتي بصيغة الماضي البسيط Präteritum؟',
    quizCorrect: 'erklärte',
    quizDistractors: ['erklärt', 'wird erklären', 'zu erklären'],
  },
  {
    key: 'konjunktiv2',
    titleDe: 'Konjunktiv II (Möglichkeit & Bedingung)',
    titleAr: 'صيغة الاحتمال والتمني (Konjunktiv II)',
    explanationAr:
      'wäre / hätte / könnte / würde / müsste تعبّر عن الاحتمال أو الشرط أو الطرح المهذب في التحليلات.',
    structureFormula: 'könnte / würde / wäre / hätte + …',
    reasonUsedAr: 'لمناقشة السيناريوهات المحتملة والنتائج المتوقعة.',
    pattern: /\b(?:wäre|wären|hätte|hätten|könnte|könnten|würde|würden|müsste|dürfte)\b/i,
    quizPrompt: 'أي جملة تعبّر عن احتمال بصيغة Konjunktiv II؟',
    quizCorrect: 'Das könnte langfristige Folgen haben.',
    quizDistractors: [
      'Das hat sicher Folgen gehabt.',
      'Das hatte gestern Folgen.',
      'Folgen haben das wird.',
    ],
  },
  {
    key: 'nebensatz',
    titleDe: 'Nebensatz mit Konnektor (Verb am Ende)',
    titleAr: 'الجملة الثانوية وموضع الفعل في النهاية',
    explanationAr:
      'بعد أدوات الربط الثانوية مثل weil, dass, obwohl, wenn, während, nachdem ينتقل الفعل المصرّف إلى نهاية الجملة.',
    structureFormula: '…, weil / dass / wenn + Subjekt + … + Verb (Ende)',
    reasonUsedAr: 'لبيان السبب أو الشرط أو التوضيح داخل جملة مركبة واحدة.',
    pattern: /\b(?:weil|obwohl|dass|damit|während|nachdem|bevor|seitdem|falls|wenn|ob|indem|sodass)\b/i,
    quizPrompt: 'أين يقع الفعل المصرّف داخل الجملة الثانوية بعد dass أو weil؟',
    quizCorrect: 'في نهاية الجملة الثانوية',
    quizDistractors: ['في الموضع الأول', 'مباشرة بعد الفاعل دائماً', 'قبل أداة الربط'],
  },
  {
    key: 'relativsatz',
    titleDe: 'Relativsatz (جملة الوصل)',
    titleAr: 'الجملة الموصولة (Relativsatz)',
    explanationAr:
      'تبدأ بضمير وصل (der/die/das/den/dem) بعد فاصلة لوصف اسم سابق، ويذهب فعلها المصرّف إلى نهايتها.',
    structureFormula: 'Nomen, der/die/das … + Verb (Ende)',
    reasonUsedAr: 'لتكثيف المعلومات التعريفية داخل النص دون تكرار.',
    pattern: /,\s*(?:der|die|das|den|dem|des|dessen|deren|welcher|welche)\b/i,
    quizPrompt: 'كيف يتحدد جنس ضمير الوصل (der/die/das)؟',
    quizCorrect: 'يتبع الاسم الموصوف وجنسه في الجملة الأساسية',
    quizDistractors: ['يتبع نهاية الجملة دائماً', 'يكون محايداً das دائماً', 'يتبع زمن الفعل'],
  },
  {
    key: 'modalverb',
    titleDe: 'Modalverben mit Satzklammer',
    titleAr: 'الأفعال الناقصة والقوس الفعلي',
    explanationAr:
      'الفعل الناقص (muss/kann/soll/will/darf) يأتي مصرّفاً في الموضع الثاني، والفعل الرئيسي يبقى مصدراً في النهاية.',
    structureFormula: 'Modalverb (V2) + … + Infinitiv (Ende)',
    reasonUsedAr: 'للتعبير عن الإلزام أو القدرة أو الطلب في النقاشات والسياسات.',
    pattern: /\b(?:muss|müssen|kann|können|darf|dürfen|will|wollen|möchte|soll|sollen)\b/i,
    quizPrompt: 'أي جملة تضع الفعل الناقص والمصدر في الموضعين الصحيحين؟',
    quizCorrect: 'Die Behörden müssen neue Regeln prüfen.',
    quizDistractors: [
      'Die Behörden prüfen müssen neue Regeln.',
      'Die Behörden müssen prüft neue Regeln.',
      'Müssen die Behörden neue Regeln prüfen.',
    ],
  },
  {
    key: 'infinitivsatz',
    titleDe: 'Infinitivsatz mit „zu“',
    titleAr: 'الجملة المصدرية مع zu',
    explanationAr:
      'نستخدم «zu + Infinitiv» (أو um … zu للغرض) لربط فعل أو صفة بهدف أو إجراء دون إعادة الفاعل.',
    structureFormula: '… um / ohne / … + zu + Infinitiv',
    reasonUsedAr: 'لإيجاز الغرض أو الخطة في التقارير والمقالات.',
    pattern: /\b(?:um|ohne|statt)\b[\s\S]{0,60}?\bzu\s+[a-zäöüß]{4,}en\b|\bzu\s+(?:finden|machen|erreichen|lösen|schützen|senken|erhöhen|vermeiden|schaffen|reformieren|ändern)\b/i,
    quizPrompt: 'ما وظيفة التركيب «um … zu + Infinitiv»؟',
    quizCorrect: 'التعبير عن الغرض أو الهدف (لكي)',
    quizDistractors: ['التعبير عن الماضي البعيد', 'نفي الاسم فقط', 'تشكيل صيغة الجمع'],
  },
  {
    key: 'nominalisierung',
    titleDe: 'Nominalisierung & Komposita',
    titleAr: 'الأسماء المركبة والمشتقة (-ung / -heit / -schaft)',
    explanationAr:
      'تمتاز الألمانية الإعلامية بدمج كلمتين أو أكثر في اسم واحد (مثل Rentenentwurf أو Wahlkampf)، ويكون جنس الكلمة المركبة هو جنس جزئها الأخير دائماً.',
    structureFormula: 'Bestimmungswort + Grundwort (يحدد الأداة والجمع)',
    reasonUsedAr: 'لضغط المعاني الدقيقة في مصطلح واحد واضح.',
    pattern: /\b[A-ZÄÖÜ][a-zäöüß]{3,}(?:ung|heit|keit|schaft|tion|entwurf|kampf|reform|gesetz|plan|politik|krise|debatte)\b/,
    quizPrompt: 'ما الذي يحدد أداة التعريف (der/die/das) في الكلمة المركبة الألمانية؟',
    quizCorrect: 'الجزء الأخير (Grundwort) في الكلمة المركبة',
    quizDistractors: ['الجزء الأول دائماً', 'طول الكلمة بالحروف', 'الكلمة السابقة في الجملة'],
  },
  {
    key: 'v2_syntax',
    titleDe: 'V2-Wortstellung im Aussagesatz',
    titleAr: 'قاعدة الموضع الثاني للفعل (V2)',
    explanationAr:
      'في الجملة الخبرية الألمانية يقف الفعل المصرّف دائماً في الموضع الثاني نحوياً، حتى لو بدأت الجملة بظرف زمان أو عبارة.',
    structureFormula: 'Vorfeld (1) + Verb (2) + Subjekt/Ergänzungen',
    reasonUsedAr: 'العمود الفقري لبناء الجملة الألمانية الصحيحة.',
    pattern: /\b(?:heute|gestern|in\s+deutschland|nach\s+angaben|laut|zudem|allerdings|deshalb|trotzdem)\b/i,
    quizPrompt: 'إذا بدأت الجملة الخبرية بظرف زمان (Heute)، أين يقف الفعل المصرّف؟',
    quizCorrect: 'في الموضع الثاني مباشرة بعد الظرف (Heute beginnt …)',
    quizDistractors: ['في نهاية الجملة', 'بعد الفاعل في الموضع الثالث', 'في البداية قبل الظرف'],
  },
];

function detectGrammar(sentences: string[]) {
  const detected: Array<{ meta: GrammarPattern; matchedSentences: string[] }> = [];
  for (const meta of GRAMMAR_PATTERNS) {
    const matched = sentences.filter((s) => meta.pattern.test(s));
    if (matched.length > 0) detected.push({ meta, matchedSentences: matched });
  }
  return detected;
}

function findSourceRefForSentence(sentence: string, segments?: TranscriptSegment[]): { sourceRef?: string; tSec?: number } {
  if (!segments || segments.length === 0) return {};
  const probe = sentence.slice(0, 32).toLowerCase();
  const hit = segments.find((seg) => seg.textDe.toLowerCase().includes(probe));
  if (!hit) return {};
  if (hit.paragraphRef) return { sourceRef: hit.paragraphRef };
  if (hit.tSec > 0) {
    const m = Math.floor(hit.tSec / 60);
    const s = String(hit.tSec % 60).padStart(2, '0');
    return { sourceRef: `${m}:${s}`, tSec: hit.tSec };
  }
  return {};
}

async function buildGlossTranslation(sentence: string): Promise<{
  translationAr: string;
  wordByWord: Array<{ token: string; lemma: string; role: string; meaningAr: string }>;
}> {
  const tokens = tokenize(sentence);
  const wordByWord = await Promise.all(
    tokens.slice(0, 14).map(async (tok) => {
      const lower = tok.toLowerCase();
      const fn = FUNCTION_WORDS[lower] || FUNCTION_WORDS[tok];
      if (fn && fn.ar) {
        return { token: tok, lemma: lower, role: fn.role, meaningAr: fn.ar };
      }
      try {
        const looked = await lookupGermanDictionary({ text: tok, sentence, target: 'ar' });
        return {
          token: tok,
          lemma: looked?.lemma || lower,
          role: looked?.partOfSpeech || guessRole(tok, tokens.indexOf(tok) === 0),
          meaningAr: looked?.translation || '—',
        };
      } catch {
        return {
          token: tok,
          lemma: lower,
          role: guessRole(tok, tokens.indexOf(tok) === 0),
          meaningAr: '—',
        };
      }
    })
  );

  const translatedParts = wordByWord.filter((w) => w.meaningAr !== '—').map((w) => w.meaningAr);
  const translationAr =
    translatedParts.length >= 2
      ? `معنى تقريبي من الكلمات: ${wordByWord.map((w) => (w.meaningAr !== '—' ? w.meaningAr : w.token)).join(' ')}`
      : `جملة من المصدر: ${sentence.slice(0, 120)}`;

  return { translationAr, wordByWord };
}

export async function buildLocalLesson(
  input: LearningContentInput,
  hash: string,
  segments?: TranscriptSegment[]
): Promise<LearningLesson | null> {
  const cleanTitle = (input.title || '').trim().slice(0, 260);
  const cleanText = (input.text || '').trim().slice(0, 14000);
  if (!cleanTitle && !cleanText) return null;

  const allSentences = splitSentences(cleanTitle, cleanText);
  const topic = detectTopic(cleanTitle, cleanText);
  const cefr = estimateCefr(allSentences);
  const isSimplified = input.difficulty === 'simplified';
  const isAdvanced = input.difficulty === 'advanced';

  // ---- Vocabulary (preserve true German capitalization & filter English noise) ----
  const freq = new Map<string, number>();
  const bestSurface = new Map<string, { token: string; sentence: string; isMidSentenceCap: boolean }>();

  for (const sentence of allSentences) {
    const tokens = tokenize(sentence);
    tokens.forEach((tok, idx) => {
      const key = tok.toLowerCase();
      if (key.length < 4 || STOPWORDS.has(key) || FUNCTION_WORDS[key] || ENGLISH_NOISE_TOKENS.has(key)) {
        return;
      }
      if (!/^[A-Za-zÄÖÜäöüß-]+$/.test(tok)) return;
      freq.set(key, (freq.get(key) || 0) + 1);

      const isMidCap = idx > 0 && /^[A-ZÄÖÜ]/.test(tok);
      const existing = bestSurface.get(key);
      if (!existing || (isMidCap && !existing.isMidSentenceCap)) {
        bestSurface.set(key, { token: tok, sentence, isMidSentenceCap: isMidCap });
      }
    });
  }

  const scoreCandidate = ([word, count]: [string, number]): number => {
    const surf = bestSurface.get(word);
    let score = count * 2;
    if (surf?.isMidSentenceCap) score += 4;
    if (/(ung|heit|keit|schaft|tion|ität|itaet|entwurf|kampf|reform|gesetz)$/.test(word)) score += 3;
    if (KNOWN_VERBS[word] || FINITE_VERBS.has(word)) score += 2;
    if (word.length >= 9) score += 1;
    return score;
  };

  const candidates = [...freq.entries()]
    .sort((a, b) => scoreCandidate(b) - scoreCandidate(a))
    .slice(0, 18);

  const vocabLookups = await Promise.all(
    candidates.map(async ([lowerKey]) => {
      const meta = bestSurface.get(lowerKey);
      const surface = meta?.token || lowerKey;
      const sentence = meta?.sentence || cleanText.slice(0, 200);
      try {
        const looked = await lookupGermanDictionary({ text: surface, sentence, target: 'ar' });
        return { lowerKey, surface, looked, sentence, isMidCap: Boolean(meta?.isMidSentenceCap) };
      } catch {
        return { lowerKey, surface, looked: null, sentence, isMidCap: Boolean(meta?.isMidSentenceCap) };
      }
    })
  );

  const selectedVocab: Array<{
    displayWord: string;
    v: (typeof vocabLookups)[number];
    category: LessonVocabularyItem['wordCategory'];
    itemCefr: CEFRLevel;
    ref: { sourceRef?: string; tSec?: number };
    knownVerb: (typeof KNOWN_VERBS)[string] | undefined;
  }> = [];

  for (const v of vocabLookups) {
    if (!v.looked?.translation || v.looked.translation.length <= 1) continue;
    if (v.looked.translation.trim().toLowerCase() === v.lowerKey) continue;

    const pos = v.looked.partOfSpeech?.toLowerCase() || '';
    const isNoun =
      pos.includes('subst') ||
      pos.includes('noun') ||
      pos.includes('اسم') ||
      v.isMidCap ||
      isLikelyNounToken(v.surface, false);

    const category: LessonVocabularyItem['wordCategory'] = isNoun
      ? 'noun'
      : pos.includes('verb') || pos.includes('فعل') || KNOWN_VERBS[v.lowerKey] || FINITE_VERBS.has(v.lowerKey)
      ? 'verb'
      : pos.includes('adj') || pos.includes('صف')
      ? 'adjective'
      : 'other';

    const displayWord = formatProperGermanWord(v.surface, category === 'noun', v.looked.word);
    const itemCefr: CEFRLevel =
      displayWord.length <= 6 ? 'A2' : displayWord.length <= 9 ? 'B1' : displayWord.length <= 12 ? 'B2' : 'C1';
    const ref = findSourceRefForSentence(v.sentence, segments);
    const knownVerb = KNOWN_VERBS[v.lowerKey];

    selectedVocab.push({ displayWord, v, category, itemCefr, ref, knownVerb });
    if (selectedVocab.length >= 8) break;
  }

  const vocabItems: LessonVocabularyItem[] = await Promise.all(
    selectedVocab.map(async ({ displayWord, v, category, itemCefr, ref, knownVerb }) => {
      const gloss = await buildGlossTranslation(v.sentence);
      return {
        word: displayWord,
        lemma: v.looked!.lemma || displayWord,
        article:
          v.looked!.article ||
          (category === 'noun' && /(ung|heit|keit|schaft|tion|ität)$/.test(v.lowerKey) ? 'die' : undefined),
        plural: v.looked!.plural || undefined,
        wordCategory: category,
        meaningAr: v.looked!.translation,
        phoneticHint: syllableHint(displayWord),
        exampleDe: v.sentence.length > 165 ? `${v.sentence.slice(0, 162)}…` : v.sentence,
        exampleAr: gloss.translationAr,
        exampleOrigin: 'source' as const,
        sourceRef: ref.sourceRef,
        cefrLevel: itemCefr,
        contextualMeaningAr: `${v.looked!.translation} — في سياق ${topic?.topicAr || 'النص الألماني'}`,
        verbForms:
          category === 'verb' && knownVerb
            ? {
                infinitive: knownVerb.inf,
                presentConjugation: knownVerb.third,
                pastParticiple: `${knownVerb.past} · ${knownVerb.perf}`,
                auxiliaryVerb: knownVerb.perf.startsWith('ist ') ? 'sein' : 'haben',
              }
            : undefined,
      };
    })
  );

  // ---- Grammar (expanded patterns so real German never shows 0!) ----
  let detected = detectGrammar(allSentences).slice(0, isAdvanced ? 5 : isSimplified ? 3 : 4);
  if (detected.length === 0 && allSentences.length > 0) {
    // Guarantee at least V2 or Nominalisierung analysis from actual text
    detected = [
      {
        meta: GRAMMAR_PATTERNS[GRAMMAR_PATTERNS.length - 1],
        matchedSentences: allSentences.slice(0, 2),
      },
    ];
  }

  const grammarPoints: LessonGrammarPoint[] = await Promise.all(
    detected.map(async ({ meta, matchedSentences }, gi) => {
      const examples = await Promise.all(
        matchedSentences.slice(0, 2).map(async (s) => {
          const ref = findSourceRefForSentence(s, segments);
          const gloss = await buildGlossTranslation(s);
          return {
            de: s.length > 180 ? `${s.slice(0, 177)}…` : s,
            ar: gloss.translationAr,
            origin: 'source' as const,
            sourceRef: ref.sourceRef,
          };
        })
      );
      const seed = parseInt(hash.slice(gi * 2, gi * 2 + 2), 16) || gi + 1;
      const options = rotate([meta.quizCorrect, ...meta.quizDistractors], seed);
      return {
        titleDe: meta.titleDe,
        titleAr: meta.titleAr,
        explanationAr: meta.explanationAr,
        structureFormula: meta.structureFormula,
        reasonUsedAr: `${meta.reasonUsedAr}${
          matchedSentences.length > 1
            ? ` (رُصد في ${matchedSentences.length} جمل من المصدر)`
            : ' (رُصد في نص المصدر)'
        }`,
        examples,
        practiceQuestion: {
          prompt: meta.quizPrompt,
          options,
          correctIndex: options.indexOf(meta.quizCorrect),
          explanationAr: `الصيغة الصحيحة: ${meta.quizCorrect}`,
        },
      };
    })
  );

  // ---- Expressions ----
  const expressionItems: LessonExpressionItem[] = [];
  for (const collocation of COLLOCATIONS) {
    const match = allSentences.find((s) => collocation.pattern.test(s));
    if (match) {
      const ref = findSourceRefForSentence(match, segments);
      expressionItems.push({
        expressionDe: collocation.de,
        register: collocation.register,
        meaningAr: collocation.ar,
        usageNoteAr: collocation.note,
        exampleDe: match.length > 170 ? `${match.slice(0, 167)}…` : match,
        origin: 'source',
        sourceRef: ref.sourceRef,
      });
      if (expressionItems.length >= 4) break;
    }
  }
  if (expressionItems.length < 2) {
    const bigramFreq = new Map<string, { display: string; count: number; sentence: string }>();
    for (const sentence of allSentences) {
      const tokens = tokenize(sentence);
      for (let i = 0; i < tokens.length - 1; i++) {
        const [a, b] = [tokens[i], tokens[i + 1]];
        const al = a.toLowerCase();
        const bl = b.toLowerCase();
        if (al.length < 4 || bl.length < 4) continue;
        if (STOPWORDS.has(al) || STOPWORDS.has(bl) || ENGLISH_NOISE_TOKENS.has(al) || ENGLISH_NOISE_TOKENS.has(bl)) continue;
        const key = `${al} ${bl}`;
        const prev = bigramFreq.get(key);
        bigramFreq.set(key, {
          display: prev?.display || `${a} ${b}`,
          count: (prev?.count || 0) + 1,
          sentence: prev?.sentence || sentence,
        });
      }
    }
    const topBigrams = [...bigramFreq.values()].sort((a, b) => b.count - a.count).slice(0, 3 - expressionItems.length);
    for (const bg of topBigrams) {
      const ref = findSourceRefForSentence(bg.sentence, segments);
      const gloss = await buildGlossTranslation(bg.display);
      expressionItems.push({
        expressionDe: bg.display,
        register: 'collocation',
        meaningAr: gloss.wordByWord.map((w) => (w.meaningAr !== '—' ? w.meaningAr : w.token)).join(' '),
        usageNoteAr: 'تركيب لفظي متكرر في النص — تعلّمه كوحدة واحدة يرفع سرعة الفهم.',
        exampleDe: bg.sentence.length > 170 ? `${bg.sentence.slice(0, 167)}…` : bg.sentence,
        origin: 'source',
        sourceRef: ref.sourceRef,
      });
    }
  }

  // ---- Sentence analysis bank ----
  const bankCandidates = [...allSentences]
    .filter((s) => s.length > 25)
    .sort((a, b) => {
      const sa = (wordCount(a) >= 8 && wordCount(a) <= 26 ? 2 : 0) + detectGrammar([a]).length * 2;
      const sb = (wordCount(b) >= 8 && wordCount(b) <= 26 ? 2 : 0) + detectGrammar([b]).length * 2;
      return sb - sa;
    })
    .slice(0, isSimplified ? 3 : 5);

  const sentenceBank: LessonSentenceItem[] = await Promise.all(
    bankCandidates.map(async (sentence) => {
      const tokens = tokenize(sentence);
      const gloss = await buildGlossTranslation(sentence);
      const ref = findSourceRefForSentence(sentence, segments);
      const connector = /,?\s*\b(weil|obwohl|dass|damit|während|nachdem|bevor|seitdem|falls|wenn)\b/i.test(sentence);
      const caseParts: string[] = [];
      if (/\b(den|einen)\b/.test(sentence)) caseParts.push('مؤشرات Akkusativ (den/einen)');
      if (/\b(dem|einem)\b/.test(sentence)) caseParts.push('مؤشرات Dativ (dem/einem)');
      if (/\b(des|eines)\b/.test(sentence)) caseParts.push('مؤشرات Genitiv (des/eines)');

      return {
        sentenceDe: sentence.length > 220 ? `${sentence.slice(0, 217)}…` : sentence,
        translationAr: gloss.translationAr,
        grammarNoteAr: connector
          ? 'جملة مركبة تحتوي جملة ثانوية؛ راقب انتقال الفعل المصرّف إلى النهاية.'
          : `ترصد الجملة: ${detectGrammar([sentence]).map((d) => d.meta.titleAr).join(' + ') || 'بناءً خبَرياً V2'}.`,
        verbIdentified: detectVerbInSentence(tokens) || '—',
        caseAnalysisAr: caseParts.length
          ? `تظهر ${caseParts.join(' و')} — الإعراب يتحدد بدور الاسم والفعل.`
          : 'لا توجد أدوات جر/نصب صريحة؛ راقب الفاعل Nominativ ومفعول الفعل.',
        wordOrderNoteAr: connector
          ? 'نمط Nebensatz: الفعل المصرّف في نهاية الجملة الثانوية.'
          : 'نمط الجملة الخبرية V2: الفعل المصرّف في الموضع الثاني.',
        sourceRef: ref.sourceRef,
        tSec: ref.tSec,
        wordByWord: gloss.wordByWord,
      };
    })
  );

  // ---- Reading comprehension ----
  const topicOptionsBase = topic ? [topic.topicDe] : ['Allgemeine Nachrichten'];
  const distractorTopics = DISTRACTOR_TOPICS_DE.filter(
    (t) => !topicOptionsBase.some((b) => t.toLowerCase().includes(b.split(' ')[0].toLowerCase()))
  ).slice(0, 3);
  const topicOptions = rotate([...topicOptionsBase, ...distractorTopics], parseInt(hash.slice(0, 2), 16) || 1);

  const readingComprehension: LearningLesson['readingComprehension'] = [
    {
      id: 'rc_0',
      type: 'mcq',
      focus: 'main_idea',
      questionDe: 'Worum geht es in diesem Inhalt hauptsächlich?',
      questionAr: 'ما الفكرة الرئيسية لهذا المحتوى؟',
      options: topicOptions,
      correctAnswer: topicOptionsBase[0],
      explanationAr: `المصطلحات المفتاحية في «${cleanTitle.slice(0, 60)}» تشير إلى موضوع ${topic?.topicAr || 'أخبار عامة'}.`,
      sourceRef: 'P1',
    },
  ];

  if (vocabItems.length >= 2) {
    const target = vocabItems[0];
    const distractors = vocabItems.slice(1, 4).map((v) => v.meaningAr);
    while (distractors.length < 3) distractors.push(`معنى مختلف (${distractors.length + 1})`);
    const vocabOptions = rotate([target.meaningAr, ...distractors], parseInt(hash.slice(2, 4), 16) || 2);
    readingComprehension.push({
      id: 'rc_1',
      type: 'mcq',
      focus: 'detail',
      questionDe: `Was bedeutet „${target.word}“ in diesem Kontext?`,
      questionAr: `ما معنى «${target.word}» كما ورد في النص؟`,
      options: vocabOptions,
      correctAnswer: target.meaningAr,
      explanationAr: `وردت الكلمة في: «${target.exampleDe.slice(0, 100)}» ومعناها: ${target.meaningAr}.`,
      sourceRef: target.sourceRef,
    });
  }

  const factSentence = bankCandidates[0] || allSentences[0];
  if (factSentence) {
    const ref = findSourceRefForSentence(factSentence, segments);
    readingComprehension.push({
      id: 'rc_2',
      type: 'true_false',
      focus: 'detail',
      questionDe: `Stimmt diese Aussage laut Text? „${factSentence.slice(0, 130)}${factSentence.length > 130 ? '…' : ''}“`,
      questionAr: 'هل ترد هذه المعلومة فعلاً في النص الأصلي؟',
      options: ['Richtig', 'Falsch'],
      correctAnswer: 'Richtig',
      explanationAr: 'العبارة مأخوذة حرفياً من المصدر الأصلي.',
      sourceRef: ref.sourceRef,
    });
  }

  // ---- Listening ----
  const excerptSentences = allSentences.slice(0, 3);
  const excerpt = excerptSentences.join(' ');
  const listeningKeywords = vocabItems.slice(0, 4).map((v) => v.word);
  const listeningQuestions: LearningLesson['listeningComprehension']['questions'] = [];
  if (listeningKeywords.length >= 2 && excerpt) {
    const correctKeyword = listeningKeywords[0];
    const distractorWords = ['Wetterbericht', 'Flughafen', 'Rezept', 'Konzerthalle'].filter(
      (d) => !listeningKeywords.includes(d)
    );
    const options = rotate([correctKeyword, ...distractorWords.slice(0, 3)], parseInt(hash.slice(6, 8), 16) || 3);
    listeningQuestions.push({
      id: 'lc_0',
      type: 'mcq',
      focus: 'detail',
      questionDe: 'Welches Schlüsselwort kommt im Auszug vor?',
      questionAr: 'أي كلمة مفتاحية وردت في المقتطف؟',
      options,
      correctAnswer: correctKeyword,
      explanationAr: `الكلمة «${correctKeyword}» وردت حرفياً في بداية النص.`,
      tSec: segments?.[0]?.tSec || 0,
    });
  }

  // ---- Writing ----
  const writingTargets = vocabItems.slice(0, 4).map((v) => v.word);
  const writingPractice: LearningLesson['writingPractice'] = {
    promptDe: `Schreiben Sie 3–4 Sätze über „${cleanTitle.slice(0, 90)}“. Nutzen Sie möglichst: ${writingTargets.join(', ')}.`,
    promptAr: 'اكتب ٣–٤ جمل ألمانية تعبّر عن رأيك أو تلخّص المحتوى باستخدام الكلمات المقترحة.',
    targetWords: writingTargets,
    minWords: isSimplified ? 22 : 35,
    modelExampleDe: `In diesem Bericht geht es um „${cleanTitle.slice(0, 60)}“. ${
      writingTargets[0] ? `Besonders wichtig ist dabei das Thema ${writingTargets[0]}. ` : ''
    }Meiner Meinung nach hat diese Entwicklung große Bedeutung für die Gesellschaft.`,
  };

  // ---- Final Quiz (Multi-format: mcq, true_false, cloze, sentence_order, grammar_correction, translate_de_ar) ----
  const finalQuiz: LessonQuizQuestion[] = [];
  const weaknessSet = new Set((input.learnerWeaknesses || []).map((w) => w.toLowerCase()));

  if (vocabItems.length >= 4) {
    const v = vocabItems[0];
    const others = vocabItems.slice(1, 4).map((o) => o.meaningAr);
    const options = rotate([v.meaningAr, ...others], parseInt(hash.slice(8, 10), 16) || 1);
    finalQuiz.push({
      id: `fq_${finalQuiz.length}`,
      skill: 'vocabulary',
      questionType: 'mcq',
      difficultyTier: 'foundation',
      promptDe: `Was bedeutet „${v.article ? `${v.article} ` : ''}${v.word}“?`,
      promptAr: `اختر المعنى العربي الدقيق لكلمة «${v.word}»:`,
      options,
      correctIndex: options.indexOf(v.meaningAr),
      sourceRef: v.sourceRef,
      weaknessTag: 'vocabulary',
      explanationAr: `${v.word} تعني «${v.meaningAr}» كما وردت في المصدر.`,
    });

    // Cloze (fill-in-the-blank) grounded in real source sentence
    const vCloze = vocabItems[1];
    const escapedWord = vCloze.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clozeSentence = vCloze.exampleDe.replace(new RegExp(`\\b${escapedWord}\\b`, 'i'), '_____');
    if (clozeSentence.includes('_____')) {
      const clozeDistractors = vocabItems.filter((o) => o.word !== vCloze.word).slice(0, 3).map((o) => o.word);
      const clozeOptions = rotate([vCloze.word, ...clozeDistractors], 2);
      finalQuiz.push({
        id: `fq_${finalQuiz.length}`,
        skill: 'vocabulary',
        questionType: 'cloze',
        difficultyTier: 'core',
        promptDe: clozeSentence,
        promptAr: `أكمل الفراغ بالكلمة الألمانية المناسبة (المعنى: ${vCloze.meaningAr}):`,
        options: clozeOptions,
        correctIndex: clozeOptions.indexOf(vCloze.word),
        correctText: vCloze.word,
        acceptableAnswers: [vCloze.word, vCloze.word.toLowerCase()],
        hintAr: `الحرف الأول: ${vCloze.word.slice(0, 2)}…`,
        sourceRef: vCloze.sourceRef,
        weaknessTag: 'vocabulary',
        explanationAr: `الكلمة الصحيحة هي «${vCloze.word}» (${vCloze.meaningAr}).`,
      });
    }
  }

  if (grammarPoints.length > 0) {
    const gp = grammarPoints[0];
    finalQuiz.push({
      id: `fq_${finalQuiz.length}`,
      skill: 'grammar',
      questionType: 'grammar_correction',
      difficultyTier: 'core',
      promptDe: gp.practiceQuestion.prompt,
      promptAr: 'تحقق من القاعدة النحوية واختر الصيغة الألمانية السليمة:',
      options: gp.practiceQuestion.options,
      correctIndex: gp.practiceQuestion.correctIndex,
      correctText: gp.practiceQuestion.options[gp.practiceQuestion.correctIndex],
      weaknessTag: 'grammar',
      explanationAr: gp.practiceQuestion.explanationAr,
    });
  }

  // Additional adaptive grammar drill when learner weakness targets grammar/article
  if (grammarPoints.length > 1 && (weaknessSet.has('grammar') || weaknessSet.has('article') || isAdvanced)) {
    const gp2 = grammarPoints[1];
    finalQuiz.push({
      id: `fq_${finalQuiz.length}`,
      skill: 'grammar',
      questionType: 'mcq',
      difficultyTier: 'challenge',
      promptDe: gp2.practiceQuestion.prompt,
      promptAr: 'تدريب إضافي لدعم القواعد:',
      options: gp2.practiceQuestion.options,
      correctIndex: gp2.practiceQuestion.correctIndex,
      correctText: gp2.practiceQuestion.options[gp2.practiceQuestion.correctIndex],
      weaknessTag: 'grammar',
      explanationAr: gp2.practiceQuestion.explanationAr,
    });
  }

  // Sentence ordering from actual source sentence (6-9 tokens)
  const orderCandidate = allSentences.find((s) => wordCount(s) >= 6 && wordCount(s) <= 10);
  if (orderCandidate) {
    const rawParts = orderCandidate.replace(/[.!?]+$/, '').trim().split(/\s+/).filter(Boolean);
    if (rawParts.length >= 5 && rawParts.length <= 11) {
      const scrambled = [...rawParts].sort((a, b) => a.localeCompare(b));
      if (scrambled.join(' ') === rawParts.join(' ')) scrambled.reverse();
      finalQuiz.push({
        id: `fq_${finalQuiz.length}`,
        skill: 'syntax',
        questionType: 'sentence_order',
        difficultyTier: 'challenge',
        promptDe: 'Ordnen Sie die Wörter zu einem korrekten deutschen Satz aus dem Inhalt:',
        promptAr: 'رتّب الكلمات لتكوين الجملة الألمانية الصحيحة:',
        options: [],
        correctIndex: 0,
        orderedTokens: rawParts,
        scrambledTokens: scrambled,
        correctText: rawParts.join(' '),
        weaknessTag: 'grammar',
        explanationAr: `الترتيب الصحيح: ${rawParts.join(' ')}`,
      });
    }
  }

  if (expressionItems.length >= 2) {
    const expr = expressionItems[0];
    const dist = expressionItems.slice(1).map((e) => e.meaningAr);
    while (dist.length < 3) dist.push('تعبير غير مرتبط بالنص');
    const options = rotate([expr.meaningAr, ...dist.slice(0, 3)], 1);
    finalQuiz.push({
      id: `fq_${finalQuiz.length}`,
      skill: 'expressions',
      questionType: 'translate_de_ar',
      difficultyTier: 'core',
      promptDe: `Übersetzen Sie den Ausdruck: „${expr.expressionDe}“`,
      promptAr: `ما الترجمة الأدق للتعبير «${expr.expressionDe}»؟`,
      options,
      correctIndex: options.indexOf(expr.meaningAr),
      correctText: expr.meaningAr,
      sourceRef: expr.sourceRef,
      weaknessTag: 'expressions',
      explanationAr: expr.usageNoteAr,
    });
  }

  if (readingComprehension.length > 0) {
    const rc = readingComprehension[readingComprehension.length - 1];
    finalQuiz.push({
      id: `fq_${finalQuiz.length}`,
      skill: 'comprehension',
      questionType: rc.type === 'true_false' ? 'true_false' : 'mcq',
      difficultyTier: 'foundation',
      promptDe: rc.questionDe,
      promptAr: rc.questionAr,
      options: rc.options || ['Richtig', 'Falsch'],
      correctIndex: Math.max(0, (rc.options || ['Richtig', 'Falsch']).indexOf(rc.correctAnswer)),
      sourceRef: rc.sourceRef,
      weaknessTag: 'comprehension',
      explanationAr: rc.explanationAr,
    });
  }

  // Prioritize weak skills gently toward earlier practice without dropping foundation items
  if (weaknessSet.size > 0 && finalQuiz.length > 2) {
    finalQuiz.sort((a, b) => {
      const aMatch = weaknessSet.has(a.skill) || (a.weaknessTag && weaknessSet.has(a.weaknessTag)) ? 1 : 0;
      const bMatch = weaknessSet.has(b.skill) || (b.weaknessTag && weaknessSet.has(b.weaknessTag)) ? 1 : 0;
      return bMatch - aMatch;
    });
  }

  const summaryDe = (allSentences.slice(0, isSimplified ? 2 : 3).join(' ') || cleanTitle).slice(0, 750);
  const estimatedMinutes = Math.max(5, Math.min(25, Math.round(5 + cleanText.length / 750)));
  const weaknessListAr = Array.from(weaknessSet).slice(0, 3).join('، ');

  return {
    lessonId: `eng_${hash}`,
    sourceId: input.sourceId,
    contentType: input.contentType,
    difficulty: input.difficulty,
    provider: 'structured_fallback',
    aiStatus: 'offline_fallback',
    cached: false,
    createdAt: new Date().toISOString(),
    overview: {
      titleDe: cleanTitle,
      sourceName: input.sourceName,
      publisher: input.sourceName,
      sourceUrl: input.sourceUrl,
      topicAr: topic?.topicAr || 'الإعلام والأخبار الألمانية',
      topicEn: topic?.topicEn || 'German Media',
      cefrLevel: cefr,
      sourceCefrLevel: cefr,
      learnerTargetCefr: input.targetCefr || cefr,
      summaryDe,
      summaryAr: `ملخص موضوعي (${cefr}): يدور المحتوى حول ${topic?.topicAr || 'موضوع ألماني معاصر'}، مع ${vocabItems.length} مفردة بأدواتها و${grammarPoints.length} قاعدة نحوية من النص.`,
      learningObjectivesAr: [
        `فهم الفكرة المحورية حول ${topic?.topicAr || 'المحتوى'}.`,
        `إتقان ${vocabItems.length} مفردة أساسية بأدواتها وسياقها.`,
        `تطبيق ${grammarPoints.length} تراكيب نحوية واردة في النص.`,
      ],
      personalizationNoteAr: weaknessListAr
        ? `مكيّف لمستوى ${input.targetCefr || cefr} مع أولوية لتعزيز: ${weaknessListAr}.`
        : undefined,
      estimatedMinutes,
      audioAvailable: Boolean(input.audioUrl),
      audioUrl: input.audioUrl,
      videoId: input.videoId,
    },
    importantVocabulary: vocabItems,
    grammarInContext: grammarPoints,
    importantExpressions: expressionItems,
    sentenceAnalysisBank: sentenceBank,
    readingComprehension,
    listeningComprehension: {
      available: Boolean(input.audioUrl || input.videoId || excerpt),
      hasOriginalAudio: Boolean(input.audioUrl),
      hasOriginalVideo: Boolean(input.videoId),
      audioLabelAr: input.audioUrl
        ? `الصوت الأصلي متاح (${input.sourceName})`
        : input.videoId
        ? `الفيديو الأصلي متاح (${input.sourceName})`
        : 'متاح عبر النطق المساعد (Browser TTS de-DE)',
      transcriptExcerptDe: excerpt || cleanTitle,
      noteAr: input.audioUrl
        ? 'يمكنك تشغيل التسجيل الصوتي الأصلي للحلقة والنقر على مقاطع النص للانتقال إليها.'
        : input.videoId
        ? 'يمكنك تشغيل الفيديو الأصلي والنقر على المقاطع المؤقتة للانتقال مباشرة.'
        : 'يتاح الاستماع عبر نطق المتصفح المساعد (de-DE TTS).',
      questions: listeningQuestions,
    },
    writingPractice,
    finalQuiz,
  };
}

function guessRole(tok: string, isSentenceStart: boolean): string {
  const lower = tok.toLowerCase();
  if (isLikelyParticiple(tok)) return 'اسم مفعول';
  if (isLikelyNounToken(tok, isSentenceStart)) return 'اسم';
  if (/(?:en|ern)$/.test(lower) && lower.length >= 6) return 'فعل/مصدر';
  if (/(?:ig|lich|isch|bar|sam)$/.test(lower)) return 'صفة';
  return 'كلمة';
}

export function evaluateWritingLocally(params: {
  promptDe: string;
  userText: string;
  targetWords: string[];
  minWords: number;
}): WritingEvaluationResult {
  const userText = params.userText.trim();
  const words = userText.split(/\s+/).filter(Boolean);
  const sentences = userText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const usedTargets = params.targetWords.filter((w) =>
    new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w{0,4}\\b`, 'i').test(userText)
  );

  const meetsMinWords = words.length >= params.minWords;
  const sentenceCountOk = sentences.length >= 2;
  const startsCapitalized = /^[A-ZÄÖÜ]/.test(userText);
  const allSentencesCapitalized = sentences.every((s) => /^[A-ZÄÖÜ«„]/.test(s));
  const endsWithPunctuation = /[.!?]$/.test(userText);
  const longRunOn = sentences.some((s) => wordCount(s) > 35);

  const vocabScore = params.targetWords.length
    ? Math.round(100 * (usedTargets.length / params.targetWords.length))
    : 75;
  const spellingScore = allSentencesCapitalized && endsWithPunctuation ? 88 : startsCapitalized ? 68 : 45;
  const taskScore = meetsMinWords ? 92 : Math.round(92 * Math.max(0.2, words.length / Math.max(1, params.minWords)));
  const coherenceScore = sentenceCountOk && !longRunOn ? 84 : 58;
  const grammarScore = Math.round((spellingScore + coherenceScore) / 2);
  const cefrFitScore = Math.round((taskScore + vocabScore) / 2);

  const score = Math.max(
    0,
    Math.min(100, Math.round((vocabScore + spellingScore + taskScore + coherenceScore + grammarScore + cefrFitScore) / 6))
  );

  const correctedGerman = userText
    .split(/(?<=[.!?])\s+/)
    .map((s) => (s.trim() ? s.trim().charAt(0).toUpperCase() + s.trim().slice(1) : s))
    .join(' ')
    .concat(endsWithPunctuation ? '' : '.');

  const strengthsAr: string[] = [];
  if (meetsMinWords) strengthsAr.push(`الطول مناسب: ${words.length} كلمة (الهدف ~${params.minWords}).`);
  if (usedTargets.length) strengthsAr.push(`وظّفت ${usedTargets.length} من مفردات الدرس: ${usedTargets.join('، ')}.`);
  if (sentenceCountOk) strengthsAr.push(`بنية النص تحتوي على ${sentences.length} جمل واضحة.`);
  if (allSentencesCapitalized) strengthsAr.push('بدء كل جملة بحرف كبير (Großschreibung) سليم.');
  if (!strengthsAr.length) strengthsAr.push('محاولة جيدة لتطبيق الكتابة الألمانية عملياً.');

  const grammarNotesAr: string[] = [];
  if (!allSentencesCapitalized) grammarNotesAr.push('ابدأ كل جملة ألمانية وكل اسم (Nomen) بحرف كبير.');
  if (!endsWithPunctuation) grammarNotesAr.push('أنهِ النص بعلامة ترقيم (نقطة أو علامة استفهام).');
  if (longRunOn) grammarNotesAr.push('توجد جملة طويلة جداً؛ قسّمها إلى جملتين لتجنب أخطاء موضع الفعل.');
  const unused = params.targetWords.filter((w) => !usedTargets.includes(w));
  if (unused.length) grammarNotesAr.push(`جرّب إدخال الكلمات المتبقية: ${unused.join('، ')}.`);

  return {
    scorePct: score,
    correctedGerman,
    feedbackAr: `تقييم آلي حتمي (دون اتصال Gemini): ${words.length} كلمة في ${sentences.length} جمل، مع استخدام ${usedTargets.length}/${params.targetWords.length} من مفردات الدرس.`,
    strengthsAr,
    grammarNotesAr,
    vocabularyTipAr: unused.length
      ? `استخدم «${unused[0]}» داخل جملة سبب أو رأي مثل: „Meiner Meinung nach ist ${unused[0]} wichtig, weil …“.`
      : 'ممتاز في توظيف المفردات — طوّر التنوع النحوي باستخدام جمل ثانوية (weil / obwohl).',
    rubric: {
      grammar: grammarScore,
      vocabulary: vocabScore,
      spelling: spellingScore,
      coherence: coherenceScore,
      taskCompletion: taskScore,
      cefrFit: cefrFitScore,
    },
    provider: 'heuristic',
  };
}
