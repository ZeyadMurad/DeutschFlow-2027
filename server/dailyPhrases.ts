// DeutschFlow — العبارة اليومية في الحياة الألمانية (owner requirement).
//
// A curated, REAL rotation of everyday German phrases with their Arabic
// meaning. The scheduler sends one per day (rotated by day-of-year), so the
// learner always has a "phrase of the day to save". Phrases are plain
// everyday German sentences — no invented idioms, no machine-generated text.

export interface DailyPhrase {
  de: string;
  ar: string;
  /** Short usage hint shown in the push body (Arabic). */
  hint: string;
}

export const DAILY_PHRASES: DailyPhrase[] = [
  { de: 'Guten Morgen! Hast du gut geschlafen?', ar: 'صباح الخير! هل نمت جيداً؟', hint: 'تحية الصباح الأكثر شيوعاً في ألمانيا' },
  { de: 'Ich hätte gern einen Kaffee, bitte.', ar: 'أريد فنجان قهوة، من فضلك.', hint: 'الطريقة المهذبة للطلب في المقهى' },
  { de: 'Wo ist der nächste Bahnhof?', ar: 'أين أقرب محطة قطار؟', hint: 'سؤال أساسي للتنقل' },
  { de: 'Entschuldigung, kann ich Sie kurz etwas fragen?', ar: 'عفواً، هل يمكنني أن أسألك سؤالاً سريعاً؟', hint: 'بادئة مهذبة لأي سؤال لغريب' },
  { de: 'Ich verstehe das nicht. Können Sie das wiederholen?', ar: 'لا أفهم هذا. هل يمكنك التكرار؟', hint: 'عبارتك المنقذة في كل محادثة' },
  { de: 'Wie viel kostet das?', ar: 'كم يكلف هذا؟', hint: 'في كل محل وسوق' },
  { de: 'Ich möchte einen Termin vereinbaren.', ar: 'أريد حجز موعد.', hint: 'مطلوبة عند الطبيب والدوائر الحكومية' },
  { de: 'Könnten Sie mir bitte helfen?', ar: 'هل يمكنكم مساعدتي من فضلكم؟', hint: 'طلب مساعدة بأدب' },
  { de: 'Das macht insgesamt zwölf Euro fünfzig.', ar: 'المجموع اثنا عشر يورو وخمسون سنتاً.', hint: 'عند الدفع في المتجر — استمع لها جيداً' },
  { de: 'Haben Sie das in einer anderen Größe?', ar: 'هل لديكم هذا بمقاس آخر؟', hint: 'في محلات الملابس' },
  { de: 'Ich bin gerade auf dem Weg.', ar: 'أنا في طريقي الآن.', hint: 'رسالة يومية شائعة بين الأصدقاء' },
  { de: 'Sprechen Sie Englisch oder Arabisch?', ar: 'هل تتحدث الإنجليزية أو العربية؟', hint: 'مفيدة عند صعوبة التوضيح' },
  { de: 'Wie spät ist es?', ar: 'كم الساعة؟', hint: 'السؤال الأكثر تكراراً في النقل العام' },
  { de: 'Ich muss leider los. Bis später!', ar: 'يجب أن أذهب للأسف. إلى اللقاء لاحقاً!', hint: 'لمسة أنيقة لإنهاء اللقاء' },
  { de: 'Gibt es hier WLAN? Wie ist das Passwort?', ar: 'هل يوجد إنترنت هنا؟ ما كلمة المرور؟', hint: 'في المقاهي والمكتبات' },
  { de: 'Ich hätte gerne die Rechnung, bitte.', ar: 'أريد الفاتورة من فضلك.', hint: 'في المطعم عند الانتهاء' },
  { de: 'Alles klar, wir sehen uns morgen!', ar: 'تمام، نراك غداً!', hint: 'من أسهل عبارات الود اليومية' },
  { de: 'Der Zug hat leider zwanzig Minuten Verspätung.', ar: 'القطار متأخر عشرين دقيقة للأسف.', hint: 'جملة ستسمعها كثيراً في المحطات' },
  { de: 'Kann ich mit Karte zahlen?', ar: 'هل يمكنني الدفع بالبطاقة؟', hint: 'مهمة — بعض المحلات لا تقبل النقد' },
  { de: 'Ich habe den verpassten Anruf gesehen. Kannst du zurückrufen?', ar: 'رأيت المكالمة الفائتة. هل تعيد الاتصال؟', hint: 'محادثة هاتفية يومية' },
  { de: 'Wie ist das Wetter heute bei dir?', ar: 'كيف الطقس اليوم عندك؟', hint: 'افتتاحية محادثة كلاسيكية' },
  { de: 'Ich freue mich auf das Wochenende.', ar: 'أتشوق لعطلة نهاية الأسبوع.', hint: 'تعبير عن التطلع المستخدم يومياً' },
  { de: 'Wo kann ich das hier abholen?', ar: 'أين يمكنني استلام هذا؟', hint: 'عندي نقاط الاستلام والبريد' },
  { de: 'Bitte melden Sie sich, wenn Sie Fragen haben.', ar: 'من فضلك تواصل معي إن كانت لديك أسئلة.', hint: 'عبارة رسمية شائعة في بيئة العمل' },
  { de: 'Kannst du bitte die Musik leiser stellen?', ar: 'هل يمكنك خفض الموسيقى قليلاً؟', hint: 'في السكن المشترك WG — مفردات منزلية' },
  { de: 'Ich schicke dir die Adresse gleich per WhatsApp.', ar: 'سأرسل لك العنوان فوراً عبر واتساب.', hint: 'تنظيم اللقاءات' },
  { de: 'Zahlen Sie bar oder mit Karte?', ar: 'تدفع نقداً أم بالبطاقة؟', hint: 'سؤال الكاشير الجاهز' },
  { de: 'Schade, dass ich es nicht schaffen kann.', ar: 'من المؤسف أنني لن أتمكن من الحضور.', hint: 'اعتذار مهذب عن دعوة' },
  { de: 'Können wir einen anderen Termin finden?', ar: 'هل يمكننا إيجاد موعد آخر؟', hint: 'إعادة جدولة بأسلوب مهذب' },
  { de: 'Ich muss noch ein paar Lebensmittel einkaufen.', ar: 'يجب أن أشتري بعض المواد الغذائية بعد.', hint: 'مهام التسوق اليومية' },
  { de: 'Der Aufzug ist kaputt. Wir müssen die Treppe nehmen.', ar: 'المصعد معطل. علينا أن نستخدم السلم.', hint: 'مفردات المبنى والصيانة' },
  { de: 'Entschuldigung, dieser Platz ist hier frei?', ar: 'عفواً، هل هذا المقعد فارغ؟', hint: 'في القطار والحافلة والمقهى' },
  { de: 'Ich habe heute viel zu tun — später vielleicht.', ar: 'عندي الكثير اليوم — ربما لاحقاً.', hint: 'رفض مؤقت بأدب' },
  { de: 'Wo bekomme ich das Arzneimittel ohne Rezept?', ar: 'أين أجد هذا الدواء بدون وصفة؟', hint: 'في الصيدلية Apotheke' },
  { de: 'Was empfehlen Sie hier?', ar: 'ماذا تنصحني هنا؟', hint: 'في المطعم — تعبير محبب دائماً' },
  { de: 'Mein Deutsch ist noch nicht perfekt, aber ich lerne jeden Tag.', ar: 'ألمانيّتي ليست مثالية بعد، لكني أتعلم كل يوم.', hint: 'جملة يحبها الألمان ويشجعونك بعدها' },
  { de: 'Kannst du mir das kurz zeigen?', ar: 'هل يمكنك أن تشرح لي هذا بسرعة؟', hint: 'لطلب شرح عملي سريع' },
  { de: 'Ich bin nur für kurze Zeit hier.', ar: 'أنا هنا لفترة قصيرة فقط.', hint: 'عند التعارف' },
  { de: 'Wie kann ich das online ummelden?', ar: 'كيف أغير العنوان إلكترونياً؟', hint: 'مفيدة في دائرة التسجيل Anmeldung' },
  { de: 'Frohe Weihnachten und einen guten Rutsch!', ar: 'عيد ميلاد مجيد ورأس سنة سعيدة!', hint: 'أشهر تهنئة موسمية في ألمانيا' },
];

/** Pick the phrase for a given calendar day (stable rotation, UTC day key). */
export function phraseOfDay(dateKey?: string): DailyPhrase {
  const key = dateKey || new Date().toISOString().slice(0, 10);
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return DAILY_PHRASES[hash % DAILY_PHRASES.length];
}
