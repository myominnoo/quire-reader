# Quire

An installable, offline reader for EPUB and PDF. Plain HTML, CSS and JavaScript with no build step. The only library is Mozilla's PDF.js, included in `lib/` and loaded when a PDF is opened.

Run it locally with `python3 tools/quire_bridge.py`, then open http://localhost:8321.

To use it on a phone, host the folder on any static HTTPS host. Service workers and installation need HTTPS (localhost is exempt).

- `js/book.js`: opens either kind of book
- `js/epub.js`: unzips and parses EPUB 2 and 3
- `js/pdf.js`: reads a PDF's title, contents, text and links through PDF.js
- `js/view.js`: picks the right page view for the open book
- `js/reader.js`: the EPUB page: pagination, navigation, reading position
- `js/pages.js`: the PDF page: one or two pages, zoom, text selection
- `js/store.js`: IndexedDB storage
- `js/app.js`: reading screen and settings
- `js/library.js`: library screen, covers, search, notes from every book
- `js/folder.js`: folder scanning
- `js/annotate.js`: highlights and notes
- `js/chat.js`: Ask AI panel
- `js/shortcuts.js`: key names and the list of shortcuts
- `js/cloud.js`: Claude and ChatGPT, with your own API key
- `js/notefile.js`: reads and writes the notes files
- `js/export.js`: the Markdown format, with page and CFI
- `js/motion.js`: shared animation, skipped when Reduce Motion is on
- `js/dialog.js`: the one dialog used for every question
- `js/text.js`: light formatting for AI answers and notes
- `js/bridge.js`: link to the local bridge
- `sw.js`: offline cache; bump `CACHE` if you rename or remove files
- `tools/build_assets.py`: regenerates the PNG icons and bundled guide

PDF.js 6.5.438 is in `lib/pdfjs-6.5.438` (Apache License 2.0; its fonts and decoders carry their own licences beside them). To update it, copy the new files into a folder named after the version, regenerate `files.json`, and change the folder name in `js/pdf.js` and `sw.js`.

Icons are from [Lucide](https://lucide.dev) (ISC License, `icons/LUCIDE-LICENSE.txt`).

Not supported: DRM-protected books, PDFs locked with a password, and exact fixed-layout EPUB pages (comics, picture books), which are reflowed as text.

## PDFs

A PDF's pages keep their own layout, so the typeface and line height settings do not apply. The magnifier at the top opens **Zoom**: presets from 100% to 200%, a slider up to 500%, and whether 100% means the **Whole page** or its **Full width**. Pinching works too, as do the text size keys. Highlights, notes, Ask AI, contents and the slider work as they do in an EPUB.

- Sentences are found from the position of the lines, so tables, footnotes and unusual layouts can confuse them. Select the words by hand there. A sentence that runs on to the next page is marked one page at a time.
- A scanned PDF is only pictures. It can be read, but nothing in it can be selected.
- Night inverts the page, photos included.
- Forms can be seen but not filled in.

## Keyboard shortcuts

Press **⌘ /** on a Mac or **Ctrl /** on Windows for the full list, also in the library sidebar and under **Aa**.

| | Mac | Windows |
|---|---|---|
| Turn pages | ← → or Space | ← → or Space |
| Previous or next chapter | ⇧ ← or ⇧ → | Shift ← or Shift → |
| Start or end of the book | ⌘ ↑ or ⌘ ↓ | Ctrl Home or Ctrl End |
| Text size, or zoom in a PDF: larger, smaller, usual | ⌘ +, ⌘ −, ⌘ 0 | Ctrl +, Ctrl −, Ctrl 0 |
| Page settings | ⌘ , | Ctrl , |
| Contents, Notes, Ask AI | T, N, A | T, N, A |
| Pen, light, full screen | M, L, F | M, L, F |
| With a sentence selected: highlight, note, ask, copy | H, N, A, ⌘ C | H, N, A, Ctrl C |
| Back to the library | ⌘ [ | Alt ← |
| Search the library | ⌘ F or / | Ctrl F or / |
| Add a book (library) | ⌘ O | Ctrl O |

While a book is open, the text size keys change the book instead of the browser's zoom.

## Notes and prompts

The button at the top right opens a side panel with **Notes** and **Ask AI**. It sits beside the page on a wide window and over it on a narrow one. Notes on the current page come first, then the rest of the book. A small marker at the page's edge also opens a note; turn markers off under **Aa**. **Notes** in the library lists the notes of every book on your shelf, and the search box searches them.

Highlights and notes are saved as Markdown files in the folder you choose, one per book, named after the book: `Emma.epub` or `Emma.pdf` gets `Emma.md` beside it. Books added from elsewhere get their file at the top of that folder. The first highlight asks for a folder if there is none. Nothing is saved in the browser, and the book's file is never changed.

Each entry has the quotation, your note, chapter, page, percentage and location: an EPUB CFI, or the page of a PDF. Pages are the PDF's own; in an EPUB they are the publisher's print numbers when it has them, otherwise an estimate of 1,800 characters per page. You can edit the notes in any text editor; leave the `<!-- quire` lines alone, and put your own text below the last line. If a file with that name already exists and is not Quire's, or belongs to the EPUB when this is the PDF, Quire uses `Emma (Quire notes).md`. A file it cannot read is left unchanged.

Saving needs Chrome or Edge on a computer; Safari, Firefox and phones cannot write to a folder. While the bridge is connected it keeps a copy of the notes in `~/.quire/bridge.sqlite3` for AI tools.

In Ask AI, the settings button opens the model, prompts and connection. **Prompts** holds the general system prompt and one for each button. Changes are kept in this browser.

## Folders

**Choose folder** in the sidebar shows every EPUB and PDF in a folder and its subfolders, with covers, beside the books you added yourself. An icon under each cover shows its format. Opening one keeps a copy in the browser. After adding files to the folder, use **Rescan**. Chrome and Edge remember the folder between visits; other browsers ask for it again before opening a book that is not yet on the shelf.

## Claude and ChatGPT

### With Claude Code or Codex, no API key

If Claude Code or Codex is installed on your computer and signed in, Ask AI can use it. Start the bridge (below), open **Ask AI**, then its settings, and press **Use** beside its name. Codex inside the ChatGPT app is found too. Quire never switches to either by itself.

- Quire runs the program you installed, with the sign-in it already has. It asks only whether you are signed in, and never reads passwords or tokens.
- Questions count towards your own plan and go to Anthropic or OpenAI, with the same details as below.
- Claude Code runs with no tools. Codex runs read-only with its commands, apps and web access switched off, and is stopped if it tries to use a tool.
- This is for your own use on your own computer. Do not run the bridge for other people with your account.

### With an API key

Open **Ask AI**, then its settings, and paste an API key from [Anthropic](https://platform.claude.com/settings/keys) or [OpenAI](https://platform.openai.com/api-keys). Questions are charged to your API account there. Quire then lists the models your key can use.

- The page talks to the service directly. There is no server in between, and a key is only sent to the service it belongs to.
- Quire never picks an online model for you. Once you choose one, each question is sent with the selected sentence, its paragraph, the book's title, author and chapter, and the chat so far.
- Keys are kept in this browser's storage, unencrypted. Other pages on the same web address (for GitHub Pages, everything under `<name>.github.io`) can read it. Use a key made only for Quire, with a spending limit, or untick **Remember keys in this browser** to forget it when the tab closes.

## Local AI

`tools/quire_bridge.py` runs on your computer (Python 3.9+, no packages). It serves the app, finds and passes chat questions to a local AI (Llama, llama.cpp, Ollama or LM Studio), and offers your notes to AI tools over MCP. It accepts connections from this computer only.

1. Start your AI server, with a model installed.
2. Run `python3 tools/quire_bridge.py`. A llama.cpp server is found on any port. For another OpenAI-compatible server, add `--ai http://127.0.0.1:PORT/v1`.
3. In Quire, open a book, then the side panel, then **Ask AI**. It connects by itself, and keeps looking while the panel is open. Its settings list the models of every server found. Until you choose one, Quire uses a model that is already loaded, or else the smallest whose size the server reports.

Without the bridge, Quire tries the usual ports from the browser: 9931 (Llama app), 8080 (llama.cpp), 11434 (Ollama) and 1234 (LM Studio). This depends on the server and browser allowing it.

MCP address for clients that support HTTP: `http://localhost:8321/mcp`. For clients that launch the server themselves:

```json
{ "mcpServers": { "quire": { "command": "python3", "args": ["/full/path/to/quire-reader/tools/quire_bridge.py", "--stdio"] } } }
```

Tools: `current_page`, `list_books`, `search_notes`, `add_highlight`, `edit_note`. There is no delete tool. An MCP client that uses a cloud model will send that model whatever it reads here, including the visible page.

If you host the app at your own address, add it to `SITES` in the bridge.
