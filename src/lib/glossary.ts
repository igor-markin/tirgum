// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Glossary of Israeli government terms (Igor, 07.12: a glossary applied before translation). The models get many
// of them wrong: תעודת זהות became «Удостоверенная личность», האזור האישי «заблухие». Two ways in,
// both before the engine, both plain code:
// - a text that is a term and nothing else (a menu item, a button, a field's placeholder) gets
//   the Russian from the list, without the engine;
// - inside a sentence, a term with an English hint is replaced by that English. Hebrew → Russian
//   goes through English anyway, and the English → Russian model then puts the term in the right
//   case («Подключиться к личному кабинету», «Connect to the personal account»). Only hints checked on the models are listed: some
//   English words pass through untranslated («Скачать payslip», «Download payslip»), so most terms have none.
// Russian put into Hebrew text, or empty placeholders, came out garbled (07.12), so neither is used.

export interface Term {
  /** forms as written on sites, without prefix letters (ה ב ל מ ו ש כ are added by the matcher) */
  he: string[];
  /** the whole text when the text is this term alone */
  ru: string;
  /** English the models translate well in a sentence; none: the sentence is left to the models */
  en?: string;
}

export const GLOSSARY: Term[] = [
  { he: ['אזור אישי', 'איזור אישי', 'אזור האישי', 'איזור האישי'], ru: 'Личный кабинет', en: 'personal account' },
  { he: ['התחברות לאזור האישי', 'כניסה לאזור האישי', 'התחברות לאיזור האישי', 'כניסה לאיזור האישי'], ru: 'Вход в личный кабинет' },
  { he: ['שירות התעסוקה', 'שרות התעסוקה'], ru: 'Служба занятости', en: 'Employment Service' },
  { he: ['תעודת זהות', 'ת.ז.', 'ת"ז', 'ת.ז'], ru: 'Теудат зеут' },
  { he: ['מספר תעודת זהות', 'מספר ת.ז.', 'מספר ת"ז'], ru: 'Номер теудат зеут' },
  { he: ['ביטוח לאומי', 'המוסד לביטוח לאומי'], ru: 'Битуах Леуми' },
  { he: ['איתור לשכה', 'איתור לשכות', 'איתור סניף', 'איתור סניפים'], ru: 'Найти отделение' },
  { he: ['דמי אבטלה'], ru: 'Пособие по безработице', en: 'unemployment benefits' },
  { he: ['הבטחת הכנסה'], ru: 'Пособие по обеспечению дохода' },
  { he: ['דמי לידה'], ru: 'Пособие по родам', en: 'maternity benefits' },
  { he: ['קצבת ילדים'], ru: 'Детское пособие', en: 'child allowance' },
  { he: ['קצבת זקנה'], ru: 'Пенсия по старости' },
  { he: ['רשות המסים', 'רשות המיסים'], ru: 'Налоговое управление' },
  { he: ['מס הכנסה'], ru: 'Подоходный налог' },
  { he: ['נקודות זיכוי'], ru: 'Налоговые льготы (некудот зикуй)' },
  { he: ['תלוש שכר', 'תלוש משכורת', 'תלושי שכר'], ru: 'Расчётный лист' },
  { he: ['קופת חולים', 'קופות חולים'], ru: 'Больничная касса' },
  { he: ['רשות האוכלוסין וההגירה', 'רשות האוכלוסין'], ru: 'Управление по делам населения и иммиграции' },
  { he: ['משרד העלייה והקליטה', 'משרד העליה והקליטה', 'משרד הקליטה'], ru: 'Министерство алии и интеграции' },
  { he: ['סל קליטה'], ru: 'Корзина абсорбции' },
  { he: ['ארנונה'], ru: 'Арнона' },
  { he: ['הוראת קבע'], ru: 'Постоянное поручение' },
  { he: ['קוד אימות'], ru: 'Код подтверждения' },
  { he: ['טלפון נייד'], ru: 'Мобильный телефон' },
  { he: ['הזדהות'], ru: 'Идентификация' },
  { he: ['התנתק', 'התנתקות'], ru: 'Выйти' },
  { he: ['הישאר מחובר', 'הישאר/י מחובר/ת'], ru: 'Остаться в системе' },
  { he: ['חפש באתר', 'חיפוש באתר'], ru: 'Поиск по сайту' },
  { he: ['מחפשי עבודה'], ru: 'Ищущим работу' },
  { he: ['מכרזים'], ru: 'Тендеры' },
  { he: ['פנייה ציבורית', 'פניות הציבור', 'פניית ציבור'], ru: 'Обращения граждан' },
  { he: ['פיצויי פיטורין', 'פיצויי פיטורים'], ru: 'Выходное пособие' },
  { he: ['דמי הבראה'], ru: 'Оплата отдыха (дмей авраа)' },
  { he: ['התחברות דרך חשבון שירות התעסוקה'], ru: 'Вход через учётную запись Службы занятости' },
  { he: ['ליצירת משתמש', 'יצירת משתמש'], ru: 'Создать пользователя' },
  // the tax authority (07.12)
  { he: ['אישורים לצורך ניכוי מס'], ru: 'Справки для вычета налога' },
  { he: ['מערכת מבזק'], ru: 'Система «Мивзак»' },
  // parking fines: here דוח is a fine, not a report (Karmiel, 07.12)
  { he: ['תשלום דוח', 'תשלום דוחות', 'תשלום דוח חניה'], ru: 'Оплата штрафа' },
  { he: ['בקשה לביטול דוח'], ru: 'Запрос на отмену штрафа' },
  { he: ['בקשה להסבת דוח'], ru: 'Запрос на перевод штрафа на другого водителя' },
  { he: ['צפייה בפרטי דוח', 'צפייה בפרטי דוח (כולל תמונות)'], ru: 'Просмотр штрафа (с фотографиями)' },
  { he: ['דוח חניה', 'דוחות חניה'], ru: 'Штраф за парковку' },
  // Bituah Leumi personal area, ps.btl.gov.il (Igor's screenshots, 08.12): «Вывод», «Коллекция»,
  // «Жендание», «Подача иткновений» before
  { he: ['יציאה'], ru: 'Выход' },
  { he: ['אישורים'], ru: 'Справки' },
  { he: ['ועדות רפואיות'], ru: 'Медкомиссии' },
  { he: ['מסמכים נדרשים'], ru: 'Нужные документы' },
  { he: ['מסמכים שהתקבלו'], ru: 'Полученные документы' },
  { he: ['העלאת מסמכים'], ru: 'Загрузить документы' },
  { he: ['הגשת תביעות', 'הגשת תביעה'], ru: 'Подача заявлений на пособия' },
  { he: ['גבייה', 'גביה'], ru: 'Взыскание взносов' },
  { he: ['פניות קודמות לאינטרנט'], ru: 'Прежние обращения через интернет' },
  { he: ['פעולות באתר'], ru: 'Действия на сайте' },
  { he: ['שירות אישי'], ru: 'Личный кабинет' },
  { he: ['אתר ראשי'], ru: 'Главный сайт' },
  { he: ['נתוני ביטוח'], ru: 'Страховые данные' },
  { he: ['פרטים אישיים'], ru: 'Личные данные' },
  { he: ['צור קשר'], ru: 'Связаться' },
  { he: ['לעדכון פרטי התקשרות', 'עדכון פרטי התקשרות'], ru: 'Обновить контактные данные' },
  { he: ['תאריך לידה'], ru: 'Дата рождения' },
  { he: ['גיל'], ru: 'Возраст', en: 'age' }, // «(גיל: 46.11)» was «(возрок: 46.11)»
  { he: ['מצב אישי', 'מצב משפחתי'], ru: 'Семейное положение' },
  { he: ['נשוי'], ru: 'Женат' },
  { he: ['נשואה'], ru: 'Замужем' },
  { he: ['רווק'], ru: 'Холост' },
  { he: ['רווקה'], ru: 'Не замужем' },
  { he: ['גרוש'], ru: 'Разведён' },
  { he: ['גרושה'], ru: 'Разведена' },
  { he: ['אלמן'], ru: 'Вдовец' },
  { he: ['אלמנה'], ru: 'Вдова' },
  { he: ['כתובת משרד הפנים'], ru: 'Адрес по МВД (прописка)' },
  { he: ['כתובת למשלוח דואר'], ru: 'Почтовый адрес' },
  { he: ['כתובת דואר אלקטרוני', 'דואר אלקטרוני'], ru: 'Электронная почта' },
];

const HEB = 'א-ת';
const PREFIX = `(?:[ושכ]?[הבלמ]?|[ושכ])`;
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');

/** Text a term alone is compared by: no outer spaces, no trailing colon or asterisk, one space. */
const bare = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\s*[:*]+$/, '').trim();
/** The colon or asterisk after a term, kept in the Russian: «Дата рождения:» stays a label. */
const tail = (s: string) => (s.replace(/\s+$/, '').match(/[:*]+$/) ?? [''])[0];

const WHOLE = new Map<string, string>();
for (const t of GLOSSARY) for (const h of t.he) {
  WHOLE.set(h, t.ru);
  if (!h.startsWith('ה')) WHOLE.set('ה' + h, t.ru);
}

/** Terms with a hint, longest form first, so a longer term wins over one inside it. */
const HINTS = GLOSSARY.flatMap((t) => (t.en ? t.he.map((h) => ({ h, en: t.en! })) : [])).sort((a, b) => b.h.length - a.h.length);
const HINT_RE = HINTS.length
  ? new RegExp(`(^|[^${HEB}])(${PREFIX})(${HINTS.map((x) => escRe(x.h)).join('|')})(?![${HEB}])`, 'g')
  : null;
const HINT_OF = new Map(HINTS.map((x) => [x.h, x.en]));

const plainText = (s: string) => s.replace(/<[^>]*>/g, '');

/** The Russian for a text that is one glossary term and nothing else, else null. */
export function wholeTerm(text: string): string | null {
  const plain = bare(text.replace(/<[^>]*>/g, ''));
  if (!plain) return null;
  const ru = WHOLE.get(plain);
  if (!ru) return null;
  // keep the page's own tags around the term (a link, bold, an icon before it): the Russian goes
  // where the text was
  if (!/<[^>]*>/.test(text)) return ru + tail(plainText(text));
  const open = text.match(/^\s*((?:<[^/][^>]*>\s*|<\/[^>]+>\s*)*)/)![1];
  const close = text.match(/((?:\s*<[^>]+>)*)\s*$/)![1];
  const inner = text.slice(open.length, text.length - close.length);
  // one run of text inside the tags: a term split over two elements is left to the engine
  return !/</.test(inner) && bare(inner) === plain ? open.trim() + (open.trim() && /<\/?span[^>]*>$/.test(open.trim()) ? ' ' : '') + ru + tail(inner) + close.trim() : null;
}

/** Every form of every term, longest first, as a whole word. */
const ALL_RE = new RegExp(`(^|[^${HEB}])(${[...WHOLE.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|')})(?![${HEB}])`, 'g');

/**
 * A text whose only words are glossary terms, among numbers and signs: «01/01/1980 (גיל: 46.11)».
 * The terms are put in Russian and the rest stays, without the engine: on «(age: 46.11)» it said
 * «(возрок: 46.11)» (ps.btl.gov.il, 08.12). Null when any other word is there.
 */
export function termsAmongNumbers(text: string, html: boolean): string | null {
  const parts = html ? text.split(/(<[^>]*>)/) : [text];
  const words = parts.filter((_, i) => i % 2 === 0).join(' ').replace(/&\w+;/g, ' ');
  if (!/[\u0590-\u05FF]/.test(words) || /\p{L}/u.test(words.replace(ALL_RE, '$1'))) return null;
  return parts.map((part, i) => (i % 2 ? part : part.replace(ALL_RE, (_m, before: string, term: string) => before + WHOLE.get(term)!))).join('');
}

/**
 * Terms with a hint inside a sentence, replaced by English. In HTML only text between tags is
 * touched. A prefix letter stays, joined by a hyphen, as Hebrew writes it before Latin: ל-.
 */
export function withHints(text: string, html: boolean): string {
  if (!HINT_RE) return text;
  const one = (s: string) => s.replace(HINT_RE!, (_m, before: string, prefix: string, term: string) => {
    // the definite article is the English model's to add
    const p = prefix.replace(/ה$/, '');
    return `${before}${p ? p + '-' : ''}${HINT_OF.get(term)}`;
  });
  return html ? text.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : one(part))).join('') : one(text);
}
