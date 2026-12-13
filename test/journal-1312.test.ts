import { describe, expect, it } from 'vitest';
import { decodeEntities, detectScript, stripPoints } from '../src/lib/lang';
import { prepare, restoreMarks, wholeTerm } from '../src/lib/glossary';

// lines of the Chrome journal of 13.12.2026 (public site labels) and of the Tirgum 1.0.12 journal
describe('journal of 13.12.2026', () => {
  it('Hebrew with Latin names is Hebrew; plain English with one Hebrew word stays English', () => {
    expect(detectScript('Bambu Lab לוגו')).toBe('he');
    expect(detectScript('Enable פרסום')).toBe('he');
    expect(detectScript('יכולת סנכרון מלאה עם Bambu Studio ו-Bambu Handy')).toBe('he');
    expect(detectScript('דוא"ל: someone@example.org')).toBe('he');
    expect(detectScript('Call Maccabi at מכבי today please')).toBe('en');
  });

  it('points go before the models', () => {
    expect(stripPoints('לְחַץ אֶנְטֵר לְנִוּוּט מִקְלֶדֶת')).toBe('לחץ אנטר לנווט מקלדת');
    expect(stripPoints('שנה צבע לסָגוֹל')).toBe('שנה צבע לסגול');
  });

  it('character references in an attribute are decoded', () => {
    expect(decodeEntities('Сохранить объект &quot;ג׳ימבו&quot; &amp; עוד')).toBe('Сохранить объект "ג׳ימבו" & עוד');
  });

  it('Latin and Cyrillic words inside Hebrew go as marks and come back as they were', () => {
    const p = prepare('Bambu Lab לוגו', false);
    expect(p.text).toBe('"9301" לוגו');
    expect(restoreMarks('Логотип 9301', p.marks, false)).toBe('Логотип Bambu Lab');
    const q = prepare('רמקול אלחוטי נייד JBL Flip 7 במהדורה מוגבלת Tomorrowland', false);
    expect(q.text).toBe('רמקול אלחוטי נייד 9301 במהדורה מוגבלת 9302');
    expect(restoreMarks('Портативная колонка 9301 ограниченной серии 9302', q.marks, false))
      .toBe('Портативная колонка JBL Flip 7 ограниченной серии Tomorrowland');
    const r = prepare('Поделиться объектом "ג׳ימבו־רבין מחכים לכם"', false);
    expect(r.text.startsWith('"9301"')).toBe(true);
    expect(r.marks[0].ru).toBe('Поделиться объектом');
  });

  it('Morning and the allocation number come from the dictionary', () => {
    const p = prepare('לחבר את החשבון במורנינג', false);
    expect(p.text).toBe('לחבר את החשבון ב 9301');
    expect(restoreMarks('Подключить счёт в 9301', p.marks, false)).toBe('Подключить счёт в Morning');
    const q = prepare('האם כל חשבונית חייבת מספר הקצאה?', false);
    expect(restoreMarks('Нужен ли каждому счёту 9301?', q.marks, false)).toBe('Нужен ли каждому счёту номер распределения?');
    expect(wholeTerm('תקבולים')).toBe('Поступления');
  });

  it('«году» after a mark goes', () => {
    // in Chrome the cities are words for speech, so a term for any register shows it
    const p = prepare('ההרשאה במורנינג תפוג', false);
    expect(restoreMarks('Разрешение в 9301 году истечёт', p.marks, false)).toBe('Разрешение в Morning истечёт');
  });
});
