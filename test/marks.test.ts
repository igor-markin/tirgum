import { describe, expect, it } from 'vitest';
import { prepare, restoreMarks, withHints } from '../src/lib/glossary';

describe('names of the dictionary as marks (inline-forced, register any)', () => {
  it('a name becomes a mark, a prefix stays apart, the Russian is put in after the translation', () => {
    const p = prepare('נפגשתי עם גדי איזנקוט אתמול', false);
    expect(p.text).toBe('נפגשתי עם 9301 אתמול');
    expect(p.marks).toHaveLength(1);
    expect(restoreMarks('Я встретился с 9301 вчера', p.marks, false)).toBe('Я встретился с Гади Айзенкотом вчера');
    const q = prepare('שלחתי מכתב לגדי איזנקוט', false);
    expect(q.text).toBe('שלחתי מכתב ל 9301');
    expect(restoreMarks('Я отправил письмо 9301', q.marks, false)).toBe('Я отправил письмо Гади Айзенкот');
    expect(restoreMarks('Я написал к 9301', q.marks, false)).toBe('Я написал к Гади Айзенкоту');
  });

  it('the article goes with the name', () => {
    expect(prepare('ראיתי את האדמו"ר מגור', false).text).toBe('ראיתי את 9301');
  });

  it('a name at the start goes in quotes, and the quotes go with the mark', () => {
    const p = prepare('גדי איזנקוט אמר אתמול', false);
    expect(p.text).toBe('"9301" אמר אתמול');
    expect(restoreMarks('Вчера "9301" сказал', p.marks, false)).toBe('Вчера Гади Айзенкот сказал');
    expect(restoreMarks('«9301» сказал', p.marks, false)).toBe('Гади Айзенкот сказал');
  });

  it('two names, numbered in order', () => {
    const p = prepare('גדי איזנקוט ופרידריך מרץ נפגשו', false);
    expect(p.text).toBe('"9301" ו 9302 נפגשו');
    expect(restoreMarks('"9301" и 9302 встретились', p.marks, false)).toBe('Гади Айзенкот и Фридрих Мерц встретились');
  });

  it('a mark lost or doubled gives null', () => {
    const p = prepare('נפגשתי עם גדי איזנקוט', false);
    expect(restoreMarks('Я встретился с ним', p.marks, false)).toBeNull();
    expect(restoreMarks('9301 и 9301', p.marks, false)).toBeNull();
  });

  it('HTML: only text between tags, the tags stay', () => {
    const p = prepare('<b data-t="0">גדי איזנקוט</b> אמר: <a data-t="1">ש"ס</a>', true);
    expect(p.text).toBe('<b data-t="0">"9301"</b> אמר: <a data-t="1">9302</a>');
    expect(restoreMarks('<b data-t="0">"9301"</b> сказал: <a data-t="1">9302</a>', p.marks, true))
      .toBe('<b data-t="0">Гади Айзенкот</b> сказал: <a data-t="1">ШАС</a>');
    // a number inside a tag is not a mark
    expect(restoreMarks('<a data-t="9301">9301</a> и 9302', p.marks, true)).toBe('<a data-t="9301">Гади Айзенкот</a> и ШАС');
  });

  it('terms made for speech are not used on a page', () => {
    // «מרשם» (recipe, prescription) is a term of register speech
    expect(prepare('קיבלתי מרשם מהרופא', false).text).toBe('קיבלתי מרשם מהרופא');
  });

  it('hints still work next to the names, and withHints leaves the names alone', () => {
    expect(prepare('גדי איזנקוט נכנס לאזור האישי', false).text).toBe('"9301" נכנס ל-personal account');
    expect(withHints('גדי איזנקוט נכנס לאזור האישי', false)).toBe('גדי איזנקוט נכנס ל-personal account');
    expect(prepare('נכנסתי לאזור האישי', false, false).text).toBe('נכנסתי ל-personal account');
  });

  it('a text with no name is not changed, and Hebrew points are left alone', () => {
    expect(prepare('שלום, מה שלומך?', false)).toEqual({ text: 'שלום, מה שלומך?', marks: [] });
    const pointed = 'גדי איזנקוט וגם אָזוֹר';
    expect(prepare(pointed, false).text).toBe(pointed);
  });
});
