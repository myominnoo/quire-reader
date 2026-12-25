# Quire

An installable, offline EPUB reader. Plain HTML, CSS and JavaScript with no build step or dependencies.

Run it locally with `python3 tools/quire_bridge.py`, then open http://localhost:8321.

To use it on a phone, host the folder on any static HTTPS host. Service workers and installation need HTTPS (localhost is exempt).

- `js/epub.js`: unzips and parses EPUB 2 and 3
- `js/reader.js`: pagination, navigation, reading position
- `js/store.js`: IndexedDB storage
- `js/app.js`: interface
- `js/folder.js`: folder scanning
- `js/annotate.js`: highlights and notes
- `js/chat.js`: Ask AI chat
- `js/bridge.js`: link to the local bridge
- `sw.js`: offline cache; bump `CACHE` if you rename or remove files
- `tools/build_assets.py`: regenerates the PNG icons and bundled guide

Not supported: DRM-protected books, and exact fixed-layout pages (comics, picture books), which are reflowed as text.

## Folders

**Choose folder** lists every EPUB in a folder and its subfolders. Chrome and Edge remember the folder between visits; other browsers ask for it again before opening a book that is not yet on the shelf.

## Local AI

`tools/quire_bridge.py` runs on your computer (Python 3.9+, no packages). It serves the app, passes chat questions to Ollama or LM Studio, and offers your notes to AI tools over MCP. It accepts connections from this computer only.

1. Start Ollama or LM Studio's local server, with a model installed.
2. Run `python3 tools/quire_bridge.py`. For another OpenAI-compatible server, add `--ai http://127.0.0.1:PORT/v1`.
3. In Quire, open a book, tap the chat icon, then **Connection** and **Connect**.

MCP address for clients that support HTTP: `http://localhost:8321/mcp`. For clients that launch the server themselves:

```json
{ "mcpServers": { "quire": { "command": "python3", "args": ["/full/path/to/quire-reader/tools/quire_bridge.py", "--stdio"] } } }
```

Tools: `current_page`, `list_books`, `search_notes`, `add_highlight`, `edit_note`. There is no delete tool. An MCP client that uses a cloud model will send that model whatever it reads here, including the visible page.

If you host the app at your own address, add it to `SITES` in the bridge.
