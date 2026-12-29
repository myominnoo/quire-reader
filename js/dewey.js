// Dewey numbers: ten classes, each with ten divisions. The names here are Quire's own short labels.
import { $, el, icon } from './dom.js';
export const CLASSES = [
  'General works', 'Philosophy and psychology', 'Religion', 'Social sciences', 'Language', 'Science', 'Technology',
  'Arts and recreation', 'Literature', 'History and geography'
];
const NAMES = [
  [
    'General', 'Bibliographies', 'Libraries', 'Encyclopedias', '', 'Magazines', 'Associations and museums',
    'News media', 'Quotations', 'Rare books'
  ],
  [
    'Philosophy',
    'Metaphysics',
    'Knowledge',
    'Occult',
    'Schools of philosophy',
    'Psychology',
    'Logic',
    'Ethics',
    'Ancient and eastern philosophy',
    'Modern western philosophy'
  ],
  [
    'Religion', 'Philosophy of religion', 'Bible', 'Christianity', 'Christian practice', 'Christian orders',
    'Church and society', 'Church history', 'Christian denominations', 'Other religions'
  ],
  [
    'Social sciences', 'Population statistics', 'Politics', 'Economics', 'Law', 'Public administration',
    'Social services', 'Education', 'Trade and transport', 'Customs and folklore'
  ],
  [
    'Language', 'Linguistics', 'English language', 'German language', 'French language', 'Italian language',
    'Spanish and Portuguese', 'Latin', 'Greek', 'Other languages'
  ],
  [
    'Science', 'Mathematics', 'Astronomy', 'Physics', 'Chemistry', 'Earth sciences', 'Fossils', 'Biology', 'Plants',
    'Animals'
  ],
  [
    'Technology', 'Medicine', 'Engineering', 'Farming', 'Home and family', 'Management', 'Chemical engineering',
    'Manufacturing', 'Goods for specific uses', 'Building'
  ],
  [
    'Arts', 'Landscape and planning', 'Architecture', 'Sculpture', 'Drawing', 'Painting', 'Printmaking', 'Photography',
    'Music', 'Sports and games'
  ],
  [
    'Literature', 'American literature', 'English literature', 'German literature', 'French literature',
    'Italian literature', 'Spanish literature', 'Latin literature', 'Greek literature', 'Other literatures'
  ],
  [
    'History', 'Geography and travel', 'Biography', 'Ancient history', 'History of Europe', 'History of Asia',
    'History of Africa', 'History of North America', 'History of South America', 'History of other places'
  ],
];
// Every division as a folder name, such as "610 Medicine".
export const DIVISIONS = NAMES.map((row, c) => row.map((n, d) => n && `${c}${d}0 ${n}`).filter(Boolean));
const ALL = DIVISIONS.flat();
// Finer numbers with folders of their own, because they gather books their division would scatter.
const FINER = ['495 Burmese', '519 Statistics'];
export const GENERAL = '000 General', BURMESE = '495';
export const isDewey = dir => /^\d{3} \S/.test(dir);
export const real = n => /^\d{3}$/.test(n) && n !== '000' && ALL.some(a => a.startsWith(n.slice(0, 2)));
// The folder for a number: the reader's own folder with the same three digits, then the same two, then the division.
export function folderFor(n, dirs = []) {
  const d = String(n).match(/^\d{3}/)?.[0];
  if (!d) return null;
  const mine = dirs.filter(isDewey), by = k => list => list.find(x => x.startsWith(d.slice(0, k)));
  return by(3)(mine)
    || by(3)(FINER)
    || by(2)(mine.filter(x => !FINER.some(f => f.slice(0, 3) === x.slice(0, 3))))
    || by(2)(ALL)
    || null;
}
export const subject = n => {
  const d = String(n || '').match(/^\d{3}/)?.[0];
  return d ? (folderFor(d) || '').slice(4) : '';
};

/* The explanation, in a dialog */
const box = $('#dewey');
export function explain(dirs = []) {
  const mine = dirs.filter(isDewey).sort();
  $('#dewey-classes').replaceChildren(
    ...CLASSES.map(
      (name, c) => {
        const d = el('details'), s = el('summary'), ul = el('ul');
        s.append(el('b', '', `${c}00`), el('span', '', name));
        s.insertAdjacentHTML('beforeend', icon('chevron-down'));
        ul.append(
          ...[...new Set([...DIVISIONS[c], ...FINER.filter(f => f[0] === String(c)), ...mine.filter(m => m[0] === String(c) && !DIVISIONS[c].some(x => x.slice(0, 3) === m.slice(0, 3)))])].sort().map(
            x => {
              const own = mine.find(m => m.slice(0, 3) === x.slice(0, 3)), li = el('li');
              li.append(el('b', '', x.slice(0, 3)), el('span', '', (own || x).slice(4)));
              if (own) li.append(el('small', '', 'your folder'));
              return li;
            }
          )
        );
        d.append(s, ul);
        return d;
      }
    )
  );
  box.showModal();
  $('#dewey-body').scrollTop = 0;
}
$('#dewey-close').onclick = () => box.close();
box.onclick = e => { if (e.target === box) box.close(); };
addEventListener('hashchange', () => box.close());
