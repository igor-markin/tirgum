import { describe, expect, it } from 'vitest';
import { GLOSSARY, wholeTerm, withHints } from '../src/lib/glossary';

describe('glossary of government terms', () => {
  it('a term alone gets the Russian from the list', () => {
    expect(wholeTerm('תעודת זהות')).toBe('Теудат зеут');
    expect(wholeTerm('  איתור לשכה ')).toBe('Найти отделение');
    expect(wholeTerm('האזור האישי')).toBe('Личный кабинет');
    expect(wholeTerm('מספר תעודת זהות:')).toBe('Номер теудат зеут');
    expect(wholeTerm('תעודת זהות של הילד')).toBeNull();
    expect(wholeTerm('')).toBeNull();
  });

  it('keeps the page tags around a term alone', () => {
    expect(wholeTerm('<b data-t="0">אזור אישי</b>')).toBe('<b data-t="0">Личный кабинет</b>');
    expect(wholeTerm('<a data-t="0">אזור</a> <b data-t="1">אישי</b>')).toBeNull();
  });

  it('a term in a sentence becomes its English hint, the prefix letter kept', () => {
    expect(withHints('הרשמה לאזור האישי אינה מהווה רישום בלשכה', false)).toBe('הרשמה ל-personal account אינה מהווה רישום בלשכה');
    expect(withHints('האזור האישי בשירות התעסוקה', false)).toBe('personal account ב-Employment Service');
    expect(withHints('מידע על דמי לידה', false)).toBe('מידע על maternity benefits');
  });

  it('does not touch a longer word or the inside of tags', () => {
    expect(withHints('אזור אישיות', false)).toBe('אזור אישיות');
    expect(withHints('<a data-t="0" title="אזור אישי">כניסה לאזור האישי</a>', true)).toBe('<a data-t="0" title="אזור אישי">כניסה ל-personal account</a>');
  });

  it('every term has Hebrew forms and Russian', () => {
    for (const t of GLOSSARY) {
      expect(t.he.length).toBeGreaterThan(0);
      expect(t.ru).toMatch(/[а-яё]/i);
      for (const h of t.he) expect(h).toMatch(/^[א-ת]/);
    }
  });
});

describe('glossary: icons and parking fines (07.12)', () => {
  it('a term next to an icon placeholder is still a term alone', () => {
    expect(wholeTerm('<span data-t="0"></span>אזור אישי')).toBe('<span data-t="0"></span> Личный кабинет');
    expect(wholeTerm('<a data-t="0"><span data-t="1"></span> אזור אישי</a>')).toBe('<a data-t="0"><span data-t="1"></span> Личный кабинет</a>');
    expect(wholeTerm('אזור אישי<span data-t="0"></span>')).toBe('Личный кабинет<span data-t="0"></span>');
  });

  it('here דוח is a fine', () => {
    expect(wholeTerm('תשלום דוח')).toBe('Оплата штрафа');
    expect(wholeTerm('בקשה לביטול דוח')).toBe('Запрос на отмену штрафа');
    expect(wholeTerm('צפייה בפרטי דוח (כולל תמונות)')).toBe('Просмотр штрафа (с фотографиями)');
  });
});
