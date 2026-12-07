import { describe, expect, it } from 'vitest';
import { families, russianFont, SANS } from '../src/content/page/font';

describe('font of the Russian text', () => {
  it('reads computed font lists', () => {
    expect(families('"Open Sans Hebrew", Arial, sans-serif')).toEqual(['Open Sans Hebrew', 'Arial', 'sans-serif']);
    expect(families("'Frank Ruhl Libre',serif")).toEqual(['Frank Ruhl Libre', 'serif']);
  });

  it('keeps a sans page font that ends in a sans family', () => {
    expect(russianFont('Rubik, sans-serif')).toBeNull();
    expect(russianFont('system-ui, -apple-system, "Segoe UI"')).toBeNull();
  });

  it('adds sans fonts after a Hebrew font that has no Cyrillic, instead of Times', () => {
    expect(russianFont('Heebo')).toBe('Heebo, ' + SANS);
    expect(russianFont('"Assistant"')).toBe('Assistant, ' + SANS);
  });

  it('never keeps serif fonts', () => {
    expect(russianFont('"Times New Roman"')).toBe(SANS);
    expect(russianFont('serif')).toBe(SANS);
    expect(russianFont('David, "Frank Ruhl Libre", serif')).toBe(SANS);
    expect(russianFont('Georgia, "PT Serif", Arial, sans-serif')).toBe('Arial, sans-serif');
    expect(russianFont('"Noto Serif Hebrew", Rubik')).toBe('Rubik, ' + SANS);
    expect(russianFont('"Alegreya Sans", sans-serif')).toBeNull();
    expect(russianFont('"Open Sans", cursive')).toBe('"Open Sans", ' + SANS);
  });
});
