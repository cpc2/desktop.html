# Cut & Paste — a desktop.html skin

Your Windows desktop as a magazine-cutout collage across both monitors. Run it in desktop.html's per-monitor mode
with this skin assigned to both monitors: each monitor gets its own window, so clicking one never raises the other.
The window on the primary monitor shows the apps and the other one the newsroom (it works that out by itself).
Spanning mode works too, as one window across both.

```
desktop-html monitor assign \\.\DISPLAY2 collage.cut-and-paste
desktop-html monitor assign \\.\DISPLAY1 collage.cut-and-paste
desktop-html monitor mode per-monitor      # then restart desktop.html so it rebuilds its windows
```

**The primary monitor** holds your Desktop items as four spreads on an oiled wooden desk, each glued onto a torn,
faded sheet of Wikimedia Commons ephemera:

| spread | what's on it | backdrop | printed as |
| --- | --- | --- | --- |
| MAKE | creative tools | a patent drawing | glossy colour magazine, riso teal/orange |
| MACHINES | AI, code and folders | a handwritten ledger | newsprint, xerox and b&w |
| PLAY | games | a Game of the Goose board | comic dots and 70s colour |
| OUT THERE | web, VR, remote machines, downloads | a 1689 world map | cyanotype and riso blue + pink |

Every Desktop item is a Commons photo cut out with the same AI Collage Studio uses, then printed, cut, crumpled and
taped by Collage Studio's paper engine (`src/render.js`) each time the skin loads, in the treatment chosen for it in
[art.js](art.js), with a typewriter label. Steam is a locomotive, Firefox a red panda, Devin the Mechanical Turk,
a Projects folder is Ada Lovelace. Anything it has no picture for gets one by kind (see below).

**The other monitor** is the newsroom ([newsroom.js](newsroom.js)):

- the clock, cut from new ransom letters every minute and glued straight onto the board (a postcard behind it and a
  date strip under it are options in
  `newsroom.clock` in `art.js`)
- a spiral-bound wall calendar, the days gone pencilled out and today ringed in red marker
- Wikipedia's picture of the day, as a taped-up photo print (click for the Commons page; its title is on the hover
  card, or on a typewritten strip with `newsroom.potd.caption`)
- the latest BBC World headlines as newspaper cuttings, the lead with a halftone photo (click to read)
- a five-day S&P 500 chart cut from the markets page (Yahoo Finance)
- the weather from Open-Meteo, now and the next three days, as a newspaper forecast box: for the city your time zone
  is named after, until you right-click it and say where you are
- "On this day", two events from Wikipedia's feed, under the calendar

Feeds are fetched through desktop.html's `httpFetch` and cached in the skin's storage, so the newsroom shows straight
away and offline: the news is refreshed every 20 minutes, the market every 15, the weather every 30, the picture of the day and
"on this day" daily.

## Using it

- **drag** a clipping anywhere, onto the other monitor too (it remembers) · **click** to open · **R** over a clipping re-cuts it
- spots are kept as fractions of each screen, so a layout made on a 1080p monitor holds on a 4K one (and back);
  when a screen changes size while it's running, the board reloads to print the clippings for the new size
- the **Recycle Bin** is always on the board (an old engraving of a wicker wastebasket, in OUT THERE): click it to
  open the real one; it isn't a Desktop file, so the skin adds it itself (`RECYCLE_BIN` in `skin.js`)
- **right-click a clipping**: *Edit clipping…*, *Re-cut*, *Show in Explorer*, *Take off the board* (a Desktop item is
  only hidden, its file is never touched) or *Remove clipping* (one you added)
- **right-click a spread's sheet**: *Edit this sheet…* (its picture, print, edge, paper, tape and how faded it is, in
  the same editor) or *Take the tape off* / *Tape it down*
- **right-click a newsroom widget** (the clock, calendar, picture of the day, weather, "on this day", the market
  chart or a news cutting): *Edit widget…* (its own options — the weather's place, the chart's symbol, how many
  cuttings — plus where it sits and how it's printed, in the same editor), *Fetch fresh*, *Put it back* after a
  drag, or *Take it off the board* (the board menu brings it back)
- **right-click the board**: *Add a clipping here…* (your own picture, name and something for it to open: a file,
  folder or link, or nothing), bring back anything you took off the board, change the board (wooden desk from
  `wood.js`, kraft, cork, dark linen, paper), *Tidy up* · **Shift+right-click** tidies straight away
- the **✂ re-cut** scrap (bottom right) re-cuts everything
- new Desktop items appear on their own, printed by kind (`kinds` in `art.js`) until you give them a picture:
  - **pictures** (jpg, png, webp, gif…) are printed as themselves: a taped-up photo print, or a die-cut sticker when the
    file has a transparent background (the name is on the hover card; turn the label on in the editor)
  - **folders, documents, spreadsheets, scripts, archives, disc images, videos and sound files** get a Commons
    stand-in: a manila folder, a typed letter, an abacus, a punched card, a packing crate, a CD, a clapperboard, a
    cassette (`@<kind>` in `vendor/clippings.js`)
  - **programs and anything else** get their own Windows icon, cut out along its shape and printed like a sticker
    (apps that only ship a small icon are enlarged with crisp pixels rather than left tiny in a corner)
  - right-click one, *Edit all folders…* (or pictures, programs…) to change the picture and print for the whole kind;
    *Edit clipping…* still gives one item its own
- **drop files** from Explorer onto the board to copy them onto the Desktop: they turn up as clippings right where
  you dropped them. Dropped onto a folder's clipping (it lifts as you hover), they're copied into that folder. A
  picture or a link dragged out of a browser works too (the picture is downloaded, a link becomes a `.url`
  shortcut). Folders can't be dropped yet, and anything over 512 MB is better copied in Explorer

### Editing a clipping

*Edit clipping…* opens an editor over the primary screen with a live preview on a patch of board:

- **a new picture**: *Choose file…*, drop one from Explorer or a browser, Ctrl+V a copied picture, or paste an image
  link and *Fetch*
- **cut it out**: *Cut out (AI)* uses BiRefNet lite on WebGPU (`segment.js`; its 123 MB model is downloaded
  once and cached, and it only holds GPU memory while you're cutting; it needs WebGPU), *✂ Scissors…* for Collage
  Studio's scissors (lasso, snips, shapes, erase/restore brushes, the AI with "keep around it"), or *Eraser…* (the
  scissors with the eraser in hand). Every cut is applied straight away, so the next one only works on what's left;
  *Whole picture* goes back to the picture as it came in
- **the hover card**: the line under the name when you point at it (empty: the photo's credit for Commons
  pictures, nothing for your own)
- **the label**: show or hide it; typewriter strip, a strip of coloured paper (any colour), ransom letters or just
  the letters written on (in any ink);
  your own words (empty = the item's name); a font from `labelFonts` in `art.js` (typewriter, handwritten, display,
  serif, script, blackletter faces, all loaded in `index.html`); and its size
- **how it's printed**: look, edge, paper (or *auto*), tape, size and which spread it lives in. On a
  cutout, the edges that would normally cut into the picture (scissors, hand cut, torn) cut or tear just outside
  its outline instead, so thin things survive
- **fine-tuning**, folded away under each row of presets like Collage Studio's panel: *Adjust colour, ink & paper
  stock* (brightness … posterize, inks, screen, misregister, grain, stock, yellowing, show-through), *Adjust the cut,
  border, shadow & tape* (cut, roughness, irregularity, white fibre, border and its colour, shadow, tape type and
  colour) and *Adjust gloss, texture & creases*. Picking another preset starts that section afresh; double-click a
  slider to put it back
- *Back to original* forgets your changes to that clipping

Your edits are kept in the skin's storage (`custom` and `pic:<name>`), so they survive reinstalling the skin.

All the default art direction lives in `art.js`: which spread each item goes in, its print look, edge, size, tape and
label, the spreads' positions, how much their backdrops are faded (`sheetWash`), the newsroom's layout, and
`reflections` (the glossy WebGL light, off by default).

## Credits

Photos: Wikimedia Commons contributors, see [CREDITS.md](CREDITS.md) (also shown on hover). Several are CC BY-SA, so
keep the credits with the skin if you share it. The picture of the day is Wikipedia's; headlines are BBC News'.
