# Interface hand-off for shared-ui

This file explains the interface of Quire Reader to the agent that builds the `shared-ui` library. The brief in `shared-ui` (`HANDOFF.md`) tells you what to build and which public names to use. This file gives the reasons, the behavior to keep, and the known problems.

It describes version 0.35, commit `9ec4e33`. All line numbers are for that commit. `git show 9ec4e33:app.css` shows the same lines after later changes.

**Later change:** Quire now uses `shared-ui` 0.1.0 from `lib/shared-ui`. The modules `dialog.js`, `menu.js`, `steps.js`, `motion.js`, `sky.js`, and `places.js` are no longer in `js/`, and `tools/build_places.py` is no longer in `tools/`. Use `git show 9ec4e33:<path>` to read them. The rest of this file describes the interface before that change.

Three words show how sure a statement is:

- **Tested**: a check in Chrome on a Mac passed.
- **In the code**: the code does this, but there was no separate check.
- **Not tested**: nobody did a check.

## 1. Stable parts and parts that will change

"Stable" means that no change to the look or behavior is planned. It does not mean that the code is ready to copy. Most rules use IDs, and `shared-ui` must change them to classes.

### Stable

| Part | Where |
|---|---|
| Color tokens for Day, Sepia, and Night | `app.css` 2-6 |
| Buttons `.solid` and `.quiet`, text fields, range inputs | `app.css` 13-27 |
| Glass surfaces `.g`, `.g.firm`, and the capsule `.cap` | `app.css` 28-33 |
| Choice groups `.seg`, slider rows `.slide`, `.stepper` | `app.css` 168-172, `js/steps.js` |
| Check box `.check` | `app.css` 204 |
| Dialog `ask()` | `app.css` 265-266, `js/dialog.js` |
| Pop-up list `.picker` and menu `.menu-list` | `app.css` 273-277, `js/menu.js` |
| Toast | `app.css` 285, `toast()` in `js/app.js` 50 |
| Focus rings | `app.css` 16, 287-290 |
| Motion values and helpers | `app.css` 305-324, `js/motion.js` |
| Light: Day, Sepia, Night, Auto | `js/app.js` 41-42 and 60-101, `js/sky.js`, `js/places.js` |
| Icons: Lucide 1.96.0, as symbols with the ID `i-name` | `index.html` |

### Planned changes

There is one plan: Quire will use `shared-ui` 0.1 after it is complete. That work will make these changes:

- Quire removes its own copy of each part that `shared-ui` supplies.
- Shared IDs, such as `#ask` and `#toast`, become classes.
- `ask()`, the menu, and the toast make their own markup.
- `place()` in `js/steps.js` becomes `setRange()`. A different function in `js/picker.js` has the same name.
- `place()` in `js/picker.js` moves out of the file about book subjects.

### Parts that belong only to Quire

Do not copy these: the page and its paper turn, the PDF text layer, the page slider with chapter marks, the sentence bar, the subject list, Organise, Home and the reading calendar, the focus timer, and the reading lock.

`.card` in Quire is a note card with a color dot. It is not a general card. The Settings window is a good pattern, but `js/settings.js` also contains book and version code.

## 2. Reasons for the design

### Colors

- **Colors have names for their function.** `--ink` is text, `--soft` is secondary text, `--card` is a solid surface, `--desk` is the background. A light changes the values, and the rules stay the same.
- **There is one accent color.** It marks the main action, the selected item, and the focus ring. Selection also has a shape or border change, so color is not the only signal.
- **Night uses a light accent with dark text on it.** `--on` is thus different in Night. A white label on the light accent would be difficult to read.
- **The background has three soft color areas.** Glass needs something behind it. On a flat color, it looks gray.

Contrast on solid colors, calculated from the tokens:

| Pair | Day | Sepia | Night |
|---|---|---|---|
| `--ink` on `--card` | 15.6 | 11.4 | 12.4 |
| `--soft` on `--card` | 7.9 | 6.8 | 7.4 |
| `--accent` on `--card` | 6.1 | 6.6 | 7.5 |
| `--on` on `--accent` | 6.1 | 7.3 | 8.8 |
| `--soft` on `--desk` | 6.0 | 4.6 | 9.3 |
| `--accent` on `--desk` | 4.6 | **4.4** | 9.3 |

The table does not include glass, because its color depends on what is behind it.

### Glass surfaces

- **Glass is for controls. Text that a person reads is on a solid surface.** This rule keeps pages, notes, and answers easy to read.
- **`.g.firm` is less transparent.** Use it for a panel that contains text or many controls.
- **Glass changes to `--card`** when the browser has no `backdrop-filter`, or when the person asks for less transparency or more contrast (`app.css` 32-33).
- Dialogs, menus, and select lists use a solid card, not glass.

### Motion

- **An element opens with a soft spring (`--spring`) and closes faster with `--glide`.** A person waits for a close, so it must be short.
- **Motion shows a relation.** The highlight moves between tabs, and sorted items travel to their new positions.
- **Animations use `transform` and `opacity` where possible.** The highlight also changes its width and height, because tabs have different sizes.
- **Data loads before a full-screen change starts.** Images do not decode during a view transition. In the past, that caused a pause of approximately 200 ms.

### Focus

- **The ring has the same corner shape as its element.** The owner reported square rings on round controls, and this was corrected.
- **In an area that scrolls, the ring is inside the edge** (`outline-offset: -2px`). An outside ring is cut off there.
- For some fields, the parent shows the ring, because the person sees the parent as the control. Examples are the search box and the chat card.

### Touch size

- **The base button is 44 by 44 pixels.** Range inputs and text fields are also a minimum of 44 pixels high. A glass button is 52 pixels.
- Some secondary buttons are smaller, from 30 to 42 pixels. Section 7 lists this as a known defect.
- Do not make a control available only on hover. On a touch screen, the cover buttons in Quire move into a menu (`app.css` 76-79).

## 3. Accessibility behavior that must stay the same

### Keyboard

| Part | Behavior |
|---|---|
| Dialog | Escape or a click outside closes it and returns `undefined`. "No" returns `false`. Tab stays in the dialog, because it uses `showModal()`. |
| Menu | Up and Down move and wrap. Home and End go to the ends. Tab closes it. It opens on the selected item. |
| Searchable list | Focus stays in the search field. The arrows change `aria-activedescendant`. Page Up and Page Down move 8 items. Enter selects. |
| Input of Asian text | Keys do nothing in the list during composition (`e.isComposing`). |
| Settings list | Up, Down, Home, and End change the part. |
| Minus and plus | One press is one step. Hold a pointer on the button to repeat after 450 ms. Each has a name such as "Size: less". |

Menu keys do not reach the page, except Escape. Without this rule, the arrow keys would also operate the shortcuts of the app.

### Focus return

- **Menu and list:** when they close, focus returns to the button that opened them. It returns only if focus is on `body` or in the list. If the person clicked a different control, focus stays there.
- **Return uses `preventScroll: true`**, so the page does not move.
- **Dialog:** the browser returns focus after `close()`.
- **Panel:** if focus was in the panel, it goes to the button of the panel. A closed panel is `inert`, so Tab does not go into it.
- The toast does not take focus.

### Names and states

- A menu uses `role="menu"`, with `menuitemradio` and `aria-checked` when it shows a current choice. If there is no current choice, it uses `menuitem`.
- The opening button has `aria-expanded`.
- Choice buttons use `aria-pressed`. Navigation uses `aria-current`. `glide()` reads these attributes, so the visible highlight and the accessible state agree.
- The toast has `role="status"`. The dialog has a label and a description.
- Icon buttons have an `aria-label`. Decorative icons must have `aria-hidden="true"`.

### Reduced motion

- CSS stops all transitions and animations (`app.css` 351).
- That rule does not stop `element.animate()` or a view transition. Use `calm()` from `js/motion.js` before each of them.
- `calm()` is also true when the page is hidden.
- **The final state must be the same with and without motion.** Never put necessary work in an animation event.

## 4. Browser problems and corrections

| Problem | Correction |
|---|---|
| An open modal dialog covers a normal toast. | The toast becomes `popover="manual"` when a dialog is open, then calls `showPopover()` (`js/app.js` 50-57). |
| A pop-up list outside an open modal dialog cannot be used. | Add the list to `anchor.closest('dialog')`, or to `body` if there is no dialog (`js/picker.js` 52-54). |
| Escape can close a dialog without an answer to the waiting code. | `oncancel` stops the default action, then completes the promise (`js/dialog.js`). |
| Browser Back changes the page while a dialog is open. | The dialog closes on `hashchange`. |
| A second `ask()` can start while the first is open. | The first promise completes with `false`. |
| Safari needs a prefix for `backdrop-filter`. | The rules contain both names. **Not tested** in Safari. |
| A range input shows its filled part in different ways in Chrome and Firefox. | Chrome uses a gradient and `--at`. Firefox uses `::-moz-range-progress`. Set `--at` each time the value changes. **Not tested** in Firefox. |
| The native select list does not match the design. | `appearance: base-select` is in `@supports`. Other browsers keep their own list (`app.css` 296-303). |
| `display` stops a close animation. | `allow-discrete` and `@starting-style`. A browser without them opens and closes the element with no motion. |
| An element with a `view-transition-name` loses its background blur. | Do not give a name to a glass element, or to a parent of one. |
| A view transition blocks clicks while it runs. | `::view-transition { pointer-events: none }` |
| Two fast view transitions can interfere. | `swap()` keeps the latest one, and only that one clears the names. |
| `hidden` does not operate on an element that has `display`. | `[hidden] { display: none !important }` |
| A grid column becomes wider than a phone screen. | `minmax(0, 1fr)`, not `1fr`. |
| A held minus or plus button can continue after release. | It stops on `pointerup`, `pointercancel`, `blur`, and `pointerleave`. |
| A held button also sends `click`. | A flag prevents one more step. |

**A mistake with a class name:** the slider buttons and a list both used `.steps`, and the list layout broke. The buttons now use `.stepper`. General class names can cause the same problem in other apps, so put `shared-ui` in a CSS layer and check for equal names.

## 5. Links between interface modules and app code

```text
library.js ─> menu.js ─> picker.js ─> dewey.js     (book subjects)
edit.js, organise.js ──> picker.js
app.js, timepage.js ───> steps.js
app.js ─> sky.js ─> places.js
annotate, chat, focus, folder, library, organise ─> dialog.js
annotate, app, library, organise, pages, reader, settings, timepage ─> motion.js
```

| Module | Hidden dependency | What to do |
|---|---|---|
| `menu.js` | It needs only `place()` from `picker.js`. That import also loads the subject list and `dewey.js`. | Put `place()` in its own module. |
| `picker.js` | The list, its search words, and its texts are about book subjects. | Do not copy it. Its keyboard code is a good example. |
| `dialog.js` | It finds `#ask`, `#ask-title`, `#ask-text`, `#ask-yes`, `#ask-no`, and `#ask-other` when it loads. It fails if they are not in the page. | Make the markup in the module. |
| `toast()` | It is a function in `app.js` and uses `#toast`. Other modules get it as an argument. | Move it to its own module. |
| `steps.js` | The import changes each `.slide` in the page. A slider that is added later gets no buttons. | Export a function that the app calls. |
| `motion.js` | `swap()` always uses the transition name `book`, and `app.css` has rules for that name. `home` is for the Home page. | Make the name an option. Do not copy `home`. |
| Light | `showSettings()` in `app.js` also updates the reader, zoom, and typeface. `data-light` buttons need four icons in the markup. | Take only the parts for light. |
| `sky.js` | It gets a place from the time zone. It does not ask for a location or use the network. | It is ready to copy with `places.js`. |
| Icons | All modules use `<use href="#i-name">` and need the symbols in the same page. | Add the symbols from a script. |
| Offline copy | `SHELL` in `sw.js` must list each file. | Quire must add the `shared-ui` files to this list. |

`tools/build_places.py` makes `js/places.js`.

## 6. Checks that show that the interface did not change

**`tests/browser.py` checks the behavior, but it does not compare pictures.** Earlier picture checks used temporary scripts with headless Chrome. They were not saved here. Do these checks before and after Quire changes to `shared-ui`.

### Pictures

1. Use the same Chrome version, the same sample books, and a pixel ratio of 2.
2. Turn on Reduce Motion, so that each picture shows a final state.
3. Take pictures at these sizes: 1440 x 900, 1360 x 850, 768 x 1024, and 390 x 844.
4. Take each picture in Day, Sepia, and Night.
5. Compare the old and new pictures pixel by pixel.
6. Examine each difference. Accept a difference only if the owner agrees.

Include these screens: Home, All books, Notes, Organise, the reader with each panel open, each part of Settings, the edit window, a dialog with two and three buttons, a menu, a searchable list, and a toast with and without a button.

The files in `docs/screenshots/` show the correct look. They are compressed, and they are not from one version. Do not use them for a pixel comparison.

### Calculated styles

For each shared part, compare the result of `getComputedStyle()` before and after. Include color, background, border radius, padding, height, shadow, and outline. This finds a change in the CSS order that a picture does not show.

### Behavior

- [ ] Each dialog answer is correct: yes, no, third button, Escape, click outside, and Back.
- [ ] `act()` can return `false` to keep the dialog open.
- [ ] Each row of the keyboard table in section 3 is correct.
- [ ] Focus returns to the correct button after each list, dialog, and panel.
- [ ] A toast is visible above an open dialog, and its button operates.
- [ ] Minus and plus are disabled at the ends. Hold repeats and stops.
- [ ] Auto light changes for the system, for sunset, and for set times.
- [ ] With Reduce Motion, nothing moves and each final state is the same.
- [ ] There is no horizontal scroll at 320, 390, 768, and 1440 pixels.
- [ ] The console has no errors, and each icon is visible.
- [ ] The app opens offline after one visit.

Do motion checks with one browser only. Frames were lost when five test browsers ran together. One browser alone kept 60 frames each second.

## 7. Unfinished work and known defects

### Unfinished

- Quire does not use `shared-ui`.
- There are no saved automatic tests for the interface.
- These were **not tested**: Safari, Firefox, Windows, a real phone, a screen reader, forced colors, and true full screen.
- The repository has no license. The owner must decide on one before other people use the code.

### Known defects

1. **`menu()` does not operate in a modal dialog.** It always adds its list to `body`. Quire uses it only in the library, so no user sees this now.
2. **The accent on the Sepia background has a contrast of 4.4.** Normal text needs 4.5. On a card, it is 6.6.
3. **The borders of fields and `.quiet` buttons are weak.** The `--line` color has a contrast of approximately 1.3 on a white card. WCAG asks for 3 when the border is necessary to find the control.
4. **Some buttons are smaller than 44 pixels.** Examples are the toast button (32), the actions on a note card (36), and the status button below a cover (32, or 40 on touch).
5. **There are no rules for forced colors.** Selected states that use a shadow can disappear in Windows contrast themes.
6. **The repeat function of minus and plus is only for a pointer.** The keyboard repeats with the normal key repeat.
7. **Corner sizes are numbers in many rules, not tokens.** The usual values are 12, 14, 16, 20, 22, 24, and 26 pixels.
8. **`setInterval` checks Auto light each 30 seconds.** It is simple, but it runs also when Auto is off. The function then stops immediately.

If you correct a defect in `shared-ui`, write it in the report there. Quire then has a planned difference, and the comparison in section 6 will show it.
