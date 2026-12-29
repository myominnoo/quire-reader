// Opens any book Quire can read. Both kinds offer the same things: title, contents, text by part, and a search for quotations.
import { Epub } from './epub.js';
import { Pdf } from './pdf.js';
export const BOOK = /\.(epub|pdf)$/i;
export const MIME = { epub: 'application/epub+zip', pdf: 'application/pdf' };

// name: the file's name, used when a PDF does not know its own title. metaOnly: just title, author and cover.
export async function openBook(file, { name = file.name || '', metaOnly = false } = {}) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (head.startsWith('PK')) return Epub.open(file, metaOnly);
  if (head.includes('%PDF-')) return Pdf.open(file, name, metaOnly);
  throw new Error(
    BOOK.test(name)
      ? `This file is not a valid ${name.split('.').pop().toUpperCase()}.`
      : 'Quire opens EPUB and PDF files.'
  );
}
