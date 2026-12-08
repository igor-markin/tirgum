import { describe, expect, it } from 'vitest';
import { detectScript, pairsFor, toPieces } from '../src/lib/lang';
import { mb, pairTitle } from '../src/lib/format';

describe('detectScript', () => {
  it('finds Hebrew, English, Russian and other', () => {
    expect(detectScript('קופת החולים מזמינה אתכם')).toBe('he');
    expect(detectScript('Please enter your ID number')).toBe('en');
    expect(detectScript('Привет, как дела')).toBe('ru');
    expect(detectScript('こんにちは世界')).toBe('other');
    expect(detectScript('12:30, 42 ₪')).toBe('other');
  });
  it('lets the majority script win in mixed text', () => {
    expect(detectScript('התור שלכם ב-Maccabi נקבע ליום ראשון')).toBe('he');
    expect(detectScript('Call Maccabi at מכבי today please')).toBe('en');
  });
  it('maps sources to model pairs (Hebrew goes through English)', () => {
    expect(pairsFor('he')).toEqual(['heen', 'enru']);
    expect(pairsFor('he', 'big')).toEqual(['heen-big', 'enru']);
    expect(pairsFor('en', 'big')).toEqual(['enru']);
    expect(pairsFor('en')).toEqual(['enru']);
  });
});

describe('format', () => {
  it('writes megabytes with a decimal comma', () => {
    expect(mb(22622256)).toBe('22,6 МБ');
    expect(mb(57800000)).toBe('57,8 МБ');
  });
  it('names pairs like the mockups', () => {
    expect(pairTitle('he', 'en')).toBe('Иврит → английский');
    expect(pairTitle('en', 'ru')).toBe('Английский → русский');
  });
});

describe('toPieces', () => {
  it('joins lines the page wrapped and keeps sentence ends and paragraphs', () => {
    const text = 'Set the record straight.\nBetween the information\nand the decision.\nDefacta turns any text\ninto a foundation.\n\nNot an AI fact-checker. Data structuring.';
    expect(toPieces(text)).toEqual([
      ['Set the record straight.', 'Between the information and the decision.', 'Defacta turns any text into a foundation.'],
      ['Not an AI fact-checker. Data structuring.'],
    ]);
  });
  it('keeps a last line without a full stop and drops empty lines', () => {
    expect(toPieces('  שלום  \n\n\n  עולם\nומלואו ')).toEqual([['שלום'], ['עולם ומלואו']]);
  });
});
