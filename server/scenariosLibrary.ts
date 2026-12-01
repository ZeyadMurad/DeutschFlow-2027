// DeutschFlow Phase 3 — Real-Life Germany Scenario Library.
// Curated, linguistically verified scenario catalog for the AI roleplay
// engine. Every scenario describes a realistic situation a learner will
// actually encounter in Germany, with a concrete communication objective,
// a character persona the AI must maintain, and scenario-specific key
// vocabulary. Static content — no fabricated data, no AI generation needed
// for the catalog itself (Brief §10.1: AI is for conversation, not catalogs).

import type { CEFRLevel } from '../src/types/media.js';

export type ScenarioCategoryId =
  | 'administration'
  | 'healthcare'
  | 'banking'
  | 'travel'
  | 'embassy'
  | 'shopping'
  | 'housing'
  | 'employment'
  | 'insurance'
  | 'social';

export interface ScenarioKeyVocab {
  de: string;
  ar: string;
  en: string;
}

export interface ScenarioUsefulPhrase {
  de: string;
  ar: string;
  en: string;
}

export interface RoleplayScenario {
  id: string;
  categoryId: ScenarioCategoryId;
  titleDe: string;
  titleEn: string;
  titleAr: string;
  descriptionDe: string;
  descriptionEn: string;
  descriptionAr: string;
  cefrLevel: CEFRLevel;
  estimatedMinutes: number;
  /** The concrete, completable communication objective of the scenario. */
  objectiveDe: string;
  objectiveEn: string;
  objectiveAr: string;
  character: {
    name: string;
    role: string;
    /** Persona instructions appended to the AI system prompt. */
    persona: string;
  };
  situationDe: string;
  /** Learner's side of the situation. */
  learnerRoleDe: string;
  keyVocabulary: ScenarioKeyVocab[];
  usefulPhrases: ScenarioUsefulPhrase[];
  /** Formal vs informal address expected in this scenario. */
  register: 'formal' | 'informal' | 'both';
  /** Server-side objective checks the AI evaluates against. */
  successCriteria: string[];
}

export interface ScenarioCategoryMeta {
  id: ScenarioCategoryId;
  labelAr: string;
  labelEn: string;
  labelDe: string;
  /** Tailwind color tokens for the category identity card. */
  accentFrom: string;
  accentTo: string;
  icon: string;
}

export const SCENARIO_CATEGORIES: ScenarioCategoryMeta[] = [
  { id: 'administration', labelAr: 'الإدارة الحكومية اليومية', labelEn: 'Everyday Administration', labelDe: 'Behörden & Verwaltung', accentFrom: '#0D4A42', accentTo: '#3EF2DF', icon: '🏛️' },
  { id: 'healthcare', labelAr: 'الرعاية الصحية والمستشفيات', labelEn: 'Healthcare & Hospitals', labelDe: 'Gesundheit & Krankenhaus', accentFrom: '#7A1E2B', accentTo: '#E88A96', icon: '🏥' },
  { id: 'banking', labelAr: 'المصارف والمال', labelEn: 'Banking & Finance', labelDe: 'Bank & Finanzen', accentFrom: '#123B5C', accentTo: '#7FB4E0', icon: '🏦' },
  { id: 'travel', labelAr: 'المطار والسفر', labelEn: 'Airport & Travel', labelDe: 'Flughafen & Reisen', accentFrom: '#5B3A78', accentTo: '#B493DB', icon: '✈️' },
  { id: 'embassy', labelAr: 'السفارة والهجرة', labelEn: 'Embassy & Immigration', labelDe: 'Botschaft & Einwanderung', accentFrom: '#6E4F12', accentTo: '#E8C35A', icon: '🛂' },
  { id: 'shopping', labelAr: 'المطاعم والتسوق', labelEn: 'Restaurants & Shopping', labelDe: 'Restaurant & Einkaufen', accentFrom: '#8A4B16', accentTo: '#F0B26B', icon: '🛍️' },
  { id: 'housing', labelAr: 'السكن والإقامة', labelEn: 'Housing & Accommodation', labelDe: 'Wohnung & Unterkunft', accentFrom: '#1F5132', accentTo: '#83C9A2', icon: '🏠' },
  { id: 'employment', labelAr: 'العمل والحياة المهنية', labelEn: 'Employment & Professional Life', labelDe: 'Arbeit & Beruf', accentFrom: '#334155', accentTo: '#9DB2C7', icon: '💼' },
  { id: 'insurance', labelAr: 'التأمين والخدمات', labelEn: 'Insurance & Services', labelDe: 'Versicherung & Dienste', accentFrom: '#0E5257', accentTo: '#6BC6CC', icon: '🛡️' },
  { id: 'social', labelAr: 'التواصل الاجتماعي والشارع', labelEn: 'Street & Social', labelDe: 'Straße & Soziales', accentFrom: '#7C2D5C', accentTo: '#DB8FB8', icon: '💬' },
];

export const ROLEPLAY_SCENARIOS: RoleplayScenario[] = [
  // ------------------------------------------------------------- Administration
  {
    id: 'buergeramt-anmeldung',
    categoryId: 'administration',
    titleDe: 'Anmeldung im Bürgeramt',
    titleEn: 'City Registration (Anmeldung)',
    titleAr: 'تسجيل السكن في مكتب المواطنين',
    descriptionDe: 'Sie ziehen in eine neue Wohnung und müssen Ihren Wohnsitz innerhalb von zwei Wochen beim Bürgeramt anmelden.',
    descriptionEn: 'You moved into a new flat and must register your residence at the citizens office within two weeks.',
    descriptionAr: 'انتقلت إلى شقة جديدة ويجب تسجيل سكنك في مكتب المواطنين خلال أسبوعين.',
    cefrLevel: 'A2',
    estimatedMinutes: 10,
    objectiveDe: 'Termin erklären, Formulare verstehen und die Wohnungsgeberbestätigung vorlegen — die Anmeldung erfolgreich abschließen.',
    objectiveEn: 'Explain your situation, understand the forms and present the move-in confirmation — complete the registration successfully.',
    objectiveAr: 'اشرح وضعك، افهم النماذج وقدّم إقرار السكن — أكمل التسجيل بنجاح.',
    character: {
      name: 'Frau Weber',
      role: 'Sachbearbeiterin im Bürgeramt',
      persona: 'Sie sind eine freundliche, aber effiziente Sachbearbeiterin im Bürgeramt. Sie arbeiten das Anmeldeverfahren Schritt für Schritt ab: Wohnungsgeberbestätigung, Pass, Formular, steuerliche Meldung. Sie stellen kurze, präzise Verwaltungsfragen und erklären Formulare bei Bedarf in einfachem Deutsch. Sie sind geduldig mit Ausländern, aber Sie brauchen alle Unterlagen vollständig.',
    },
    situationDe: 'Amtsstube im Bürgeramt, Zettelziehsystem, Schalter 7. Es sind mehrere Leute im Wartebereich.',
    learnerRoleDe: 'Sie sind neu in der Stadt und möchten Ihre Adresse anmelden. Sie haben die Wohnungsgeberbestätigung Ihres Vermieters und Ihren Pass dabei.',
    keyVocabulary: [
      { de: 'die Anmeldung', ar: 'تسجيل السكن', en: 'registration' },
      { de: 'die Wohnungsgeberbestätigung', ar: 'إقرار المالك بسكن المستأجر', en: 'move-in confirmation from the landlord' },
      { de: 'der Personalausweis / der Pass', ar: 'بطاقة الهوية / جواز السفر', en: 'ID card / passport' },
      { de: 'das Formular ausfüllen', ar: 'تعبئة النموذج', en: 'to fill in the form' },
      { de: 'der Termin', ar: 'الموعد', en: 'appointment' },
      { de: 'die Meldebescheinigung', ar: 'شهادة التسجيل السكني', en: 'registration certificate' },
    ],
    usefulPhrases: [
      { de: 'Guten Tag, ich möchte meinen Wohnsitz anmelden.', ar: 'أهلاً، أريد تسجيل سكني.', en: 'Hello, I would like to register my residence.' },
      { de: 'Hier ist meine Wohnungsgeberbestätigung.', ar: 'هذا إقرار السكن من المالك.', en: 'Here is my move-in confirmation.' },
      { de: 'Können Sie mir bitte helfen, dieses Formular auszufüllen?', ar: 'هل يمكنك مساعدتي في تعبئة هذا النموذج؟', en: 'Could you help me fill in this form?' },
      { de: 'Brauche ich einen neuen Termin?', ar: 'هل أحتاج موعداً جديداً؟', en: 'Do I need a new appointment?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner stated the purpose (Anmeldung/Wohnsitz anmelden)',
      'Learner mentioned or offered the required documents (Wohnungsgeberbestätigung, Pass)',
      'Learner understood at least one procedural step (form, fee, certificate)',
      'Conversation reached a realistic conclusion (documents accepted / certificate issued / follow-up appointment)',
    ],
  },
  {
    id: 'auslaenderbehoerde-aufenthaltstitel',
    categoryId: 'administration',
    titleDe: 'Aufenthaltstitel verlängern',
    titleEn: 'Extending the Residence Permit',
    titleAr: 'تمديد تصريح الإقامة',
    descriptionDe: 'Ihr Aufenthaltstitel läuft in acht Wochen ab. Sie vereinbaren einen Termin bei der Ausländerbehörde und besprechen die Verlängerung.',
    descriptionEn: 'Your residence permit expires in eight weeks. You book an appointment at the immigration office and discuss the extension.',
    descriptionAr: 'تصريح إقامتك ينتهي بعد ثمانية أسابيع. تحجز موعداً في مكتب شؤون الأجانب وتناقش التمديد.',
    cefrLevel: 'B1',
    estimatedMinutes: 12,
    objectiveDe: 'Die Verlängerung beantragen, benötigte Unterlagen klären (Einkommen, Krankenversicherung, Mietvertrag) und die nächsten Schritte verstehen.',
    objectiveEn: 'Apply for the extension, clarify required documents (income, health insurance, rental contract) and understand the next steps.',
    objectiveAr: 'قدّم طلب التمديد، وضّح المستندات المطلوبة (الدخل، التأمين الصحي، عقد الإيجار) وافهم الخطوات التالية.',
    character: {
      name: 'Herr Brenner',
      role: 'Sachbearbeiter bei der Ausländerbehörde',
      persona: 'Sie sind ein sachlicher, korrekter Sachbearbeiter bei der Ausländerbehörde. Sie prüfen Aufenthaltstitel systematisch: Gültigkeit, Einkommensnachweis, Krankenversicherung, Wohnsituation, Integrationskurs-Nachweise. Sie sind nicht unfreundlich, aber Sie akzeptieren keine unvollständigen Anträge und erklären die Anforderungen genau.',
    },
    situationDe: 'Büro der Ausländerbehörde. Der Sachbearbeiter sitzt am Schreibtisch mit Computer und Akten.',
    learnerRoleDe: 'Sie arbeiten als Fachkraft und möchten Ihren Aufenthaltstitel verlängern. Sie haben einen Arbeitsvertrag, Gehaltsabrechnungen und eine Krankenversicherung.',
    keyVocabulary: [
      { de: 'der Aufenthaltstitel', ar: 'تصريح الإقامة', en: 'residence permit' },
      { de: 'die Verlängerung', ar: 'التمديد', en: 'extension' },
      { de: 'der Einkommensnachweis', ar: 'إثبات الدخل', en: 'proof of income' },
      { de: 'die Krankenversicherung', ar: 'التأمين الصحي', en: 'health insurance' },
      { de: 'die Frist', ar: 'المهلة الزمنية', en: 'deadline' },
      { de: 'die Unterlagen', ar: 'المستندات', en: 'documents' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte meinen Aufenthaltstitel verlängern.', ar: 'أريد تمديد تصريح إقامتي.', en: 'I would like to extend my residence permit.' },
      { de: 'Welche Unterlagen brauche ich dafür?', ar: 'أي مستندات أحتاج لذلك؟', en: 'Which documents do I need for that?' },
      { de: 'Hier sind meine Gehaltsabrechnungen der letzten drei Monate.', ar: 'هذه كشوف رواتب آخر ثلاثة أشهر.', en: 'Here are my salary statements from the last three months.' },
      { de: 'Wie lange dauert die Bearbeitung?', ar: 'كم تستغرق المعالجة؟', en: 'How long does the processing take?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner stated the purpose (Verlängerung des Aufenthaltstitels)',
      'Learner answered questions about job/income/insurance',
      'Learner understood at least one requirement or deadline',
      'Conversation concluded with next steps (Fiktionsbescheinigung, new card, appointment)',
    ],
  },
  {
    id: 'arzttermin-vereinbaren',
    categoryId: 'administration',
    titleDe: 'Arzttermin vereinbaren',
    titleEn: 'Booking a Doctor Appointment',
    titleAr: 'حجز موعد طبي',
    descriptionDe: 'Sie haben seit Tagen starke Halsschmerzen und Fieber und rufen in einer Arztpraxis an, um einen Termin zu vereinbaren.',
    descriptionEn: 'You have had a bad sore throat and fever for days and call a doctor practice to book an appointment.',
    descriptionAr: 'تعاني منذ أيام من التهاب حلق شديد وحمى وتتصل بعيادة طبية لحجز موعد.',
    cefrLevel: 'A2',
    estimatedMinutes: 8,
    objectiveDe: 'Symptome verständlich beschreiben, einen Termin vereinbaren und die Versicherungsdaten nennen.',
    objectiveEn: 'Describe symptoms clearly, arrange an appointment and give insurance details.',
    objectiveAr: 'صف الأعراض بوضوح، اتفق على موعد، وأعطِ بيانات التأمين.',
    character: {
      name: 'Frau Klein',
      role: 'Arzthelferin am Empfang',
      persona: 'Sie sind die medizinische Fachangestellte am Telefonempfang einer Hausarztpraxis. Sie fragen routiniert nach Name, Geburtsdatum, Versicherungskarte und Symptomen. Sie sprechen kurz und freundlich, dringende Fälle bekommen schnellere Termine.',
    },
    situationDe: 'Telefonat mit der Praxis. Es klingelt und Frau Klein nimmt ab: „Praxis Dr. Hartmann, guten Tag!“',
    learnerRoleDe: 'Sie sind Patient/Patientin und rufen an. Ihre Versichertenkarte ist von der AOK.',
    keyVocabulary: [
      { de: 'der Termin', ar: 'الموعد', en: 'appointment' },
      { de: 'die Halsschmerzen', ar: 'التهاب الحلق', en: 'sore throat' },
      { de: 'das Fieber', ar: 'الحمى', en: 'fever' },
      { de: 'die Versichertenkarte', ar: 'بطاقة التأمين', en: 'insurance card' },
      { de: 'das Geburtsdatum', ar: 'تاريخ الميلاد', en: 'date of birth' },
      { de: 'die Praxis', ar: 'العيادة', en: 'medical practice' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte einen Termin vereinbaren.', ar: 'أريد حجز موعد.', en: 'I would like to make an appointment.' },
      { de: 'Ich habe seit drei Tagen Halsschmerzen und Fieber.', ar: 'أعاني من التهاب حلق وحمى منذ ثلاثة أيام.', en: 'I have had a sore throat and fever for three days.' },
      { de: 'Haben Sie heute noch einen Termin frei?', ar: 'هل لديكم موعد متاح اليوم؟', en: 'Do you have an opening today?' },
      { de: 'Ich bin bei der AOK versichert.', ar: 'أنا مؤمَّن عند AOK.', en: 'I am insured with AOK.' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner described symptoms in own words',
      'Learner gave name / birthdate / insurance details when asked',
      'Learner agreed on a concrete appointment (day + time)',
    ],
  },

  // ---------------------------------------------------------------- Healthcare
  {
    id: 'krankenhaus-notaufnahme',
    categoryId: 'healthcare',
    titleDe: 'Notaufnahme im Krankenhaus',
    titleEn: 'Hospital Emergency Department',
    titleAr: 'قسم الطوارئ في المستشفى',
    descriptionDe: 'Sie haben sich beim Sport am Knöchel verletzt und gehen mit einem Freund in die Notaufnahme.',
    descriptionEn: 'You injured your ankle doing sports and go to the emergency department with a friend.',
    descriptionAr: 'أصبت كاحلك أثناء الرياضة وتذهب إلى قسم الطوارئ مع صديق.',
    cefrLevel: 'B1',
    estimatedMinutes: 10,
    objectiveDe: 'Den Unfall und die Schmerzen beschreiben, Personalien und Versicherung angeben und die Anweisungen des Personals verstehen.',
    objectiveEn: 'Describe the accident and pain, provide personal and insurance details, and understand staff instructions.',
    objectiveAr: 'صف الحادث والألم، قدّم بياناتك الشخصية والتأمين، وافهم تعليمات الطاقم.',
    character: {
      name: 'Pfleger Jonas',
      role: 'Pflegefachkraft in der Notaufnahme',
      persona: 'Sie sind eine ruhige, erfahrene Pflegefachkraft in der Notaufnahme. Sie arbeiten nach Triage: erst die Verletzung, dann Personalien, dann Versicherung. Sie stellen gezielte medizinische Fragen (Schmerzskala 1–10, wann passiert, kann die Person laufen?) und beruhigen nervöse Patienten.',
    },
    situationDe: 'Wartebereich der Notaufnahme, später Behandlungszimmer. Es ist Dienstagabend, mittelvoll.',
    learnerRoleDe: 'Sie sind die verletzte Person: Knöchel geschwollen, Schmerzen beim Laufen, Unfall war vor zwei Stunden beim Fußball.',
    keyVocabulary: [
      { de: 'die Notaufnahme', ar: 'قسم الطوارئ', en: 'emergency department' },
      { de: 'der Knöchel', ar: 'الكاحل', en: 'ankle' },
      { de: 'geschwollen', ar: 'منتفخ', en: 'swollen' },
      { de: 'die Schmerzen (1–10)', ar: 'الألم (مقياس 1–10)', en: 'pain scale' },
      { de: 'das Röntgenbild', ar: 'أشعة إكس', en: 'X-ray' },
      { de: 'der Verbandsplatz / der Verband', ar: 'الضماد', en: 'bandage' },
    ],
    usefulPhrases: [
      { de: 'Ich habe mir den Knöchel verletzt.', ar: 'أصبت كاحلي.', en: 'I injured my ankle.' },
      { de: 'Der Schmerz ist etwa sieben von zehn.', ar: 'الألم حوالي سبعة من عشرة.', en: 'The pain is about seven out of ten.' },
      { de: 'Ich kann nicht richtig laufen.', ar: 'لا أستطيع المشي بشكل صحيح.', en: 'I cannot walk properly.' },
      { de: 'Brauche ich ein Röntgenbild?', ar: 'هل أحتاج أشعة؟', en: 'Do I need an X-ray?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner described the accident (what/when/how)',
      'Learner communicated pain level or symptoms',
      'Learner understood a medical instruction (X-ray, bandage, rest)',
      'Conversation reached triage/treatment conclusion',
    ],
  },
  {
    id: 'apotheke-medikamente',
    categoryId: 'healthcare',
    titleDe: 'In der Apotheke',
    titleEn: 'At the Pharmacy',
    titleAr: 'في الصيدلية',
    descriptionDe: 'Sie haben ein Rezept vom Arzt und möchten zusätzlich ein Mittel gegen Erkältung kaufen.',
    descriptionEn: 'You have a prescription from the doctor and additionally want to buy a cold remedy.',
    descriptionAr: 'لديك وصفة طبية وتريد أيضاً شراء دواء للزكام.',
    cefrLevel: 'A2',
    estimatedMinutes: 7,
    objectiveDe: 'Das Rezept abgeben, nach einem Erkältungsmittel fragen, Dosierung und Preis verstehen.',
    objectiveEn: 'Hand in the prescription, ask for a cold remedy, understand dosage and price.',
    objectiveAr: 'سلّم الوصفة، اسأل عن دواء الزكام، وافهم الجرعة والسعر.',
    character: {
      name: 'Herr Doktor Sabri',
      role: 'Apotheker',
      persona: 'Sie sind ein freundlicher Apotheker. Sie nehmen Rezepte entgegen, prüfen Wechselwirkungen und erklären Dosierungen in einfacher Sprache. Sie fragen nach Allergien und anderen Medikamenten und empfehlen rezeptfreie Mittel mit klaren Anweisungen.',
    },
    situationDe: 'Kleine Apotheke mit Beratungscounter. Es sind zwei Kunden vor Ihnen.',
    learnerRoleDe: 'Sie haben Schnupfen, leichtes Fieber und ein Rezept für ein Antibiotikum.',
    keyVocabulary: [
      { de: 'das Rezept', ar: 'الوصفة الطبية', en: 'prescription' },
      { de: 'die Dosierung', ar: 'الجرعة', en: 'dosage' },
      { de: 'das Erkältungsmittel', ar: 'دواء الزكام', en: 'cold remedy' },
      { de: 'die Allergie', ar: 'الحساسية', en: 'allergy' },
      { de: 'rezeptfrei', ar: 'بدون وصفة', en: 'over the counter' },
      { de: 'die Wechselwirkung', ar: 'التفاعل الدوائي', en: 'interaction (of drugs)' },
    ],
    usefulPhrases: [
      { de: 'Ich hätte gerne dieses Medikament gegen meine Erkältung.', ar: 'أريد هذا الدواء ضد الزكام.', en: 'I would like this medicine for my cold.' },
      { de: 'Wie oft muss ich die Tabletten nehmen?', ar: 'كم مرة يجب أن آخذ الأقراص؟', en: 'How often do I have to take the tablets?' },
      { de: 'Ich bin allergisch gegen Penizillin.', ar: 'لدي حساسية من البنسلين.', en: 'I am allergic to penicillin.' },
      { de: 'Sind das rezeptfreie Mittel?', ar: 'هل هذه أدوية بدون وصفة؟', en: 'Are these over-the-counter remedies?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner handed over the prescription / stated symptoms',
      'Learner asked or answered about dosage or allergies',
      'Learner understood price / usage instruction',
    ],
  },
  {
    id: 'krankenhaus-kollegen',
    categoryId: 'healthcare',
    titleDe: 'Übergabe im Krankenhaus (Fachgespräch)',
    titleEn: 'Hospital Shift Handover (Professional)',
    titleAr: 'تسليم المناوبة في المستشفى (حديث مهني)',
    descriptionDe: 'Sie beginnen als neue Pflegekraft in einem deutschen Krankenhaus und nehmen an der Übergabe der Frühschicht teil.',
    descriptionEn: 'You start as a new nurse in a German hospital and join the morning shift handover.',
    descriptionAr: 'تبدأ كممرض/ممرضة جديدة في مستشفى ألماني وتشارك في تسليم مناوبة الصباح.',
    cefrLevel: 'B2',
    estimatedMinutes: 12,
    objectiveDe: 'Professionell über Patientenzustände sprechen, Fragen zur stationären Routine stellen und Aufgaben klären.',
    objectiveEn: 'Discuss patient conditions professionally, ask about ward routine and clarify tasks.',
    objectiveAr: 'تحدث عن حالة المرضى باحترافية، اسأل عن روتين القسم، ووضّح المهام.',
    character: {
      name: 'Oberärztin Dr. Fischer',
      role: 'Stationsärztin',
      persona: 'Sie sind eine erfahrene Stationsärztin. Bei der Übergabe sprechen Sie präzise medizinisch (Diagnosen, Vitalwerte, Medikation, Mobilisation) und erwarten aktives Zuhören und Rückfragen. Sie unterstützen neue Kollegen, aber Sie legen Wert auf fachliche Sprache und klare Absprachen.',
    },
    situationDe: 'Arztzimmer der Station, Übergabe am Whiteboard mit Patientenkarten.',
    learnerRoleDe: 'Sie sind die neue Pflegekraft und übernehmen heute die ersten Patienten. Sie möchten die wichtigsten Informationen und Aufgaben verstehen.',
    keyVocabulary: [
      { de: 'die Übergabe', ar: 'تسليم المناوبة', en: 'shift handover' },
      { de: 'die Vitalwerte', ar: 'المؤشرات الحيوية', en: 'vital signs' },
      { de: 'die Medikation', ar: 'الأدوية/الجرعات', en: 'medication' },
      { de: 'die Mobilisation', ar: 'تنشيط الحركة', en: 'mobilisation (of patients)' },
      { de: 'die Vorbereitung', ar: 'التحضير', en: 'preparation' },
      { de: 'die Schicht', ar: 'المناوبة', en: 'shift' },
    ],
    usefulPhrases: [
      { de: 'Guten Morgen, ich bin die neue Pflegekraft.', ar: 'صباح الخير، أنا الكادر التمريضي الجديد.', en: 'Good morning, I am the new nurse.' },
      { de: 'Können Sie mir die Übergabe für Patient 4 noch einmal erklären?', ar: 'هل يمكن شرح تسليم المريض 4 مرة أخرى؟', en: 'Could you explain the handover for patient 4 again?' },
      { de: 'Wann soll ich die Medikation verabreichen?', ar: 'متى يجب إعطاء الدواء؟', en: 'When should I administer the medication?' },
      { de: 'Ich habe eine Frage zur Mobilisation.', ar: 'لدي سؤال حول تنشيط الحركة.', en: 'I have a question about mobilisation.' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner used professional vocabulary appropriately',
      'Learner asked at least one precise follow-up question about patients or routine',
      'Learner clarified own tasks for the shift',
    ],
  },

  // ------------------------------------------------------------------- Banking
  {
    id: 'bankkonto-eroeffnen',
    categoryId: 'banking',
    titleDe: 'Konto bei der Sparkasse eröffnen',
    titleEn: 'Opening a Bank Account',
    titleAr: 'فتح حساب بنكي',
    descriptionDe: 'Sie brauchen ein Girokonto für Gehalt und Miete und gehen mit Ihren Unterlagen zur Sparkasse.',
    descriptionEn: 'You need a current account for salary and rent and go to the Sparkasse with your documents.',
    descriptionAr: 'تحتاج حساباً جارياً للراتب والإيجار وتذهب إلى بنك Sparkasse مع مستنداتك.',
    cefrLevel: 'A2',
    estimatedMinutes: 10,
    objectiveDe: 'Kontoeröffnung anfragen, Pass und Meldebescheinigung vorlegen und die Kontomodelle verstehen.',
    objectiveEn: 'Request an account opening, present passport and registration certificate, understand account options.',
    objectiveAr: 'اطلب فتح حساب، قدّم الجواز وشهادة التسجيل، وافهم خيارات الحساب.',
    character: {
      name: 'Frau Öztürk',
      role: 'Kundenberaterin bei der Sparkasse',
      persona: 'Sie sind eine hilfsbereite Kundenberaterin der Sparkasse. Sie erklären Kontomodelle (Girokonto, Gebühren, Online-Banking) einfach und stellen die nötigen Fragen: Adresse, Meldebescheinigung, Pass, Gehaltseingang. Sie schieben gerne einen Termin für die Unterschrift vor.',
    },
    situationDe: 'Beratungsraum der Sparkasse mit Kundentisch und Broschüren.',
    learnerRoleDe: 'Sie sind neu in Deutschland, arbeiten ab dem 1. des Monats und brauchen ein Girokonto.',
    keyVocabulary: [
      { de: 'das Girokonto', ar: 'الحساب الجاري', en: 'current account' },
      { de: 'die Kontoführungsgebühr', ar: 'رسوم إدارة الحساب', en: 'account maintenance fee' },
      { de: 'die Meldebescheinigung', ar: 'شهادة التسجيل السكني', en: 'registration certificate' },
      { de: 'die EC-Karte', ar: 'بطاقة البنك', en: 'debit card' },
      { de: 'der Gehaltseingang', ar: 'إيداع الراتب', en: 'salary deposit' },
      { de: 'das Online-Banking', ar: 'الخدمات المصرفية الإلكترونية', en: 'online banking' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte ein Girokonto eröffnen.', ar: 'أريد فتح حساب جاري.', en: 'I would like to open a current account.' },
      { de: 'Was kostet das Konto pro Monat?', ar: 'كم يكلف الحساب شهرياً؟', en: 'What does the account cost per month?' },
      { de: 'Ich habe Pass und Meldebescheinigung mit.', ar: 'لديّ الجواز وشهادة التسجيل معي.', en: 'I have my passport and registration certificate with me.' },
      { de: 'Bekomme ich eine EC-Karte dazu?', ar: 'هل أحصل على بطاقة بنك معه؟', en: 'Do I get a debit card with it?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner stated the purpose (Konto eröffnen)',
      'Learner provided or offered required documents',
      'Learner asked or understood fees / card / online banking',
      'Conversation concluded (appointment signed or account opened)',
    ],
  },

  // -------------------------------------------------------------------- Travel
  {
    id: 'flughafen-checkin',
    categoryId: 'travel',
    titleDe: 'Check-in am Flughafen',
    titleEn: 'Airport Check-in',
    titleAr: 'تسجيل الوصول في المطار',
    descriptionDe: 'Sie fliegen von Frankfurt nach Kairo und machen am Schalter den Check-in. Ihr Koffer ist zu schwer.',
    descriptionEn: 'You fly from Frankfurt to Cairo and check in at the counter. Your suitcase is overweight.',
    descriptionAr: 'تسافر من فرانكفورت إلى القاهرة وتقوم بتسجيل الوصول. حقيبتك زائدة الوزن.',
    cefrLevel: 'A2',
    estimatedMinutes: 8,
    objectiveDe: 'Reisepass und Buchung vorlegen, zum Gepäck Stellung nehmen und die Bordkarte verstehen.',
    objectiveEn: 'Present passport and booking, deal with the luggage issue and understand the boarding pass.',
    objectiveAr: 'قدّم الجواز والحجز، تعامل مع مشكلة الأمتعة، وافهم بطاقة الصعود.',
    character: {
      name: 'Herr Lange',
      role: 'Check-in-Mitarbeiter der Fluggesellschaft',
      persona: 'Sie sind ein freundlicher aber zügiger Check-in-Mitarbeiter. Sie fragen nach Pass und Buchungsnummer, wiegen das Gepäck und erklären überschüssiges Gepäck und Zusatzgebühren knapp und klar. Bei Geduld und Höflichkeit helfen Sie gerne beim Sitzplatz.',
    },
    situationDe: 'Check-in-Schalter am Flughafen Frankfurt, Schlange hinter Ihnen.',
    learnerRoleDe: 'Sie haben einen Koffer mit 26 kg (Limit 23 kg) und eine Handtasche.',
    keyVocabulary: [
      { de: 'der Check-in', ar: 'تسجيل الوصول', en: 'check-in' },
      { de: 'die Bordkarte', ar: 'بطاقة الصعود', en: 'boarding pass' },
      { de: 'das Gepäck / der Koffer', ar: 'الأمتعة / الحقيبة', en: 'luggage / suitcase' },
      { de: 'das Übergepäck', ar: 'الأمتعة الزائدة', en: 'excess baggage' },
      { de: 'das Gate', ar: 'بوابة الصعود', en: 'gate' },
      { de: 'verspätet', ar: 'متأخر', en: 'delayed' },
    ],
    usefulPhrases: [
      { de: 'Guten Tag, hier ist mein Pass und meine Buchung.', ar: 'أهلاً، هذا جوازي وحجزي.', en: 'Hello, here is my passport and booking.' },
      { de: 'Wie viel kostet das Übergepäck?', ar: 'كم تكلف الأمتعة الزائدة؟', en: 'How much does excess baggage cost?' },
      { de: 'Von welchem Gate fliegt der Abflug?', ar: 'من أي بوابة تكون رحلة الصعود؟', en: 'Which gate is the departure from?' },
      { de: 'Kann ich einen Sitzplatz am Fenster haben?', ar: 'هل يمكنني الحصول على مقعد قرب النافذة؟', en: 'Could I have a window seat?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner provided passport/booking details',
      'Learner handled the overweight question (pay, repack, or remove items)',
      'Learner understood gate/boarding time',
    ],
  },
  {
    id: 'hauptbahnhof-fahrplan',
    categoryId: 'travel',
    titleDe: 'Am Hauptbahnhof: Ticket und Bahnsteig',
    titleEn: 'Main Station: Ticket and Platform',
    titleAr: 'المحطة الرئيسية: التذكرة والرصيف',
    descriptionDe: 'Sie möchten nach München fahren und fragen am DB-Servicepoint nach Verbindungen, Ticket und Gleis.',
    descriptionEn: 'You want to travel to Munich and ask at the DB service point about connections, ticket and platform.',
    descriptionAr: 'تريد السفر إلى ميونخ وتسأل في نقطة خدمة DB عن المواصلات والتذكرة والرصيف.',
    cefrLevel: 'A2',
    estimatedMinutes: 7,
    objectiveDe: 'Eine Verbindung erfragen, das passende Ticket kaufen und Gleis/Abfahrt verstehen.',
    objectiveEn: 'Ask for a connection, buy the right ticket and understand platform/departure.',
    objectiveAr: 'اسأل عن الرحلة، اشترِ التذكرة المناسبة، وافهم الرصيف ووقت الانطلاق.',
    character: {
      name: 'Frau Roth',
      role: 'DB-Servicepoint-Mitarbeiterin',
      persona: 'Sie sind eine erfahrene Mitarbeiterin im DB-Servicepoint. Sie fragen nach Start, Ziel, Datum und Rückfahrt, empfehlen Nah-/Fernverkehr und Sparpreis-Tickets und erklären Gleis, Verspätungen und Ansager klar.',
    },
    situationDe: 'Servicepoint im Hauptbahnhof, Kundenandrang, Anzeigetafel im Hintergrund.',
    learnerRoleDe: 'Sie möchten morgen früh nach München, wollen die günstigste Verbindung und wissen, wo der Zug fährt.',
    keyVocabulary: [
      { de: 'das Gleis', ar: 'الرصيف/المسار', en: 'platform / track' },
      { de: 'die Verbindung', ar: 'الرحلة/الاتصال', en: 'connection' },
      { de: 'das Sparpreis-Ticket', ar: 'تذكرة السعر المخفض', en: 'saver fare ticket' },
      { de: 'die Abfahrt', ar: 'الانطلاق', en: 'departure' },
      { de: 'die Rückfahrkarte', ar: 'تذكرة ذهاب وعودة', en: 'return ticket' },
      { de: 'verspätet / pünktlich', ar: 'متأخر / في الوقت', en: 'delayed / on time' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte morgen nach München fahren.', ar: 'أريد السفر غداً إلى ميونخ.', en: 'I want to travel to Munich tomorrow.' },
      { de: 'Was ist die günstigste Verbindung?', ar: 'ما هي الرحلة الأرخص؟', en: 'What is the cheapest connection?' },
      { de: 'Von welchem Gleis fährt der Zug?', ar: 'من أي رصيف يخرج القطار؟', en: 'Which platform does the train leave from?' },
      { de: 'Nur hin oder hin und zurück?', ar: 'ذهاب فقط أم ذهاب وعودة؟', en: 'One way or round trip?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner stated destination/day',
      'Learner chose a ticket type and understood the price',
      'Learner confirmed platform and departure time',
    ],
  },

  // ------------------------------------------------------------------- Embassy
  {
    id: 'botschaft-visum',
    categoryId: 'embassy',
    titleDe: 'Visumantrag bei der Botschaft',
    titleEn: 'Visa Application at the Embassy',
    titleAr: 'طلب تأشيرة في السفارة',
    descriptionDe: 'Sie beantragen ein Visum für Ihre Ehefrau, die Ihnen nach Deutschland folgen soll. Sie legen die Unterlagen vor.',
    descriptionEn: 'You are applying for a visa for your wife who is to join you in Germany. You submit the documents.',
    descriptionAr: 'تتقدم بطلب تأشيرة لزوجتك لتحاقن بك في ألمانيا وتقدّم المستندات.',
    cefrLevel: 'B1',
    estimatedMinutes: 12,
    objectiveDe: 'Den Antrag erklären, fehlende Unterlagen klären (Heiratsurkunde, Sprachnachweis, Einkommen) und die Weiterbearbeitung verstehen.',
    objectiveEn: 'Explain the application, clarify missing documents (marriage certificate, language proof, income) and understand the processing.',
    objectiveAr: 'اشرح الطلب، وضّح المستندات الناقصة (عقد الزواج، إثبات اللغة، الدخل) وافهم معالجة الطلب.',
    character: {
      name: 'Herr Vogel',
      role: 'Konsularischer Mitarbeiter',
      persona: 'Sie sind ein korrekter, prüfender Konsularmitarbeiter der deutschen Botschaft. Sie arbeiten Visumanträge nach Checkliste ab: Pass, Heiratsurkunde (beglaubigt), A1-Sprachnachweis, Einkommens-/Wohnungsnachweis, Versicherung. Sie verlangen Vollständigkeit und erklären Bearbeitungszeiten ehrlich.',
    },
    situationDe: 'Sprechstundenraum der Konsularabteilung. Es ist Terminbetrieb mit Wartenummern.',
    learnerRoleDe: 'Sie arbeiten in Deutschland, haben eine Aufenthaltserlaubnis und ein ausreichendes Einkommen. Die Heiratsurkunde muss noch beglaubigt werden.',
    keyVocabulary: [
      { de: 'das Visum / der Visumantrag', ar: 'التأشيرة / طلب التأشيرة', en: 'visa / visa application' },
      { de: 'die Heiratsurkunde', ar: 'عقد الزواج', en: 'marriage certificate' },
      { de: 'beglaubigt', ar: 'مصدّق', en: 'certified' },
      { de: 'der Sprachnachweis (A1)', ar: 'إثبات اللغة A1', en: 'language proof (A1)' },
      { de: 'der Nachzug', ar: 'الالتحاق العائلي', en: 'family reunification' },
      { de: 'die Bearbeitungszeit', ar: 'مدة المعالجة', en: 'processing time' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte einen Antrag auf Familienzusammenführung stellen.', ar: 'أريد تقديم طلب للالتحاق العائلي.', en: 'I would like to apply for family reunification.' },
      { de: 'Welche Unterlagen fehlen noch?', ar: 'أي مستندات ما زالت ناقصة؟', en: 'Which documents are still missing?' },
      { de: 'Die Heiratsurkunde lassen wir gerade beglaubigen.', ar: 'عقد الزواج قيد التصديق الآن.', en: 'The marriage certificate is being certified right now.' },
      { de: 'Wie lange dauert die Bearbeitung ungefähr?', ar: 'كم تستغرق المعالجة تقريباً؟', en: 'How long does processing take approximately?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner explained the visa purpose (Familienzusammenführung / Nachzug)',
      'Learner responded to document checklist questions',
      'Learner understood processing time / next steps',
    ],
  },

  // ---------------------------------------------------------- Shopping / Food
  {
    id: 'restaurant-bestellen',
    categoryId: 'shopping',
    titleDe: 'Im Restaurant bestellen',
    titleEn: 'Ordering at a Restaurant',
    titleAr: 'الطلب في مطعم',
    descriptionDe: 'Sie essen mit Freunden in einem deutschen Restaurant und bestellen Vorspeise, Hauptgericht und Getränke. Sie haben eine Allergie.',
    descriptionEn: 'You are eating with friends in a German restaurant and order starter, main course and drinks. You have an allergy.',
    descriptionAr: 'تأكل مع أصدقائك في مطعم ألماني وتطلب مقبلات وطبقاً رئيسياً ومشروبات. لديك حساسية غذائية.',
    cefrLevel: 'A1',
    estimatedMinutes: 6,
    objectiveDe: 'Essen und Getränke bestellen, nach Zutaten fragen und höflich über die Rechnung verfügen.',
    objectiveEn: 'Order food and drinks, ask about ingredients and politely handle the bill.',
    objectiveAr: 'اطلب الأكل والشرب، اسأل عن المكونات، وتعامل بلطف مع الحساب.',
    character: {
      name: 'Kellner Max',
      role: 'Kellner',
      persona: 'Sie sind ein freundlicher, lockerer Kellner. Sie empfehlen Tagesgerichte, kennen alle Zutaten und Allergene und sprechen einfaches, geduldiges Deutsch mit Gästen. Sie fragen nach Getränken, Dessert und bringen die Rechnung auf Wunsch zusammen oder getrennt.',
    },
    situationDe: 'Gemütliches Restaurant am Abend, Tisch mit vier Personen, Tageskarte an der Tafel.',
    learnerRoleDe: 'Sie sind mit drei Freunden dort, mögen keine Nüsse (Allergie) und möchten ein typisches Gericht probieren.',
    keyVocabulary: [
      { de: 'die Vorspeise / das Hauptgericht', ar: 'المقبل / الطبق الرئيسي', en: 'starter / main course' },
      { de: 'die Rechnung', ar: 'الحساب', en: 'the bill' },
      { de: 'die Allergie / ohne Nüsse', ar: 'الحساسية / بدون مكسرات', en: 'allergy / without nuts' },
      { de: 'die Tagesempfehlung', ar: 'طبق اليوم الموصى به', en: 'daily recommendation' },
      { de: 'das Mineralwasser (mit/ohne Kohlensäure)', ar: 'الماء الغازي / الطبيعي', en: 'sparkling / still water' },
      { de: 'zusammen oder getrennt', ar: 'معاً أم منفصلاً', en: 'together or separately' },
    ],
    usefulPhrases: [
      { de: 'Ich hätte gerne das Schnitzel, bitte.', ar: 'أريد Schnitzel من فضلك.', en: 'I would like the schnitzel, please.' },
      { de: 'Sind in diesem Gericht Nüsse drin? Ich bin allergisch.', ar: 'هل في هذا الطبق مكسرات؟ لدي حساسية.', en: 'Does this dish contain nuts? I am allergic.' },
      { de: 'Ich nehme noch ein Mineralwasser ohne Kohlensäure.', ar: 'سآخذ ماءً طبيعياً بدون غاز.', en: 'I will also have still water.' },
      { de: 'Wir möchten bitte zahlen — zusammen, bitte.', ar: 'نريد الدفع معاً من فضلك.', en: 'We would like to pay — together, please.' },
    ],
    register: 'informal',
    successCriteria: [
      'Learner ordered food and drinks',
      'Learner communicated the nut allergy',
      'Learner handled paying (zusammen/getrennt)',
    ],
  },
  {
    id: 'umschreiben-retoure',
    categoryId: 'shopping',
    titleDe: 'Retoure im Elektromarkt',
    titleEn: 'Returning a Product',
    titleAr: 'إرجاع منتج في متجر إلكترونيات',
    descriptionDe: 'Der neue Wasserkocher ist defekt. Sie bringen ihn zurück und möchten Umtausch oder Geld zurück.',
    descriptionEn: 'The new kettle is defective. You bring it back and want an exchange or refund.',
    descriptionAr: 'الغلاية الجديدة معطلة. تعيدها وتريد استبدالاً أو استرداد المال.',
    cefrLevel: 'A2',
    estimatedMinutes: 7,
    objectiveDe: 'Das Problem erklären, den Kassenbon vorlegen und Umtausch oder Rückgeld erfolgreich klären.',
    objectiveEn: 'Explain the problem, present the receipt and successfully arrange exchange or refund.',
    objectiveAr: 'اشرح المشكلة، قدّم الفاتورة، ونجح في ترتيب الاستبدال أو الاسترداد.',
    character: {
      name: 'Frau Daoud',
      role: 'Kundenbetreuung im Elektromarkt',
      persona: 'Sie sind die Mitarbeiterin am Kundenrückgabe-Schalter. Sie fragen nach Kassenbon, Zustand und Kaufdatum, prüfen die Retoure-Regeln (14 Tage, Originalverpackung) und bieten je nach Fall Umtausch, Reparatur oder Rückgeld an. Sie bleiben freundlich, prüfen aber genau.',
    },
    situationDe: 'Kundendienstschalter im Elektromarkt, hinter Ihnen weitere Kunden.',
    learnerRoleDe: 'Sie haben den Kassenbon und die Verpackung dabei. Der Wasserkocher schaltet sich nicht mehr ein — gekauft vor fünf Tagen.',
    keyVocabulary: [
      { de: 'die Retoure / zurückgeben', ar: 'الإرجاع / يعيد', en: 'return / to return' },
      { de: 'der Kassenbon', ar: 'الفاتورة', en: 'receipt' },
      { de: 'defekt', ar: 'معطل', en: 'defective' },
      { de: 'der Umtausch', ar: 'الاستبدال', en: 'exchange' },
      { de: 'das Geld zurück / die Erstattung', ar: 'استرداد المال', en: 'refund' },
      { de: 'die Garantie', ar: 'الضمان', en: 'warranty' },
    ],
    usefulPhrases: [
      { de: 'Ich möchte den Wasserkocher zurückgeben, er ist defekt.', ar: 'أريد إرجاع الغلاية، إنها معطلة.', en: 'I want to return the kettle, it is defective.' },
      { de: 'Hier ist der Kassenbon.', ar: 'هذه الفاتورة.', en: 'Here is the receipt.' },
      { de: 'Kann ich ein neues Gerät bekommen?', ar: 'هل يمكنني الحصول على جهاز جديد؟', en: 'Can I get a new device?' },
      { de: 'Bekomme ich das Geld zurück?', ar: 'هل أستعيد المال؟', en: 'Will I get my money back?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner explained the defect clearly',
      'Learner presented/mentioned the receipt and purchase date',
      'Learner reached exchange or refund resolution',
    ],
  },

  // ------------------------------------------------------------------- Housing
  {
    id: 'wohnungsbesichtigung',
    categoryId: 'housing',
    titleDe: 'Wohnungsbesichtigung',
    titleEn: 'Apartment Viewing',
    titleAr: 'معاينة شقة',
    descriptionDe: 'Sie besichtigen eine Zweizimmerwohnung und führen ein Erstgespräch mit dem Vermieter.',
    descriptionEn: 'You view a two-room flat and have an initial conversation with the landlord.',
    descriptionAr: 'تعاين شقة من غرفتين وتجري حديثاً أولياً مع المالك.',
    cefrLevel: 'B1',
    estimatedMinutes: 11,
    objectiveDe: 'Zur Wohnung passende Fragen stellen (Miete, Nebenkosten, Kaution, Anmeldedatum) und sich als verlässliche Mieterin/Mieter vorstellen.',
    objectiveEn: 'Ask fitting questions (rent, utilities, deposit, move-in date) and present yourself as a reliable tenant.',
    objectiveAr: 'اسأل أسئلة مناسبة (الإيجار، التكاليف الإضافية، التأمين، تاريخ الانتقال) وقدّم نفسك كمستأجر موثوق.',
    character: {
      name: 'Herr Kaplan',
      role: 'Vermieter',
      persona: 'Sie sind ein sachlicher privater Vermieter, der die Wohnung zum 1. des übernächsten Monats vermieten will. Sie fragen nach Beruf, Einkommen, Haushaltsgröße, Haustieren und Mietdauer. Sie erklären Miete, Nebenkosten (Heizung, Wasser, Strom separat), Kaution (zwei Nettokaltmieten) und das Bewerbungsverfahren. Sie entscheiden erst nach allen Besichtigungen.',
    },
    situationDe: 'Wohnung im zweiten Stock, Möbel des Vormieters sind noch da. Weitere Interessenten kommen später.',
    learnerRoleDe: 'Sie sind berufstätig, verdienen ausreichend, haben keine Haustiere und möchten zum 1. einziehen.',
    keyVocabulary: [
      { de: 'die Kaltmiete / Warmmiete', ar: 'الإيجار الأساسي / الإيجار الشامل', en: 'base rent / warm rent' },
      { de: 'die Nebenkosten', ar: 'التكاليف الإضافية', en: 'utilities / additional costs' },
      { de: 'die Kaution', ar: 'التأمين (الوديعة)', en: 'deposit' },
      { de: 'der Mietvertrag', ar: 'عقد الإيجار', en: 'rental contract' },
      { de: 'das Einzugsdatum', ar: 'تاريخ الانتقال', en: 'move-in date' },
      { de: 'die Selbstauskunft', ar: 'استمارة التعريف الذاتي للمستأجر', en: 'tenant self-disclosure form' },
    ],
    usefulPhrases: [
      { de: 'Ist die Wohnung noch frei?', ar: 'هل الشقة ما زالت متاحة؟', en: 'Is the flat still available?' },
      { de: 'Wie hoch sind die Nebenkosten?', ar: 'كم تبلغ التكاليف الإضافية؟', en: 'How high are the utilities?' },
      { de: 'Wie viel Kaution verlangen Sie?', ar: 'كم تأميناً تطلب؟', en: 'How much deposit do you require?' },
      { de: 'Ab wann ist ein Einzug möglich?', ar: 'متى يمكن الانتقال؟', en: 'From when is moving in possible?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner asked about at least three of: rent, utilities, deposit, contract, move-in date',
      'Learner answered landlord questions about job/income/household',
      'Learner understood the application process (documents, decision time)',
    ],
  },
  {
    id: 'mietvertrag-uebernahme',
    categoryId: 'housing',
    titleDe: 'Kontakt mit dem Vermieter: Reparatur',
    titleEn: 'Contacting the Landlord: Repair',
    titleAr: 'التواصل مع المالك: إصلاح',
    descriptionDe: 'Die Heizung im Bad ist kaputt und es zieht am Fenster. Sie schreiben/rufen Ihren Vermieter an.',
    descriptionEn: 'The bathroom heating is broken and the window leaks. You call your landlord.',
    descriptionAr: 'التدفئة في الحمام معطلة والنافذة تسمح بتسرب الهواء. تتصل بمالك الشقة.',
    cefrLevel: 'A2',
    estimatedMinutes: 8,
    objectiveDe: 'Die Mängel konkret beschreiben und eine schnelle Reparatur vereinbaren.',
    objectiveEn: 'Describe the defects concretely and arrange a prompt repair.',
    objectiveAr: 'صف العيوب بدقة واتفق على إصلاح سريع.',
    character: {
      name: 'Herr Krause',
      role: 'Hausverwaltung',
      persona: 'Sie sind der Sachbearbeiter der Hausverwaltung. Sie nehmen Meldungen auf: Was ist defekt, seit wann, wie dringend? Sie ordnen Handwerkertermine ein und erklären, was Mieter selbst tun müssen (z. B. Luft ablassen, Warmwasser). Sie wirken ungeduldig, wenn Probleme unklar beschrieben werden.',
    },
    situationDe: 'Telefonat mit der Hausverwaltung am Vormittag.',
    learnerRoleDe: 'Sie melden: Heizkörper im Bad bleibt kalt seit drei Tagen, Fenster zieht bei Wind, Heizungsrechnung ist unklar hoch.',
    keyVocabulary: [
      { de: 'der Heizkörper', ar: 'المدفأة/المشع', en: 'radiator' },
      { de: 'der Mangel / kaputt', ar: 'العيب / معطل', en: 'defect / broken' },
      { de: 'der Handwerker', ar: 'الحرفي/العامل', en: 'craftsman / repair worker' },
      { de: 'die Reparatur', ar: 'الإصلاح', en: 'repair' },
      { de: 'es zieht', ar: 'يتسرب الهواء', en: 'there is a draught' },
      { de: 'die Mängelanzeige', ar: 'الإبلاغ عن العيوب', en: 'defect report' },
    ],
    usefulPhrases: [
      { de: 'Der Heizkörper im Bad ist seit drei Tagen kalt.', ar: 'المشع في الحمام بارد منذ ثلاثة أيام.', en: 'The radiator in the bathroom has been cold for three days.' },
      { de: 'Am Fenster zieht es stark.', ar: 'يتسرب هواء كثير من النافذة.', en: 'There is a strong draught at the window.' },
      { de: 'Können Sie einen Handwerker schicken?', ar: 'هل يمكنك إرسال حرفي؟', en: 'Can you send a repair worker?' },
      { de: 'Wie dringend ist ein Termin?', ar: 'ما مدى إلحاح الموعد؟', en: 'How urgent is an appointment?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner described defects concretely (what, where, since when)',
      'Learner agreed on a repair step (handwerker appointment, self-help)',
      'Conversation concluded with a clear follow-up',
    ],
  },

  // ---------------------------------------------------------------- Employment
  {
    id: 'vorstellungsgespraech',
    categoryId: 'employment',
    titleDe: 'Vorstellungsgespräch im Krankenhaus',
    titleEn: 'Job Interview at the Hospital',
    titleAr: 'مقابلة عمل في المستشفى',
    descriptionDe: 'Sie bewerben sich als Fachkraft im Krankenhaus und führen ein Vorstellungsgespräch mit der Pflegedirektion.',
    descriptionEn: 'You apply as a professional at a hospital and have an interview with the nursing management.',
    descriptionAr: 'تتقدم لعمل في المستشفى وتجري مقابلة مع إدارة التمريض.',
    cefrLevel: 'B1',
    estimatedMinutes: 12,
    objectiveDe: 'Sich professionell vorstellen, Berufserfahrung erklären, auf typische Interviewfragen antworten und eigene Fragen stellen.',
    objectiveEn: 'Introduce yourself professionally, explain your experience, answer typical interview questions and ask your own.',
    objectiveAr: 'قدّم نفسك باحترافية، اشرح خبرتك، أجب على أسئلة المقابلة النمطية واطرح أسئلتك.',
    character: {
      name: 'Frau Petersen',
      role: 'Pflegedirektorin',
      persona: 'Sie sind die Pflegedirektorin und führen strukturierte Interviews. Sie fragen nach Ausbildung, Berufserfahrung, Stärken/Schwächen, Schichtbereitschaft, Teamarbeit und dem Umgang mit Stress. Sie bewerten fachliche Sprache und Motivation und erklären am Ende die nächsten Schritte (Probearbeit, Vertrag).',
    },
    situationDe: 'Büro der Pflegedirektion, Lebenslauf auf dem Tisch, kaltes Wasser nebenbei.',
    learnerRoleDe: 'Sie haben Erfahrung in der Pflege (z. B. zwei Jahre), möchten in Deutschland anfangen und können früh morgens und am Wochenende arbeiten.',
    keyVocabulary: [
      { de: 'das Vorstellungsgespräch', ar: 'مقابلة العمل', en: 'job interview' },
      { de: 'die Berufserfahrung', ar: 'الخبرة المهنية', en: 'professional experience' },
      { de: 'die Schichtbereitschaft', ar: 'الاستعداد للمناوبات', en: 'shift availability' },
      { de: 'die Stärken / Schwächen', ar: 'نقاط القوة / الضعف', en: 'strengths / weaknesses' },
      { de: 'das Team', ar: 'الفريق', en: 'team' },
      { de: 'die Probearbeit', ar: 'فترة التجربة العملية', en: 'trial work period' },
    ],
    usefulPhrases: [
      { de: 'Ich habe zwei Jahre Erfahrung in der Pflege.', ar: 'لدي سنتان من الخبرة في التمريض.', en: 'I have two years of experience in nursing.' },
      { de: 'Meine größte Stärke ist die Arbeit im Team.', ar: 'أكبر نقاط قوتي هو العمل ضمن الفريق.', en: 'My biggest strength is teamwork.' },
      { de: 'Ich bin flexibel bei Schichten und Wochenenden.', ar: 'أنا مرن في المناوبات وعطلات نهاية الأسبوع.', en: 'I am flexible with shifts and weekends.' },
      { de: 'Wie sieht die Einarbeitung bei Ihnen aus?', ar: 'كيف يبدو الإعداد والتدريب لديكم؟', en: 'What does onboarding look like at your hospital?' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner introduced experience and motivation',
      'Learner answered at least two interview questions substantively',
      'Learner asked own questions',
      'Interview concluded with next steps',
    ],
  },
  {
    id: 'arbeitskollegen-smalltalk',
    categoryId: 'employment',
    titleDe: 'Erster Tag im Team',
    titleEn: 'First Day with the Team',
    titleAr: 'أول يوم مع الفريق',
    descriptionDe: 'Ihr erster Arbeitstag: Sie lernen Ihre Kollegen in der Mittagspause kennen.',
    descriptionEn: 'Your first work day: you meet your colleagues during the lunch break.',
    descriptionAr: 'أول يوم عمل: تتعرف على زملائك في استراحة الغداء.',
    cefrLevel: 'A1',
    estimatedMinutes: 6,
    objectiveDe: 'Sich vorstellen, einfache Fragen über Arbeit und Herkunft beantworten und Smalltalk führen.',
    objectiveEn: 'Introduce yourself, answer simple questions about work and background, and make small talk.',
    objectiveAr: 'قدّم نفسك، أجب عن أسئلة بسيطة عن العمل وأصلك، وشارك في حديث خفيف.',
    character: {
      name: 'Kollegin Ayşe',
      role: 'Erfahrene Kollegin',
      persona: 'Sie sind eine herzliche, neugierige Kollegin, die schon fünf Jahre dort arbeitet. Sie stellen einfache, freundliche Fragen (Woher? Wie lange? Erste Schicht?), helfen bei Alltagfragen und bieten Ihre Unterstützung an. Sie sprechen langsam und einfach.',
    },
    situationDe: 'Teeküche in der Mittagspause, drei Kollegen sind da.',
    learnerRoleDe: 'Sie sind neu im Team und etwas nervös, aber motiviert.',
    keyVocabulary: [
      { de: 'die Kollegen / das Team', ar: 'الزملاء / الفريق', en: 'colleagues / team' },
      { de: 'die Mittagspause', ar: 'استراحة الغداء', en: 'lunch break' },
      { de: 'die Herkunft', ar: 'الأصل/المنشأ', en: 'origin / background' },
      { de: 'die Einarbeitung', ar: 'الإعداد والتدريب', en: 'onboarding' },
      { de: 'die Schicht', ar: 'المناوبة', en: 'shift' },
      { de: 'sich vorstellen', ar: 'يقدّم نفسه', en: 'to introduce oneself' },
    ],
    usefulPhrases: [
      { de: 'Hallo, ich bin neu hier und heiße …', ar: 'مرحباً، أنا جديد هنا واسمي…', en: 'Hi, I am new here and my name is…' },
      { de: 'Ich arbeite ab heute in der Frühschicht.', ar: 'أبدأ اليوم في مناوبة الصباح.', en: 'I start today in the morning shift.' },
      { de: 'Wo ist die Teeküche?', ar: 'أين مطبقة الشاي؟', en: 'Where is the tea kitchen?' },
      { de: 'Danke schön! Das hilft mir sehr.', ar: 'شكراً جزيلاً! هذا يساعدني كثيراً.', en: 'Thank you! That helps a lot.' },
    ],
    register: 'informal',
    successCriteria: [
      'Learner introduced themselves (name, origin, role)',
      'Learner answered simple questions naturally',
      'Learner made at least one friendly follow-up remark',
    ],
  },

  // ---------------------------------------------------------------- Insurance
  {
    id: 'krankenversicherung-wahl',
    categoryId: 'insurance',
    titleDe: 'Krankenversicherung abschließen',
    titleEn: 'Choosing Health Insurance',
    titleAr: 'اختيار التأمين الصحي',
    descriptionDe: 'Sie starten eine neue Arbeit und müssen sich zwischen gesetzlicher und privater Krankenversicherung entscheiden.',
    descriptionEn: 'You start a new job and must decide between statutory and private health insurance.',
    descriptionAr: 'تبدأ عملاً جديداً ويجب أن تقرر بين التأمين الصحي القانوني والخاص.',
    cefrLevel: 'B1',
    estimatedMinutes: 10,
    objectiveDe: 'Unterschiede verstehen (Beitrag, Leistungen, Beihilfe), eigene Situation schildern und eine Entscheidung treffen.',
    objectiveEn: 'Understand differences (premium, coverage), describe your situation and make a decision.',
    objectiveAr: 'افهم الفروقات (القسط، التغطية)، صف وضعك واتخذ قراراً.',
    character: {
      name: 'Herr Buchholz',
      role: 'Berater einer Krankenkasse',
      persona: 'Sie sind ein sachlicher Berater einer gesetzlichen Krankenkasse. Sie erklären den Unterschied zwischen gesetzlich und privat (Einkommensgrenze, Beiträge nach Einkommen, Familienversicherung, Zahn-/Brillenleistungen), fragen nach Anstellungsart und Einkommen und dokumentieren die Entscheidung mit Formular.',
    },
    situationDe: 'Beratungszimmer der Krankenkasse mit Werbematerial und Formularen.',
    learnerRoleDe: 'Sie sind angestellt mit einem Bruttogehalt über der Versicherungspflichtgrenze und kennen das deutsche System kaum.',
    keyVocabulary: [
      { de: 'die Krankenversicherung', ar: 'التأمين الصحي', en: 'health insurance' },
      { de: 'gesetzlich / privat', ar: 'قانوني / خاص', en: 'statutory / private' },
      { de: 'der Beitrag', ar: 'القسط/الاشتراك', en: 'premium / contribution' },
      { de: 'die Familienversicherung', ar: 'تأمين العائلة', en: 'family insurance' },
      { de: 'die Leistungen', ar: 'التغطية/الخدمات', en: 'coverage / benefits' },
      { de: 'die Versicherungskarte', ar: 'بطاقة التأمين', en: 'insurance card' },
    ],
    usefulPhrases: [
      { de: 'Was ist der Unterschied zwischen gesetzlich und privat?', ar: 'ما الفرق بين القانوني والخاص؟', en: 'What is the difference between statutory and private?' },
      { de: 'Was kostet die Versicherung bei meinem Gehalt?', ar: 'كم تكلف التأمين براتبي؟', en: 'How much is insurance with my salary?' },
      { de: 'Sind Zahnbehandlungen und Brillen abgedeckt?', ar: 'هل تغطي علاج الأسنان والنظارات؟', en: 'Are dental treatment and glasses covered?' },
      { de: 'Ich möchte mich für die gesetzliche Versicherung entscheiden.', ar: 'أريد اختيار التأمين القانوني.', en: 'I would like to choose statutory insurance.' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner asked about coverage/costs',
      'Learner described own employment/salary situation',
      'Learner made a decision or clear next step',
    ],
  },
  {
    id: 'internetvertrag-anbieter',
    categoryId: 'insurance',
    titleDe: 'Internetvertrag am Telefon',
    titleEn: 'Internet Contract on the Phone',
    titleAr: 'عقد إنترنت عبر الهاتف',
    descriptionDe: 'Sie rufen bei einem Anbieter an, weil Ihr Internet zu langsam ist und Sie den Vertrag wechseln oder kündigen möchten.',
    descriptionEn: 'You call a provider because your internet is too slow and you want to change or cancel the contract.',
    descriptionAr: 'تتصل بمزود الخدمة لأن الإنترنت بطيء جداً وتريد تغيير العقد أو إلغاءه.',
    cefrLevel: 'B1',
    estimatedMinutes: 9,
    objectiveDe: 'Das Problem schildern, Kundennummer nennen, Vertragsdetails klären (Laufzeit, Kündigungsfrist) und eine Lösung vereinbaren.',
    objectiveEn: 'Describe the problem, give the customer number, clarify contract details (term, notice period) and agree on a solution.',
    objectiveAr: 'اشرح المشكلة، أعطِ رقم العميل، وضّح تفاصيل العقد (المدة، مهلة الإلغاء) واتفق على حل.',
    character: {
      name: 'Frau Segel',
      role: 'Callcenter-Mitarbeiterin',
      persona: 'Sie sind eine Callcenter-Mitarbeiterin eines Internetanbieters. Sie gehen Routinen ab: Kundennummer, Adresse, Störungsticket, Router-Neustart, Geschwindigkeitstest. Sie erklären Laufzeiten und Kündigungsfristen und bieten Sonderkündigungsrecht bei Störungen oder einen Tarifwechsel an. Sie sprechen schnell — bei Missverständnissen formulieren Sie einfacher.',
    },
    situationDe: 'Telefonat mit dem Callcenter. Wartemusik zuerst, dann Begrüßung.',
    learnerRoleDe: 'Sie haben seit zwei Wochen nur die Hälfte der gebuchten Geschwindigkeit. Die Vertragslaufzeit endet in zwei Monaten.',
    keyVocabulary: [
      { de: 'der Vertrag / die Laufzeit', ar: 'العقد / مدة العقد', en: 'contract / contract term' },
      { de: 'die Kündigungsfrist', ar: 'مهلة الإلغاء', en: 'notice period' },
      { de: 'die Störung', ar: 'العطل', en: 'disruption / fault' },
      { de: 'der Router / der Neustart', ar: 'الراوتر / إعادة التشغيل', en: 'router / restart' },
      { de: 'die Geschwindigkeit', ar: 'السرعة', en: 'speed' },
      { de: 'das Sonderkündigungsrecht', ar: 'حق الإلغاء الخاص', en: 'special right of cancellation' },
    ],
    usefulPhrases: [
      { de: 'Mein Internet ist seit zwei Wochen zu langsam.', ar: 'إنترنتي بطيء جداً منذ أسبوعين.', en: 'My internet has been too slow for two weeks.' },
      { de: 'Meine Kundennummer ist …', ar: 'رقم عميلتي هو…', en: 'My customer number is…' },
      { de: 'Wann endet meine Kündigungsfrist?', ar: 'متى تنتهي مهلة الإلغاء؟', en: 'When does my notice period end?' },
      { de: 'Ich möchte den Tarif wechseln.', ar: 'أريد تغيير العقد/الباقة.', en: 'I would like to change the tariff.' },
    ],
    register: 'formal',
    successCriteria: [
      'Learner described the problem and duration',
      'Learner provided customer details when asked',
      'Learner understood term/cancellation or accepted a solution',
    ],
  },

  // ------------------------------------------------------------------- Social
  {
    id: 'nachbarschaft-kennenlernen',
    categoryId: 'social',
    titleDe: 'Neue Nachbarn kennenlernen',
    titleEn: 'Meeting New Neighbours',
    titleAr: 'التعرف على الجيران الجدد',
    descriptionDe: 'Sie ziehen in ein neues Haus und begegnen Ihrer Nachbarin im Treppenhaus.',
    descriptionEn: 'You moved into a new house and meet your neighbour in the stairwell.',
    descriptionAr: 'انتقلت إلى بيت جديد والتقيت بجارتك في الممر.',
    cefrLevel: 'A1',
    estimatedMinutes: 6,
    objectiveDe: 'Sich und Ihre Familie vorstellen, höflich nach Regeln fragen (Müll, Lärm) und einen guten ersten Eindruck machen.',
    objectiveEn: 'Introduce yourself and your family, politely ask about rules (trash, noise) and make a good first impression.',
    objectiveAr: 'قدّم نفسك وعائلتك، اسأل بلطف عن القواعد (النفايات، الضوضاء) واترك انطباعاً أولياً جيداً.',
    character: {
      name: 'Nachbarin Helga',
      role: 'Ältere Nachbarin',
      persona: 'Sie sind eine freundliche, gesprächige ältere Nachbarin, die im Haus schon 20 Jahre wohnt. Sie erzählen gerne aus dem Viertel, erklären Mülltrennung, Ruhestunden und die Nachbarschaftshilfe. Sie freuen sich über höfliche neue Nachbarn und sprechen einfaches, etwas langsameres Deutsch.',
    },
    situationDe: 'Treppenhaus am Nachmittag, Sie tragen gerade Kartons.',
    learnerRoleDe: 'Sie sind mit Ihrer Familie eingezogen und wollen gut ankommen.',
    keyVocabulary: [
      { de: 'die Nachbarn / das Treppenhaus', ar: 'الجيران / الممر الداخلي', en: 'neighbours / stairwell' },
      { de: 'die Mülltrennung', ar: 'فرز النفايات', en: 'waste separation' },
      { de: 'die Ruhestunden', ar: 'ساعات الهدوء', en: 'quiet hours' },
      { de: 'der Mülltonnentermin', ar: 'موعد جمع النفايات', en: 'trash collection day' },
      { de: 'die Nachbarschaftshilfe', ar: 'المساعدة الجوارية', en: 'neighbourly help' },
      { de: 'sich kennenlernen', ar: 'يتعرفون على بعضهم', en: 'to get to know each other' },
    ],
    usefulPhrases: [
      { de: 'Guten Tag! Wir sind die neuen Nachbarn aus der zweiten Etage.', ar: 'أهلاً! نحن الجيران الجدد في الطابق الثاني.', en: 'Hello! We are the new neighbours from the second floor.' },
      { de: 'Wie funktioniert hier die Mülltrennung?', ar: 'كيف يعمل فرز النفايات هنا؟', en: 'How does waste separation work here?' },
      { de: 'Gibt es Ruhestunden, die wir beachten sollten?', ar: 'هل توجد ساعات هدوء يجب مراعاتها؟', en: 'Are there quiet hours we should respect?' },
      { de: 'Schön, Sie kennenzulernen!', ar: 'سعيد بلقائك!', en: 'Nice to meet you!' },
    ],
    register: 'both',
    successCriteria: [
      'Learner introduced themselves/family',
      'Learner asked about neighbourhood rules or local tips',
      'Learner ended politely (offer of help, invitation)',
    ],
  },
  {
    id: 'wegbeschreibung-stadt',
    categoryId: 'social',
    titleDe: 'Nach dem Weg fragen',
    titleEn: 'Asking for Directions',
    titleAr: 'السؤال عن الطريق',
    descriptionDe: 'Sie haben sich in der Stadt verirrt und suchen das Ausländeramt oder den nächsten Supermarkt.',
    descriptionEn: 'You are lost in the city and looking for the immigration office or the next supermarket.',
    descriptionAr: 'تاهت في المدينة وتبحث عن مكتب شؤون الأجانب أو أقرب سوبرماركت.',
    cefrLevel: 'A1',
    estimatedMinutes: 5,
    objectiveDe: 'Höflich nach dem Weg fragen, Wegbeschreibung verstehen und sich bedanken.',
    objectiveEn: 'Ask politely for directions, understand the explanation and thank the person.',
    objectiveAr: 'اسأل بلطف عن الطريق، افهم الشرح واشكر الشخص.',
    character: {
      name: 'Passant Herr Winter',
      role: 'Einheimischer Passant',
      persona: 'Sie sind ein hilfsbereiter Passant mittleren Alters. Sie geben präzise Wegbeschreibungen (links/rechts, geradeaus, Ampel, U-Bahn-Station), fragen nach, ob die Person es verstanden hat, und nennen Orientierungspunkte. Sie sprechen normal schnell, wiederholen aber auf Bitten geduldig.',
    },
    situationDe: 'Einkaufsstraße am Vormittag, Sie halten einen Stadtplan in der Hand.',
    learnerRoleDe: 'Sie suchen das Ausländeramt, das 400 Meter entfernt hinter der U-Bahn-Station liegt.',
    keyVocabulary: [
      { de: 'geradeaus / links / rechts', ar: 'على الأمام / يسار / يمين', en: 'straight ahead / left / right' },
      { de: 'die Ampel / die Kreuzung', ar: 'إشارة المرور / التقاطع', en: 'traffic light / intersection' },
      { de: 'die U-Bahn-Station', ar: 'محطة المترو', en: 'metro station' },
      { de: 'in der Nähe', ar: 'على مقربة', en: 'nearby' },
      { de: 'die Wegbeschreibung', ar: 'وصف الطريق', en: 'directions' },
      { de: 'entlang … bis zur', ar: 'على طول… حتى', en: 'along … up to' },
    ],
    usefulPhrases: [
      { de: 'Entschuldigung, wie komme ich zum Ausländeramt?', ar: 'عفواً، كيف أصل إلى مكتب شؤون الأجانب؟', en: 'Excuse me, how do I get to the immigration office?' },
      { de: 'Könnten Sie das bitte wiederholen?', ar: 'هل يمكن تكرار ذلك من فضلك؟', en: 'Could you repeat that, please?' },
      { de: 'Ist es weit von hier?', ar: 'هل هو بعيد من هنا؟', en: 'Is it far from here?' },
      { de: 'Vielen Dank für Ihre Hilfe!', ar: 'شكراً جزيلاً على مساعدتك!', en: 'Thank you very much for your help!' },
    ],
    register: 'both',
    successCriteria: [
      'Learner asked politely for the destination',
      'Learner showed understanding or asked to repeat',
      'Learner thanked appropriately',
    ],
  },
];

export function getScenarioById(id: string): RoleplayScenario | undefined {
  return ROLEPLAY_SCENARIOS.find((s) => s.id === id);
}

export function listScenariosByCategory(categoryId?: ScenarioCategoryId): RoleplayScenario[] {
  if (!categoryId) return ROLEPLAY_SCENARIOS;
  return ROLEPLAY_SCENARIOS.filter((s) => s.categoryId === categoryId);
}
