// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { setOwn } from '../src/content/page/fit';

describe('declarations of ours in a style attribute', () => {
  it('adds, replaces and takes away only its own', () => {
    const el = document.createElement('a');
    el.setAttribute('style', 'color: red; font-family: Arial !important');
    setOwn(el, 'font-size', '17.60px');
    expect(el.getAttribute('style')).toBe('color: red; font-family: Arial !important; font-size: 17.60px !important');
    setOwn(el, 'font-size', '16.50px');
    expect(el.getAttribute('style')).toBe('color: red; font-family: Arial !important; font-size: 16.50px !important');
    setOwn(el, 'font-size', null);
    expect(el.getAttribute('style')).toBe('color: red; font-family: Arial !important');
  });

  it('removes the attribute when nothing is left', () => {
    const el = document.createElement('a');
    setOwn(el, 'transition', 'none');
    expect(el.getAttribute('style')).toBe('transition: none !important');
    setOwn(el, 'transition', null);
    expect(el.hasAttribute('style')).toBe(false);
  });
});
