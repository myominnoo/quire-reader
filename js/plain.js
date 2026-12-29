// Writing styles for AI answers. Small models rarely know "ASD-STE100" by name, so the principles are spelled out here,
// in Quire's own words, and each answer is then measured. An answer that breaks the rules is sent back once with the sentences to fix.
import { $$ } from './dom.js';
import * as prefs from './prefs.js';
const PLAIN = `Write in plain English:
- Put the main point first.
- Use short, common words. Explain any special term the first time you use it.
- Keep each sentence under 25 words, with one idea in it.
- Say who does what. Prefer "The heart pumps blood" to "Blood is pumped".
- Leave out filler, idioms and jargon.`;
const STE = `Follow these controlled-English rules:
- Write one idea in each sentence. Use at most 20 words.
- Use the active voice. Name who or what does the action.
- Use only simple tenses: "it moves", "it moved", "it will move". Do not use "has been moving".
- Use one word for one meaning, and use the same word for the same thing every time.
- Do not put more than three nouns together.
- Keep words such as "the", "a" and "that". Do not use contractions such as "don't".
- Give an instruction as a command: "Turn the page."
- Use at most six sentences in a paragraph. Use a list for steps.
Example. Before: "Having been subjected to sustained pressure, the valve may subsequently exhibit leakage." After: "The valve was under pressure for a long time. The valve can leak."`;
export const ABOUT = 'If the reader asks: ASD-STE100, or Simplified Technical English, is a controlled form of English first made for aircraft maintenance manuals. It has writing rules and a dictionary of approved words, so that readers everywhere understand a text in one way.';
let on = { plain: false, ste: false, ...prefs.get('style', {}) };
const SWAPS = {
  utilise: 'use',
  utilize: 'use',
  commence: 'start',
  terminate: 'end',
  endeavour: 'try',
  endeavor: 'try',
  facilitate: 'help',
  subsequently: 'then',
  'prior to': 'before',
  'in order to': 'to',
  'due to the fact that': 'because',
  'with regard to': 'about',
  nevertheless: 'but',
  furthermore: 'also',
  necessitate: 'need',
  ascertain: 'find out',
  approximately: 'about',
  demonstrate: 'show',
  'in the event that': 'if',
  'a number of': 'some',
  sufficient: 'enough',
  elucidate: 'explain',
  aforementioned: 'this'
};
export const active = () => on.plain || on.ste;
export const rules = () => active() ? [
  on.plain && PLAIN,
  on.ste && STE,
  'These rules apply when you answer in English. Do not mention the rules. Quotations from the book stay as they are.'
].filter(Boolean).join('\n\n') : '';

const sentences = t =>
  t.replace(/```[\s\S]*?```/g, ' ')
    .split(/\n+/)
    .flatMap(
      l => l.replace(/^\s*([-*+•]|\d+[.)])\s+|^#+\s*/, '').split(/(?<=[.!?]["'”’)*]*)\s+(?=["'“‘(*]*[\p{Lu}\d])/u)
    )
    .map(s => s.trim())
    .filter(Boolean);
// What breaks the chosen rules. Quoted words are the book's, so they do not count.
export function faults(text) {
  if ((text.match(/[a-z]/gi) || []).length < text.replace(/\s/g, '').length * .6) return []; // not in English letters
  const most = on.ste ? 20 : 25, out = [];
  for (const s of sentences(text)) {
    const own = s.replace(/["“][^"”]*["”]/g, 'quotation'),
      n = own.split(/\s+/).filter(w => /[\p{L}\d]/u.test(w)).length,
      why = [];
    if (n > most) why.push(`${n} words; use at most ${most}`);
    if (on.ste && /\b(has|have|had)\s+been\s+\w+ing\b/i.test(own)) why.push('use a simple tense');
    if (on.ste && /\b\w+(n['’]t|['’](re|ve|ll))\b/i.test(own)) why.push('do not use contractions');
    for (const [a, b] of Object.entries(SWAPS)) if (
      new RegExp(`\\b${a}\\b`, 'i').test(own)
    ) why.push(`write "${b}", not "${a}"`);
    if (why.length) out.push({ s, why });
  }
  return out;
}
export const fix = list =>
  `Rewrite your whole answer. Keep its meaning, facts and quotations. Change these sentences, and split a long one into two or three:\n${list.slice(0, 8).map(f => `- "${f.s}" (${f.why.join('; ')})`).join('\n')}\n\nReply with the new answer only.`;

const boxes = $$('[data-style]'), show = () => boxes.forEach(b => { b.checked = !!on[b.dataset.style]; });
boxes.forEach(b => b.onchange = () => {
  on = { ...on, [b.dataset.style]: b.checked };
  prefs.save('style', on);
});
prefs.on('style', v => {
  on = { plain: false, ste: false, ...v };
  show();
});
show();
