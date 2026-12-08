// DeutschFlow Live Community — curated conversation topic library (§7A).
//
// Real, everyday German-life topics organized by CEFR level and practical
// category. Hosts/teachers pick a topic when creating a room; the library is
// seeded into live_topics (editable/extensible in the database — NOT
// hardcoded into UI components). Prompt lists give the room a natural
// starting point without any AI generation.

export interface TopicSeed {
  cefr: string; // 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'mixed'
  category: string; // stable key, e.g. 'introductions'
  titleAr: string;
  titleDe: string;
  titleEn: string;
  promptsAr: string[];
  promptsDe: string[];
  promptsEn: string[];
}

export const CONVERSATION_TOPICS: TopicSeed[] = [
  {
    cefr: 'A1', category: 'introductions',
    titleAr: 'التعريف بالنفس والترحيب', titleDe: 'Vorstellen & Begrüßen', titleEn: 'Introducing yourself',
    promptsAr: ['ما اسمك ومن أين أنت؟', 'أين تعيش الآن؟', 'ماذا تعمل أو تدرس؟'],
    promptsDe: ['Wie heißt du und woher kommst du?', 'Wo wohnst du jetzt?', 'Was machst du — Arbeit oder Studium?'],
    promptsEn: ['What is your name and where are you from?', 'Where do you live now?', 'What do you do — work or study?'],
  },
  {
    cefr: 'A1', category: 'daily_routine',
    titleAr: 'اليوم المعتاد', titleDe: 'Der Tagesablauf', titleEn: 'Daily routine',
    promptsAr: ['متى تستيقظ عادة؟', 'ماذا تأكل في الفطور؟', 'كيف تنهي يومك؟'],
    promptsDe: ['Wann stehst du normalerweise auf?', 'Was isst du zum Frühstück?', 'Wie beendest du deinen Tag?'],
    promptsEn: ['When do you usually wake up?', 'What do you eat for breakfast?', 'How do you end your day?'],
  },
  {
    cefr: 'A1', category: 'shopping',
    titleAr: 'التسوق والمتجر', titleDe: 'Einkaufen', titleEn: 'Shopping',
    promptsAr: ['أين تشتري الطعام؟', 'هل تدفع نقداً أم بالبطاقة؟', 'صف آخر عملية شراء لك.'],
    promptsDe: ['Wo kaufst du Lebensmittel ein?', 'Zahlst du bar oder mit Karte?', 'Beschreibe deinen letzten Einkauf.'],
    promptsEn: ['Where do you buy groceries?', 'Do you pay cash or by card?', 'Describe your last shopping trip.'],
  },
  {
    cefr: 'A2', category: 'housing',
    titleAr: 'السكن والجيران', titleDe: 'Wohnen & Nachbarn', titleEn: 'Housing & neighbours',
    promptsAr: ['صف شقتك أو بيتك.', 'كيف علاقتك بجيرانك؟', 'ما أصعب شيء في السكن في ألمانيا؟'],
    promptsDe: ['Beschreibe deine Wohnung.', 'Wie ist das Verhältnis zu deinen Nachbarn?', 'Was ist in Deutschland beim Wohnen schwierig?'],
    promptsEn: ['Describe your flat.', 'How is your relation with neighbours?', 'What is hard about housing in Germany?'],
  },
  {
    cefr: 'A2', category: 'travel',
    titleAr: 'السفر والقطارات', titleDe: 'Reisen & Bahn', titleEn: 'Travel & trains',
    promptsAr: ['ما أجمل رحلة قمت بها؟', 'قطار أم حافلة — لماذا؟', 'كيف تشتري تذكرة في ألمانيا؟'],
    promptsDe: ['Was war deine schönste Reise?', 'Zug oder Bus — warum?', 'Wie kauft man in Deutschland ein Ticket?'],
    promptsEn: ['What was your nicest trip?', 'Train or bus — why?', 'How do you buy a ticket in Germany?'],
  },
  {
    cefr: 'A2', category: 'food',
    titleAr: 'الطعام والمطاعم', titleDe: 'Essen & Restaurants', titleEn: 'Food & restaurants',
    promptsAr: ['ما طبقك الألماني المفضل؟', 'هل تجربتك في المطاعم سهلة؟', 'طبق من بلدك تنصح به؟'],
    promptsDe: ['Welches deutsche Essen magst du?', 'War der Restaurantbesuch einfach?', 'Welches Gericht aus deinem Land empfiehlst du?'],
    promptsEn: ['Which German dish do you like?', 'Was going to restaurants easy?', 'Which dish from your country do you recommend?'],
  },
  {
    cefr: 'B1', category: 'appointments',
    titleAr: 'المواعيد الرسمية والوظائف', titleDe: 'Termine & Ämter', titleEn: 'Appointments & offices',
    promptsAr: ['كيف تحجز موعداً رسمياً؟', 'صف تجربتك مع Bürgeramt.', 'ما نصيحتك للمستجديد؟'],
    promptsDe: ['Wie vereinbart man einen Termin?', 'Beschreibe deine Erfahrung beim Bürgeramt.', 'Welchen Tipp gibst du Neuankömmlingen?'],
    promptsEn: ['How do you book an official appointment?', 'Describe your Bürgeramt experience.', 'What is your advice for newcomers?'],
  },
  {
    cefr: 'B1', category: 'work',
    titleAr: 'العمل في ألمانيا', titleDe: 'Arbeit in Deutschland', titleEn: 'Working in Germany',
    promptsAr: ['كيف كان أول يوم عمل لك؟', 'ما خصائص بيئة العمل الألمانية؟', 'كيف تبحث عن وظيفة؟'],
    promptsDe: ['Wie war dein erster Arbeitstag?', 'Was ist typisch für die deutsche Arbeitskultur?', 'Wie sucht man hier eine Stelle?'],
    promptsEn: ['How was your first working day?', 'What is typical about German work culture?', 'How do you look for a job here?'],
  },
  {
    cefr: 'B1', category: 'health',
    titleAr: 'الصحة والطبيب', titleDe: 'Gesundheit & Arzt', titleEn: 'Health & doctor',
    promptsAr: ['كيف تحجز موعد طبي؟', 'ماذا تقول في الصيدلية؟', 'كيف يعمل التأمين الصحي؟'],
    promptsDe: ['Wie macht man einen Arzttermin?', 'Was sagt man in der Apotheke?', 'Wie funktioniert die Krankenversicherung?'],
    promptsEn: ['How do you make a doctor appointment?', 'What do you say in a pharmacy?', 'How does health insurance work?'],
  },
  {
    cefr: 'B2', category: 'university',
    titleAr: 'الجامعة والدراسة', titleDe: 'Universität & Studium', titleEn: 'University & studies',
    promptsAr: ['هل الدراسة هنا مختلفة عن بلدك؟', 'كيف تنظّم وقت المذاكرة؟', 'ما رأيك في نظام الامتحانات؟'],
    promptsDe: ['Ist das Studium hier anders als in deinem Land?', 'Wie planst du deine Lernzeit?', 'Was hältst du vom Prüfungssystem?'],
    promptsEn: ['Is studying here different from your country?', 'How do you organize study time?', 'What do you think about the exam system?'],
  },
  {
    cefr: 'B2', category: 'society',
    titleAr: 'المجتمع والثقافة', titleDe: 'Gesellschaft & Kultur', titleEn: 'Society & culture',
    promptsAr: ['ما الذي فاجأك في الثقافة الألمانية؟', 'كيف تشرح عادة من بلدك؟', 'ما أوجه التشابه بين الثقافتين؟'],
    promptsDe: ['Was hat dich an der deutschen Kultur überrascht?', 'Wie erklärst du eine Sitte aus deinem Land?', 'Was haben beide Kulturen gemeinsam?'],
    promptsEn: ['What surprised you in German culture?', 'How do you explain a custom from your country?', 'What do both cultures share?'],
  },
  {
    cefr: 'mixed', category: 'free_talk',
    titleAr: 'حديث حر مع أهداف', titleDe: 'Freies Gespräch', titleEn: 'Free talk',
    promptsAr: ['كل مشارك يروي قصة قصيرة عن الأسبوع.', 'اسأل بعضكم أسئلة متابعة.', 'اختموا بكلمة جديدة تعلموها اليوم.'],
    promptsDe: ['Jeder erzählt eine kurze Geschichte aus der Woche.', 'Stellt einander Nachfragen.', 'Beendet mit einem neuen Wort vom heute.'],
    promptsEn: ['Everyone shares a short story from their week.', 'Ask each other follow-up questions.', 'Finish with one new word you learned today.'],
  },
];

/** Map a requested CEFR level to sensible topic seeds (mixed always allowed). */
export function topicsForLevel(cefr: string): TopicSeed[] {
  const exact = CONVERSATION_TOPICS.filter((t) => t.cefr === cefr);
  if (exact.length > 0 || cefr === 'mixed') return exact.length > 0 ? exact : CONVERSATION_TOPICS.slice(-1);
  const tier: Record<string, string[]> = {
    A1: ['A1', 'A2'],
    A2: ['A2', 'A1', 'B1'],
    B1: ['B1', 'A2', 'B2'],
    B2: ['B2', 'B1', 'C2'],
    C1: ['C2', 'B2'],
    C2: ['C2', 'B2'],
  };
  const allowed = new Set(tier[cefr] || ['mixed']);
  const fallback = CONVERSATION_TOPICS.filter((t) => allowed.has(t.cefr));
  return fallback.length > 0 ? fallback : CONVERSATION_TOPICS;
}
