// The words' face, picked by the player in the song card (Aa): "mono" (typewriter, fixed width) or "sans" (Rubik).
// Kept on <html data-lyfont> so every sheet follows it: the song card, play mode and the live screen.
import { K } from './config.js';

const KEY = K('lyricsFont');
export const FONTS = [['mono', 'מכונת כתיבה'], ['sans', 'רגיל · Rubik']];
export function lyricsFont() { try { return localStorage.getItem(KEY) === 'sans' ? 'sans' : 'mono'; } catch (e) { return 'mono'; } }
export function setLyricsFont(f) {
  try { localStorage.setItem(KEY, f); } catch (e) { /* this view only */ }
  document.documentElement.dataset.lyfont = f;
}
document.documentElement.dataset.lyfont = lyricsFont();
