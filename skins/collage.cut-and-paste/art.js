// Art direction for Cut & Paste. Every choice here is deliberate, nothing is rolled at random except the
// small things (exact tilt, crumple pattern, where the tape lands) that "re-cut" re-rolls.
//
// The board spans both monitors. The primary screen holds the apps as four spreads, each glued onto a torn sheet
// of ephemera from Wikimedia Commons with plenty of bare board between them:
//   MAKE       creative tools               on a patent drawing      glossy colour magazine, cream sticker rims
//   MACHINES   thinking, tools and folders on a handwritten ledger  newsprint, xerox and b&w, a few red accents
//   PLAY       games                        on a Game of the Goose   comic-book and 70s colour
//   OUT THERE  web, travel and downloads    on a 1689 world map      cyanotype and risograph blue + pink
// The other screen is the newsroom (see `newsroom` below): the clock, a wall calendar, Wikipedia's picture of
// the day, a market chart and the latest BBC World cuttings.
//
// Rectangles are fractions of their screen ('apps' = primary monitor, 'news' = the other one). Item `size` is
// roughly the long side in board px at 1080p (everything scales with the screen).
// label: 'type' (typewriter strip) · 'ransom' · 'red' · 'mustard'.
window.ART = {
  // an oiled plank desk (wood.js; desat pulls the colour towards grey, gloss is its sheen);
  // right-click the board to switch to kraft, cork, linen or paper
  board: { kind: 'wood', color: '#9c7a58', plank: 205, desat: 0.3, gloss: 0.05 },
  palette: {
    ink: '#1c1a19', cream: '#f3ecdc', rim: '#f6f1e4', red: '#c8402c', mustard: '#efc15a', cobalt: '#2a4fd0', pink: '#f2a7b8',
  },
  looks: {
    // custom inks for the risograph clippings
    'riso-out': { base: 'riso', inkA: '#2547c8', inkB: '#ff6f91' },
    'riso-make': { base: 'riso', inkA: '#1f6b5c', inkB: '#ff7a3d' },
    // newspaper stock without the coarse dot screen, so small type stays readable (photos are screened by hand)
    cutting: { base: 'newsprint', screen: 'none', halftone: 0, contrast: 0.04, through: 0.22, age: 0.22 },
    // uncoated stock with fibres and a little age, so the calendar reads as paper rather than a print-out
    calendar: { base: 'original', stock: 'offset', grain: 0.14, age: 0.08 },
    // a colour photo print that has been handled: film grain and a touch of age
    print: { base: 'photo', grain: 0.24, age: 0.14, fade: 0.05 },
  },
  // how far each spread's backdrop is faded towards plain paper so the clippings read clearly
  // (0 = printed as is, 1 = blank sheet); a zone can override it with its own `wash`
  sheetWash: 0.6,
  // glossy paper and tape catching the light as the mouse moves (WebGL); off for a calmer, matte board
  reflections: false,
  // the faces the clipping editor offers for labels (all loaded in index.html)
  labelFonts: {
    typewriter: ['Courier Prime', 'Special Elite', 'Cutive Mono', 'IBM Plex Mono'],
    handwritten: ['Caveat', 'Permanent Marker', 'Reenie Beanie', 'Rock Salt', 'Homemade Apple'],
    display: ['Archivo Black', 'Anton', 'Bebas Neue', 'Oswald', 'Alfa Slab One', 'Ultra', 'Bungee', 'Rubik Mono One', 'Righteous'],
    serif: ['Abril Fatface', 'Playfair Display', 'Bodoni Moda', 'DM Serif Display', 'Fraunces', 'Libre Baskerville', 'Cormorant Garamond'],
    script: ['Shrikhand', 'Pacifico', 'Lobster'],
    blackletter: ['UnifrakturMaguntia'],
    sans: ['DM Sans'],
  },
  zones: [
    { id: 'make', title: 'MAKE', rect: [0.025, 0.04, 0.465, 0.44], sheet: '~patent', sheetLook: 'original', angle: -1.6, scrap: null },
    { id: 'machines', title: 'MACHINES', rect: [0.52, 0.05, 0.45, 0.43], sheet: '~ledger', sheetLook: 'sun-bleached', angle: 1.3, scrap: null },
    { id: 'play', title: 'PLAY', rect: [0.03, 0.535, 0.42, 0.415], sheet: '~goose', sheetLook: 'sun-bleached', angle: 1.1, scrap: null },
    { id: 'out', title: 'OUT THERE', rect: [0.48, 0.525, 0.49, 0.43], sheet: '~map', sheetLook: 'original', angle: -1.1, scrap: null },
  ],
  accents: [],
  newsroom: {
    // the clock's ransom letters and date strip, glued straight onto the board (sheet: '~postcard' puts them on an
    // old postcard); the calendar hangs under it
    // (date: true adds a typewritten date strip under the time)
    clock: { rect: [0.025, 0.035, 0.24, 0.2], sheet: null, date: false, angle: 2.2 },
    calendar: { rect: [0.025, 0.28, 0.245, 0.68], angle: -1.2 },
    // (caption: true adds the picture's title on a typewritten strip)
    potd: { rect: [0.285, 0.05, 0.35, 0.56], angle: 1.3, caption: false },
    // Open-Meteo's forecast, refreshed every half hour, for the city your time zone is named after; for anywhere else
    // right-click it, or add place: 'Reykjavik', lat: 64.15, lon: -21.94 here
    weather: { rect: [0.285, 0.63, 0.14, 0.34], angle: 1.8 },
    // a few events from Wikipedia's "on this day", under the calendar
    otd: { rect: [0.025, 0.765, 0.245, 0.22], angle: 0.8, count: 2 },
    stock: { rect: [0.445, 0.64, 0.16, 0.32], angle: -2.2, symbol: '^GSPC', name: 'S&P 500', link: 'https://finance.yahoo.com/quote/%5EGSPC' },
    news: { rect: [0.66, 0.035, 0.325, 0.93], count: 6 },
  },
  // Desktop items that aren't in `items` below are printed by kind. Pictures are printed as themselves (a photo
  // print, or a die-cut sticker when the file has a transparent background); folders, documents, archives and
  // the rest get a stand-in from Wikimedia Commons ('@<kind>' in vendor/clippings.js); programs and
  // anything else get their own Windows icon, die-cut like a sticker. `ext` says which files are which kind;
  // `art` is how they're printed (same fields as an item). Right-click one, "Edit all folders…" (or whichever)
  // to change the picture or print for the whole kind; "Edit clipping…" still gives one item its own.
  kinds: {
    folder:      { name: 'folders', art: { zone: 'machines', look: 'magazine', edge: 'sticker', size: 135 } },
    image:       { name: 'pictures', ext: ['jpg', 'jpeg', 'jfif', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico'],
                   // the file name is on the hover card; a label on the photo itself is one click away in the editor
                   art: { zone: 'make', look: 'photo', edge: 'clean', paper: 'handled', tape: 'corners', size: 175, labelHidden: true,
                          edgeTweak: { border: 9, borderColor: '#f8f5ec', shadow: 0.55 } } },
    document:    { name: 'documents', ext: ['txt', 'md', 'rtf', 'doc', 'docx', 'odt', 'pdf', 'epub', 'log', 'pages'],
                   art: { zone: 'machines', look: 'photo', edge: 'scissors', size: 130, tape: 'top' } },
    spreadsheet: { name: 'spreadsheets', ext: ['xls', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'numbers'],
                   art: { zone: 'machines', look: 'magazine', edge: 'sticker', size: 120 } },
    code:        { name: 'scripts', ext: ['js', 'mjs', 'ts', 'py', 'ps1', 'bat', 'cmd', 'sh', 'json', 'html', 'css', 'c', 'cpp', 'h', 'cs', 'rs', 'go', 'java', 'lua', 'ahk', 'reg', 'ini', 'yaml', 'yml', 'toml', 'xml'],
                   art: { zone: 'machines', look: 'old photo', edge: 'scissors', size: 150 } },
    archive:     { name: 'archives', ext: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab'],
                   art: { zone: 'out', look: 'magazine', edge: 'sticker', size: 125 } },
    disc:        { name: 'disc images', ext: ['iso', 'img', 'vhd', 'vhdx', 'bin', 'cue', 'nrg'],
                   art: { zone: 'out', look: 'magazine', edge: 'sticker', size: 105 } },
    video:       { name: 'videos', ext: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v', 'flv', 'mpg', 'mpeg'],
                   art: { zone: 'play', look: 'magazine', edge: 'sticker', size: 130 } },
    audio:       { name: 'sound files', ext: ['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'mid', 'midi', 'aiff'],
                   art: { zone: 'play', look: 'magazine', edge: 'sticker', size: 115 } },
    // everything else: its Windows icon, die-cut with a cream sticker rim
    program:     { name: 'programs', art: { zone: 'out', look: 'magazine', edge: 'sticker', paper: 'fresh', size: 105 } },
  },
  // Desktop items with a picture of their own, by name. `also` lists other names for the same thing.
  items: {
    // MAKE
    'Pictures':                 { zone: 'make', look: 'magazine', edge: 'sticker', size: 160, hero: true, label: 'red', also: ['Photos', 'Adobe Photoshop', 'Krita', 'Paint.NET'] },
    'Sculpture':                { zone: 'make', look: 'riso-make', edge: 'sticker', size: 170, hero: true, also: ['ZBrush'] },
    'Living room':              { zone: 'make', look: 'magazine', edge: 'sticker', size: 165, also: ['SketchUp', 'Sweet Home 3D'] },
    'Wallpapers':               { zone: 'make', look: 'magazine', edge: 'sticker', size: 135, tape: 'top', also: ['Wallpaper'] },
    'Writing':                  { zone: 'make', look: 'magazine', edge: 'sticker', size: 120, label: 'mustard', also: ['Notepad', 'Microsoft Word', 'Word', 'LibreOffice Writer'] },
    'Blender':                  { zone: 'make', look: 'riso-make', edge: 'sticker', size: 120 },
    'Workshop':                 { zone: 'make', look: 'magazine', edge: 'sticker', size: 120, also: ['FreeCAD', 'Autodesk Fusion'] },
    'Mosaic':                   { zone: 'make', look: 'photo', edge: 'hand cut', size: 130, tape: 'corners', also: ['Piskel'] },
    'Furniture':                { zone: 'make', look: '70s', edge: 'sticker', size: 120, also: ['IKEA'] },
    'desktop.html':             { zone: 'make', look: 'magazine', edge: 'sticker', size: 125, label: 'ransom' },
    // PLAY
    'Model trains':             { zone: 'play', look: 'magazine', edge: 'sticker', size: 215, hero: true, label: 'red', also: ['Trains', 'Train Simulator'] },
    'Old computers':            { zone: 'play', look: '70s', edge: 'sticker', size: 150, hero: true, also: ['RetroArch', 'ScummVM'] },
    'Strategy':                 { zone: 'play', look: 'comic', edge: 'sticker', size: 150, also: ['Age of Empires II', 'Total War'] },
    'Minecraft':                { zone: 'play', look: 'magazine', edge: 'sticker', size: 145, also: ['Minecraft Launcher'] },
    'Gardening':                { zone: 'play', look: 'sun-bleached', edge: 'scissors', size: 130, also: ['Garden', 'Stardew Valley'] },
    'Architecture':             { zone: 'play', look: 'xerox', edge: 'torn', size: 125, label: 'red', also: ['Cities Skylines', 'SimCity'] },
    'Board games':              { zone: 'play', look: 'magazine', edge: 'sticker', size: 115, label: 'ransom', also: ['Games', 'games'] },
    'Films':                    { zone: 'play', look: 'b&w photo', edge: 'scissors', size: 110, also: ['Movies', 'VLC media player'] },
    'Racing':                   { zone: 'play', look: '70s', edge: 'sticker', size: 98, label: 'mustard', also: ['Forza Horizon 5', 'Assetto Corsa'] },
    // MACHINES
    'Parrot':                   { zone: 'machines', look: 'magazine', edge: 'sticker', size: 155, hero: true, label: 'red', also: ['Microsoft Copilot', 'Copilot', 'Gemini'] },
    'Chess':                    { zone: 'machines', look: 'magazine', edge: 'sticker', size: 150, label: 'mustard', also: ['Lichess', 'Chess.com'] },
    'Space':                    { zone: 'machines', look: 'newsprint', edge: 'sticker', size: 150, hero: true, also: ['Stellarium', 'Kerbal Space Program'] },
    'Calculator':               { zone: 'machines', look: 'b&w photo', edge: 'sticker', size: 145, also: ['Microsoft Excel', 'Excel', 'LibreOffice Calc'] },
    'Museum':                   { zone: 'machines', look: 'xerox', edge: 'sticker', size: 125, also: ['History'] },
    'Cats':                     { zone: 'machines', look: 'newsprint', edge: 'sticker', size: 130, also: ['Cat'] },
    'Passwords':                { zone: 'machines', look: 'engraving', edge: 'sticker', size: 125, label: 'mustard', also: ['KeePass', 'KeePassXC', '1Password'] },
    'Bugs':                     { zone: 'machines', look: 'magazine', edge: 'sticker', size: 95, also: ['Bug reports'] },
    'Recipes':                  { zone: 'machines', look: '70s', edge: 'sticker', size: 88, also: ['Cooking'] },
    // MACHINES: folders
    'Projects':                 { zone: 'machines', look: 'old photo', edge: 'sticker', size: 120, label: 'ransom', also: ['projects', 'Code', 'code'] },
    'New folder':               { zone: 'machines', look: 'old photo', edge: 'scissors', size: 100, also: ['Misc', 'misc'] },
    'Programs':                 { zone: 'machines', look: 'xerox', edge: 'sticker', size: 90, also: ['Software', 'software'] },
    // OUT THERE: the web, maps and pictures
    'Browser':                  { zone: 'out', look: 'magazine', edge: 'sticker', size: 150, hero: true, label: 'red', also: ['Google Chrome', 'Microsoft Edge', 'Brave', 'Vivaldi'] },
    'Home movies':              { zone: 'out', look: 'riso-out', edge: 'sticker', size: 110, also: ['Videos', 'DaVinci Resolve'] },
    'Atlas':                    { zone: 'out', look: 'riso-out', edge: 'sticker', size: 100, also: ['Maps', 'Google Maps'] },
    'Birdsong':                 { zone: 'out', look: 'magazine', edge: 'sticker', size: 100, label: 'mustard', also: ['Spotify', 'Music'] },
    'Old photos':               { zone: 'out', look: 'old photo', edge: 'scissors', size: 105, also: ['Family photos'] },
    // OUT THERE: going places and dressing up
    'Stereoscope':              { zone: 'out', look: 'cyanotype', edge: 'sticker', size: 135, hero: true, label: 'red', also: ['3D photos'] },
    'Travel':                   { zone: 'out', look: 'cyanotype', edge: 'scissors', size: 130, also: ['Flights', 'Holidays'] },
    'Writing desk':             { zone: 'out', look: 'old photo', edge: 'sticker', size: 110, also: ['Letters', 'Remote Desktop Connection'] },
    'Russian dolls':            { zone: 'out', look: 'magazine', edge: 'sticker', size: 105, also: ['Backups', 'Oracle VirtualBox'] },
    'Armour':                   { zone: 'out', look: 'cyanotype', edge: 'scissors', size: 100, also: ['Windows Security'] },
    'Carnival':                 { zone: 'out', look: 'b&w photo', edge: 'sticker', size: 130, tape: 'top', also: ['Theatre', 'Costumes'] },
    // OUT THERE: what comes down from it
    'Cleaning':                 { zone: 'out', look: 'magazine', edge: 'sticker', size: 95, label: 'red', also: ['CCleaner', 'BleachBit'] },
    'Downloads':                { zone: 'out', look: 'magazine', edge: 'sticker', size: 92 },
    // and where it all goes in the end (the skin adds the Recycle Bin itself; it isn't a file on the Desktop)
    'Recycle Bin':              { zone: 'out', look: 'old photo', edge: 'scissors', size: 115, label: 'type' },
  },
};
for (const [name, art] of Object.entries(ART.items)) for (const other of art.also || []) {
  // not enumerable: found by name, but not listed as items of their own
  if (!ART.items[other]) Object.defineProperty(ART.items, other, { value: art });
  if (CLIPPINGS[name] && !CLIPPINGS[other]) Object.defineProperty(CLIPPINGS, other, { value: CLIPPINGS[name] });
}
