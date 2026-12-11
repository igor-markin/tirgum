import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { termsAmongNumbers, wholeTerm, withHints } from '../src/lib/glossary';

describe('glossary of government terms', () => {
  it('a term alone gets the Russian from the list', () => {
    expect(wholeTerm('תעודת זהות')).toBe('Теудат зеут');
    expect(wholeTerm('  איתור לשכה ')).toBe('Найти отделение');
    expect(wholeTerm('האזור האישי')).toBe('Личный кабинет');
    expect(wholeTerm('מספר תעודת זהות:')).toBe('Номер теудат зеут:');
    expect(wholeTerm('תאריך לידה: ')).toBe('Дата рождения:');
    expect(wholeTerm('נשוי')).toBe('Женат');
    expect(wholeTerm('הגשת תביעות')).toBe('Подача заявлений на пособия');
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

  it('the terms are the shared dictionary (tirgum-core), not a list of our own', () => {
    // «Налоговые баллы» and «Расчётный листок» are the dictionary's choice (tirgum-core dict/DECISIONS.md)
    expect(wholeTerm('נקודות זיכוי')).toBe('Налоговые баллы (некудот зикуй)');
    expect(wholeTerm('תלוש משכורת')).toBe('Расчётный листок');
    expect(wholeTerm('רשות האוכלוסין')).toBe('Управление населения и иммиграции');
    // a key with a dot or a bracket, which the matcher of the dictionary leaves out, still works
    expect(wholeTerm('ת.ז.')).toBe('Теудат зеут');
    expect(wholeTerm('מספר ת.ז.:')).toBe('Номер теудат зеут:');
    expect(wholeTerm('צפייה בפרטי דוח (כולל תמונות)')).toBe('Просмотр штрафа (с фотографиями)');
  });

  it('the article before a term alone is allowed', () => {
    expect(wholeTerm('הביטוח הלאומי')).toBeNull();
    expect(wholeTerm('הארנונה')).toBe('Арнона');
    expect(wholeTerm('האזור אישי')).toBe('Личный кабинет');
  });

  it('a term the dictionary has only for speech is not used here', () => {
    expect(withHints('האזור האישי בשירות התעסוקה', false)).toBe('personal account ב-Employment Service');
    expect(withHints('מרשם רופא', false)).toBe('מרשם רופא');
  });

  it('every row of the dictionary read here has Russian and Hebrew', () => {
    const rows = readFileSync(new URL('../src/lib/core/terms.tsv', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.split('\t'));
    for (const r of rows) {
      expect(r[0]).toMatch(/^[א-ת]/);
      expect(r[1] || r[2]).toBeTruthy();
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

describe('terms among numbers (ps.btl.gov.il, 08.12)', () => {
  it('puts the terms in Russian and keeps the numbers', () => {
    expect(termsAmongNumbers('01/01/1980 (גיל: 46.11)', true)).toBe('01/01/1980 (Возраст: 46.11)');
    expect(termsAmongNumbers('<b data-t="0">גיל:</b> 46', true)).toBe('<b data-t="0">Возраст:</b> 46');
  });
  it('leaves a sentence to the engine', () => {
    expect(termsAmongNumbers('בגיל 46 הוא עבר', true)).toBeNull();
    expect(termsAmongNumbers('46.11', true)).toBeNull();
  });
});
