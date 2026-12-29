# Quire Reader

Quire for short. An installable, offline reader for EPUB and PDF. Plain HTML, CSS and JavaScript with no build step. The only library is Mozilla's PDF.js, included in `lib/` and loaded when a PDF is opened.

## Features

The pictures show a sample library of public-domain titles, with made-up reading history.

### Your library

Point Quire at a folder of books and it shows every EPUB and PDF in it, with covers, progress and subjects. Books are opened where they are. Search covers titles, authors and your notes.

- Reading status for each book: not started, reading or finished
- Sort by recent, title, author or subject
- Browse by subject folder

<table>
<tr>
<td width="50%"><img src="docs/screenshots/library.webp" alt="The library in Day light" width="100%"><br>The library in Day light</td>
<td width="50%"><img src="docs/screenshots/library-night.webp" alt="The library in Night" width="100%"><br>The library in Night</td>
</tr>
</table>

### Reading

One or two pages at a time, turned by button, key, swipe or tap. Your place is kept for every book.

- Pages that turn like paper, or slide
- Day, Sepia and Night, or Auto, which turns to Night at sunset
- Typeface, size, line height and margins

<table>
<tr>
<td width="50%"><img src="docs/screenshots/reading.webp" alt="A novel open on two pages" width="100%"><br>A novel open on two pages</td>
<td width="50%"><img src="docs/screenshots/turning.webp" alt="A page part of the way through turning" width="100%"><br>A page part of the way through turning</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/sepia.webp" alt="Sepia, with the page settings open" width="100%"><br>Sepia, with the page settings open</td>
<td width="50%"><img src="docs/screenshots/night.webp" alt="The same pages in Night" width="100%"><br>The same pages in Night</td>
</tr>
</table>

### PDFs

PDFs open in the same reader, with the same highlights, notes and Ask AI.

- Zoom from 100% to 500%
- One or two pages, or one long scrolling column
- Contents taken from the file

<table>
<tr>
<td width="50%"><img src="docs/screenshots/pdf.webp" alt="A PDF open on two pages" width="100%"><br>A PDF open on two pages</td>
<td width="50%"><img src="docs/screenshots/pdf-contents.webp" alt="The contents list of a PDF" width="100%"><br>The contents list of a PDF</td>
</tr>
</table>

### Highlights and notes

Mark a sentence in one of four colours and write a note on it. Notes are saved as a Markdown file beside the book, so you can open them in any text editor.

- Notes beside the page as you read
- Notes from every book in one place
- Page and location kept with each note

<table>
<tr>
<td width="50%"><img src="docs/screenshots/sentence-tools.webp" alt="The toolbar above a selected sentence" width="100%"><br>The toolbar above a selected sentence</td>
<td width="50%"><img src="docs/screenshots/notes.webp" alt="Highlights with the notes panel beside the page" width="100%"><br>Highlights with the notes panel beside the page</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/notes-all.webp" alt="Notes from every book" width="100%"><br>Notes from every book</td>
</tr>
</table>

### Ask AI

Select a sentence and ask for an explanation, a simpler version, its context or a definition. Nothing goes online unless you choose an online model.

- A local model: Llama, llama.cpp, Ollama or LM Studio
- Claude or ChatGPT with your own API key
- Claude Code or Codex, if installed on your computer

<img src="docs/screenshots/ask-ai.webp" alt="Ask AI explaining a sentence, answered by a local model" width="70%">

### Dictionary

Select a word and press **Look up** to open it in an online dictionary. MyOrdbok, for English and Burmese, is set to begin with, and you can use another.

<img src="docs/screenshots/look-up.webp" alt="Look up, in the toolbar above a selected word" width="70%">

### Reading time and goals

Quire counts the time you spend reading and keeps it in your books folder. Nothing is sent anywhere.

- A Home page that opens with the book you are reading, with your books beside it on a large screen
- A daily goal, reading days and a streak
- A calendar of the last weeks, and time for each book
- A focus timer with breaks, which asks if you are still reading

<table>
<tr>
<td width="50%"><img src="docs/screenshots/reading-time.webp" alt="Home, with the book being read, today and the streak" width="100%"><br>Home, with the book being read, today and the streak</td>
<td width="50%"><img src="docs/screenshots/goals.webp" alt="Goal settings" width="100%"><br>Goal settings</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/focus.webp" alt="The focus timer" width="100%"><br>The focus timer</td>
<td width="50%"><img src="docs/screenshots/calendar.webp" alt="The calendar, with each day listed" width="100%"><br>The calendar, with each day listed</td>
</tr>
</table>

### Organise

Suggests a tidy name and a Dewey subject folder for each book. Nothing moves until you say so, and every change can be undone.

- Drop new books in to add them
- Finds duplicates
- An archive you can restore from

<img src="docs/screenshots/organise.webp" alt="Suggested names and folders" width="70%">

### Screen lock

Hides every control and ignores stray taps, while pages still turn. Hold to unlock.

<img src="docs/screenshots/lock.webp" alt="The locked screen, with the unlock button" width="70%">

### Keyboard shortcuts

Nearly everything has a key, on Mac and Windows.

<img src="docs/screenshots/shortcuts.webp" alt="The list of keyboard shortcuts" width="70%">

### Phones and offline

Quire can be installed as an app and works without a connection. Phones, Safari and Firefox cannot use a books folder, so books are added one at a time and kept in the browser. Highlights and notes need Chrome or Edge on a computer.

<p>
<img src="docs/screenshots/phone-reading.webp" alt="Reading on a phone" width="32%">
<img src="docs/screenshots/phone-night.webp" alt="Night on a phone" width="32%">
<img src="docs/screenshots/phone-time.webp" alt="Home on a phone" width="32%">
</p>

## Running it

On a Mac, double-click **Start Quire.command**. It starts Quire on your computer and opens it in your browser. Anywhere else, run `python3 tools/quire_bridge.py`, then open http://localhost:8321. Keep the window open while you read.

On a Mac, `python3 tools/quire_bridge.py --install` also adds a **Start bridge** button to **Settings**, **AI**, so you can start the bridge from the page, on the website too. It makes a small app, Quire Bridge, in the Applications folder of your home folder. Your browser asks before it opens the app, and the app can only start the bridge, whatever page asks. If you move Quire's folder, run the command again. `--uninstall` removes the app.

To use it on a phone, host the folder on any static HTTPS host. Service workers and installation need HTTPS (localhost is exempt).

- `js/book.js`: opens either kind of book
- `js/epub.js`: unzips and parses EPUB 2 and 3
- `js/pdf.js`: reads a PDF's title, contents, text and links through PDF.js
- `js/view.js`: picks the right page view for the open book
- `js/reader.js`: the EPUB page: pagination, navigation, reading position
- `js/pages.js`: the PDF page: one or two pages, zoom, text selection
- `js/vault.js`: what Quire keeps in the books folder, under `.quire`
- `js/prefs.js`: settings, in the folder with a copy in the browser
- `js/disk.js`: safe reading, writing and moving of files
- `js/shelf.js`: finds a book in the folder or in the browser
- `js/turn.js`: the turning page
- `js/roll.js`: continuous scrolling for PDFs
- `js/store.js`: IndexedDB, for browsers without folder access
- `js/organise.js`: the Organise page
- `js/edit.js`: the Edit book dialog
- `js/lookup.js`: opens a selected word in an online dictionary
- `js/picker.js`: the searchable subject list
- `js/catalog.js`: suggestions, Open Library, AI cataloguing, duplicates
- `js/names.js`: works out author and title from a file
- `js/dewey.js`: Dewey numbers and their explanation
- `js/mover.js`: renames, moves, history and undo
- `js/plain.js`: writing styles for AI answers
- `js/app.js`: reading screen and settings
- `js/library.js`: library screen, Home, covers, search, notes from every book
- `js/folder.js`: folder scanning
- `js/annotate.js`: highlights and notes
- `js/lock.js`: the reading lock
- `js/time.js`: counts reading time and keeps it
- `js/streak.js`: dates, goals and streaks
- `js/timepage.js`: reading time on the Home page, and Goals settings
- `js/focus.js`: the focus timer
- `js/settings.js`: what is in the Settings window
- `js/arrive.js`: how Home comes in, one part after another
- `js/dom.js`: the few helpers that every part uses
- `js/chat.js`: Ask AI panel
- `js/shortcuts.js`: key names and the list of shortcuts
- `js/cloud.js`: Claude and ChatGPT, with your own API key
- `js/notefile.js`: reads and writes the notes files
- `js/export.js`: the Markdown format, with page and CFI
- `js/text.js`: light formatting for AI answers and notes
- `js/bridge.js`: link to the local bridge
- `js/version.js`: the version number; raise it with every release
- `sw.js`: the offline cache, named after the version
- `tools/build_assets.py`: regenerates the PNG icons and bundled guide
- `lib/shared-ui`: the shared interface: colours, buttons, dialogs, menus, messages, motion, light and most icons. It is a copy, so do not change it here
- `tests/browser.py`: checks the files, then uses Quire in Chrome with made-up books. Run `python3 tests/browser.py`; it needs Python 3 and Chrome

PDF.js 6.5.438 is in `lib/pdfjs-6.5.438` (Apache License 2.0; its fonts and decoders carry their own licences beside them). To update it, copy the new files into a folder named after the version, regenerate `files.json`, and change the folder name in `js/pdf.js` and `sw.js`.

Icons are from [Lucide](https://lucide.dev) (ISC License, `icons/LUCIDE-LICENSE.txt`).

Not supported: DRM-protected books, PDFs locked with a password, and exact fixed-layout EPUB pages (comics, picture books), which are reflowed as text.

## PDFs

A PDF's pages keep their own layout, so the typeface and line height settings do not apply. The magnifier at the top opens **Zoom**: presets from 100% to 200%, a slider up to 500%, and whether 100% means the **Whole page** or its **Full width**. Pinching works too, as do the text size keys. Highlights, notes, Ask AI, contents and the slider work as they do in an EPUB.

- Sentences are found from the position of the lines, so tables, footnotes and unusual layouts can confuse them. Select the words by hand there. A sentence that runs on to the next page is marked one page at a time.
- A scanned PDF is only pictures. It can be read, but nothing in it can be selected.
- Night inverts the page, photos included.
- Forms can be seen but not filled in.

## Settings

The gear opens **Settings**, in the library and while reading, as does **⌘ ,** (**Ctrl ,** on Windows). On a phone, while reading, it is under **Aa**, **More settings**.

| Part | What is in it |
|---|---|
| Reading | One or two pages, page animation, note markers, continuous scrolling for PDFs |
| Appearance | Light, typeface, size, line height, page margins |
| AI | Model, connections, writing style, prompts |
| Library | Books folder, where notes are saved, Forget |
| Help | Keyboard shortcuts, version |

**Aa** keeps the few that are best changed while looking at the page.

## Turning pages

Pages turn like paper, one or two at a time, by button, key, swipe or tap; on a touch screen the paper follows your finger. To slide them instead, choose **Slide** in **Settings**, **Reading**. Zoomed PDF pages always slide, dragging the page slider always slides, and Reduce Motion switches both off.

A PDF can also be read as one long column: under **Aa**, set **Move through the PDF** to **Continuous**. It works with one or two pages across and at any zoom. The arrow keys and buttons go to the next page, and Space moves down a screen. Only the pages near the window are drawn, so long PDFs stay quick.

## Locking the screen

The padlock at the top (on a phone, **Aa**, **Lock the screen**), or **K**, fills the screen and hides every control. Pages still turn and scroll; highlights, links, zoom, shortcuts and the way back to the library do nothing. To leave, hold **Hold to unlock** for a second, hold Enter for a second, or hold **K** for three seconds. The screen also stays awake where the browser allows it.

This stops accidents, not people. A web page cannot block Esc from leaving full screen (Chrome and Edge ask for it to be held), switching apps or closing the window. If full screen ends, Quire stays locked in its window. To keep someone in the app, use Guided Access on iPhone and iPad or app pinning on Android.

## Looking up words

Select a word, or a phrase of up to four words, and press **Look up**, or **D**. The word opens on [MyOrdbok](https://myordbok.com), an English and Burmese dictionary, in a small window beside the book; on a phone, in a new tab. The same window is used for the next word. This needs a connection. Only the word is sent, and only when you ask.

In **Settings**, **Reading**, you can hide the button or use another dictionary: paste its address with `%s` where the word goes, such as `https://en.wiktionary.org/wiki/%s`. MyOrdbok is a separate project and Quire is not connected with it.

## Light

**Auto** is the usual light: Day, and Night while your computer is set to dark or the sun is down. **Settings**, **Appearance** can follow only the computer, only the sun, or times you set. Day, Sepia and Night there, under **Aa**, or with **L** stay as chosen until you pick Auto again.

Quire works out sunset on your computer from your time zone, so it never asks for your location and nothing is sent anywhere. It is usually right to within half an hour. In a very wide time zone it can be further out, and set times suit better.

## Reading time, goals and the focus timer

**Home** is the first page, and the Quire icon always leads back to it. It opens with the book you are reading and a **Continue** button, then shows today against your goal, your streak, the last weeks as a calendar, and your progress and time for each book. On a large window Home stays fixed and only the panel of books scrolls, and on a wider one the calendar shows a year. Time counts only while a book is open in the window you are using, and stops after three quiet minutes without a page turn, scroll, tap, key or mouse movement. Quire also estimates the time left in a book from your own pace, after about ten minutes and a fiftieth of the book.

**Settings**, **Goals** sets the daily goal (20 minutes to start with, 0 for none), your reading days, and whether one missed day a week is forgiven. Today never breaks a streak until it is over, and reading on a day off adds to it. A new goal counts from the day you set it. Counting can be turned off there.

The timer button in the reader, or **P**, starts 25 minutes of reading and then a 5 minute break; both can be changed. The ring around the button fills as you read. When the time is up, Quire waits for your next page turn before it suggests a break, or three minutes if no page is turned. It can also lock the screen until then.

If nothing moves for five minutes, the timer pauses and asks whether you are still reading; the quiet time after that is not counted against it. If you close the book while it runs, it asks whether to pause, keep running or end. A paused timer offers to carry on when you open a book again. If you locked the screen yourself, it does not ask: it pauses, and carries on with your next page turn.

Each computer that shares the folder writes its own file in `.quire/reading`, and Quire adds them together. Without a folder, reading time stays in the browser and moves into the folder when you choose one. Nothing is sent anywhere. Quire cannot remind you to read while it is closed, and reading done before this was added is not known.

## Keyboard shortcuts

**Settings**, **About** shows the version and links to this page on GitHub.

Press **⌘ /** on a Mac or **Ctrl /** on Windows for the full list, also in **Settings**, **Help**.

| | Mac | Windows |
|---|---|---|
| Turn pages | ← → or Space | ← → or Space |
| Previous or next chapter | ⇧ ← or ⇧ → | Shift ← or Shift → |
| Start or end of the book | ⌘ ↑ or ⌘ ↓ | Ctrl Home or Ctrl End |
| Text size, or zoom in a PDF: larger, smaller, usual | ⌘ +, ⌘ −, ⌘ 0 | Ctrl +, Ctrl −, Ctrl 0 |
| Settings | ⌘ , | Ctrl , |
| Contents, Notes, Ask AI | T, N, A | T, N, A |
| Pen, light, full screen | M, L, F | M, L, F |
| With a sentence selected: highlight, note, ask, copy | H, N, A, ⌘ C | H, N, A, Ctrl C |
| Back to the library | ⌘ [ | Alt ← |
| Search the library | ⌘ F or / | Ctrl F or / |
| Add a book (library) | ⌘ O | Ctrl O |

While a book is open, the text size keys change the book instead of the browser's zoom.

## Notes and prompts

The button at the top right opens a side panel with **Notes** and **Ask AI**. It sits beside the page on a wide window and over it on a narrow one. Notes on the current page come first, then the rest of the book. A small marker at the page's edge also opens a note; turn markers off in **Settings**, **Reading**. **Notes** in the library lists the notes of every book on your shelf, and the search box searches them.

Highlights and notes are saved as Markdown files in the folder you choose, one per book, named after the book: `Emma.epub` or `Emma.pdf` gets `Emma.md` beside it. The first highlight asks for a folder if there is none. The book's contents are never changed.

Each entry has the quotation, your note, chapter, page, percentage and location: an EPUB CFI, or the page of a PDF. Pages are the PDF's own; in an EPUB they are the publisher's print numbers when it has them, otherwise an estimate of 1,800 characters per page. You can edit the notes in any text editor; leave the `<!-- quire` lines alone, and put your own text below the last line. If a file with that name already exists and is not Quire's, or belongs to the EPUB when this is the PDF, Quire uses `Emma (Quire notes).md`. A file it cannot read is left unchanged.

Saving needs Chrome or Edge on a computer; Safari, Firefox and phones cannot write to a folder. While the bridge is connected it keeps a copy of the notes in `~/.quire/bridge.sqlite3` for AI tools.

The gear in Ask AI opens **Settings**, **AI**, with the model, prompts and connections. **Prompts** holds the general system prompt and one for each button. 

**Writing style**, in the same place, changes how English answers are written. You can use one or both:

- **Plain English**: common words, the main point first, under 25 words in a sentence.
- **Simplified Technical English**: the main principles of ASD-STE100, such as one idea in a sentence, 20 words at most, active voice, simple tenses and one meaning for each word.

Small models often do not know ASD-STE100 by name, so Quire sends them the rules in its own words, with an example. It then measures the answer for long sentences, contractions, compound tenses and wordy phrases. If it finds any, it asks once for a rewrite and keeps the better version. It does not check the standard's own dictionary, so the result follows the principles but is not certified. The standard is available from [asd-ste100.org](https://www.asd-ste100.org/).

## Folders

The round button under each cover shows whether a book is **Not started**, **Reading** or **Finished**, and changes it. Quire sets it as you read. **Not started** also makes the book open at the beginning; the others keep your place, and highlights and notes always stay.

**Choose folder** in the sidebar shows every EPUB and PDF in a folder and its subfolders, with covers. An icon under each cover shows its format. In Chrome and Edge on a computer, books are opened where they are, and everything Quire knows stays in the folder:

| In the folder | What it holds |
|---|---|
| `Emma.md`, beside `Emma.epub` | Highlights and notes |
| `.quire/library.json` | Reading places, progress, author, subject, year, language, summary |
| `.quire/history.json` | Every rename and move, for undo |
| `.quire/review.json` | Open Library answers, AI suggestions, suggestions you turned down |
| `.quire/reading/` | Seconds read, by day and book, in one file for each computer |
| `.quire/settings.json` | Page settings, goals, dictionary, prompts, writing style, sorting |

Copy or sync the folder, and it all goes with it. The browser keeps only what cannot go there: permission to use the folder, the app itself for offline use, small copies of the covers and details, the address of your AI, and API keys, which are never written to the folder. Clearing the browser's data loses no books, notes or places.

**Forget this folder**, in **Settings**, **Library**, does that for you: it clears everything Quire keeps in the browser and starts again. The folder is not changed. Choose it again to get everything back.

New files are noticed while Quire is open. The rescan button in the sidebar looks at once. If an older version of Quire kept copies of your books in the browser, it offers to move them into the folder.

Safari, Firefox and phones cannot write to a folder. There, Quire keeps a copy of each book you open, and your place, in the browser.

## Organise

**Organise** in the sidebar names books, files them by subject, finds duplicates and keeps an archive. It needs Chrome or Edge on a computer. Nothing moves until you say so, no file is ever replaced or deleted, and every change can be undone.

**To review** suggests a name, `Author - Title`, and a folder for each book. Press **Check my books**, change anything you like, then **Rename and file** the ticked ones. A book's notes, reading place and its mark in `library-status.json`, if you have that file, move with it.

- Suggestions come from the file's name, the details inside it and [Open Library](https://openlibrary.org). Only the title is sent there, and you can turn that off.
- Books in a Dewey folder stay there unless you tick **Also check books that already have a Dewey folder**.
- **Needs you** marks a guess that is not safe. These start unticked.
- For books that still have gaps, an AI can read the first pages. A model on your computer is used unless you pick another; before anything goes online, Quire says how much and to whom. A title or author counts only if it appears in the book, and a subject only if it is a real Dewey number. It also adds the year, language and a one-line summary, which the library's search uses.

You can also change one book from the library:

- **By hand**: the pencil on a cover, or ⋮ under it on a touch screen, opens its title, author and subject. The label under the cover changes only the subject.
- **With AI**: **Suggest with AI** in the same dialog fills in what it can prove from the book, for you to check.
- **By dragging**: drag a cover on to a folder in the sidebar, or on to **Another subject…** to choose from the whole Dewey list.

The list can be searched by number, name or an everyday word, such as `heart` or `cooking`. Type a number and a name, such as `616 Diseases`, to make a new folder. The message after each change has an **Undo** button.

**Inbox**: drop books anywhere on the window, or on the box at the top of **Organise**, which also opens a file picker when clicked. They are copied to the `Inbox` folder, unless you already have the same file. Files you put there yourself are picked up too. With **File new books automatically when Quire is sure**, clear cases are filed at once.

**Duplicates** lists identical files, probable copies, and books you have as both EPUB and PDF. The copy with notes and progress is suggested as the one to keep. The others go to `Archive`.

**Archive** holds books that are out of the library but still in your folder, with **Restore** for each. **History** lists every change, with **Undo** for one book or a whole step.

MOBI, AZW3, FB2, DjVu, CBZ and CBR files can be named and filed, but not opened. A scanned PDF has no text for an AI to read.

### Dewey numbers

The Dewey Decimal system gives each subject a number. There are ten classes, each with ten divisions, and each digit narrows the subject: 600 is technology, 610 medicine, 616 diseases.

| | | | |
|---|---|---|---|
| 000 | General works | 500 | Science |
| 100 | Philosophy and psychology | 600 | Technology |
| 200 | Religion | 700 | Arts and recreation |
| 300 | Social sciences | 800 | Literature |
| 400 | Language | 900 | History and geography |

Quire looks for your own folder with the same three digits, then the same two, and otherwise suggests the division's folder. Statistics has its own folder, `519`, and so do Burmese books, `495`. Unknown subjects go to `000 General`. **About Dewey numbers** in Organise explains this and lists every division. Dewey is a trademark of OCLC, which is not connected with Quire.

## Claude and ChatGPT

### With Claude Code or Codex, no API key

If Claude Code or Codex is installed on your computer and signed in, Ask AI can use it. Start the bridge (below), open **Settings**, **AI**, and press **Use** beside its name. While the bridge is not running, that page shows its command with a **Copy** button. Codex inside the ChatGPT app is found too. Quire never switches to either by itself.

On the website, Chrome and Edge ask before Quire may reach your computer; choose **Allow**. After a No, allow it in the site settings beside the web address, or use Quire at http://localhost:8321, where nothing needs allowing. Your books and notes are in the folder, so choose the same folder there.

- Quire runs the program you installed, with the sign-in it already has. It asks only whether you are signed in, and never reads passwords or tokens.
- Questions count towards your own plan and go to Anthropic or OpenAI, with the same details as below.
- Claude Code runs with no tools. Codex runs read-only with its commands, apps and web access switched off, and is stopped if it tries to use a tool.
- This is for your own use on your own computer. Do not run the bridge for other people with your account.

### With an API key

Open **Settings**, **AI**, and paste an API key from [Anthropic](https://platform.claude.com/settings/keys) or [OpenAI](https://platform.openai.com/api-keys). Questions are charged to your API account there. Quire then lists the models your key can use.

- The page talks to the service directly. There is no server in between, and a key is only sent to the service it belongs to.
- Quire never picks an online model for you. Once you choose one, each question is sent with the selected sentence, its paragraph, the book's title, author and chapter, and the chat so far.
- Keys are kept in this browser's storage, unencrypted. Other pages on the same web address (for GitHub Pages, everything under `<name>.github.io`) can read it. Use a key made only for Quire, with a spending limit, or untick **Remember keys in this browser** to forget it when the tab closes.

## Local AI

`tools/quire_bridge.py` runs on your computer (Python 3.9+, no packages). It serves the app, finds and passes chat questions to a local AI (Llama, llama.cpp, Ollama or LM Studio), and offers your notes to AI tools over MCP. It accepts connections from this computer only.

1. Start your AI server, with a model installed.
2. Run `python3 tools/quire_bridge.py`. A llama.cpp server is found on any port. For another OpenAI-compatible server, add `--ai http://127.0.0.1:PORT/v1`.
3. In Quire, open a book, then the side panel, then **Ask AI**. It connects by itself, and keeps looking while the panel is open. **Settings**, **AI** lists the models of every server found. Until you choose one, Quire uses a model that is already loaded, or else the smallest whose size the server reports.

Without the bridge, Quire tries the usual ports from the browser: 9931 (Llama app), 8080 (llama.cpp), 11434 (Ollama) and 1234 (LM Studio). This depends on the server and browser allowing it.

MCP address for clients that support HTTP: `http://localhost:8321/mcp`. For clients that launch the server themselves:

```json
{ "mcpServers": { "quire": { "command": "python3", "args": ["/full/path/to/quire-reader/tools/quire_bridge.py", "--stdio"] } } }
```

Tools: `current_page`, `list_books`, `search_notes`, `add_highlight`, `edit_note`. There is no delete tool. An MCP client that uses a cloud model will send that model whatever it reads here, including the visible page.

If you host the app at your own address, add it to `SITES` in the bridge.
