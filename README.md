# Quire

An installable, offline EPUB reader. Plain HTML, CSS and JavaScript with no build step or dependencies.

Run it locally with `python3 -m http.server 8321`, then open http://localhost:8321.

To use it on a phone, host the folder on any static HTTPS host. Service workers and installation need HTTPS (localhost is exempt).

- `js/epub.js`: unzips and parses EPUB 2 and 3
- `js/reader.js`: pagination, navigation, reading position
- `js/store.js`: IndexedDB storage
- `js/app.js`: interface
- `sw.js`: offline cache; bump `CACHE` if you rename or remove files
- `tools/build_assets.py`: regenerates the PNG icons and bundled guide

Not supported: DRM-protected books, and exact fixed-layout pages (comics, picture books), which are reflowed as text.
