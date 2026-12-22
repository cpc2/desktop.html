// The pattern book: small letters, spot motifs and the thread box. A motif is rows of letters, each letter a
// colour in KEY and a dot bare linen; `mirror` patterns give the left half and the middle column.
(function () {
  'use strict';
  const FONT = {
    A: '.##.|#..#|####|#..#|#..#', B: '###.|#..#|###.|#..#|###.', C: '.###|#...|#...|#...|.###', D: '###.|#..#|#..#|#..#|###.',
    E: '####|#...|###.|#...|####', F: '####|#...|###.|#...|#...', G: '.###|#...|#.##|#..#|.###', H: '#..#|#..#|####|#..#|#..#',
    I: '#|#|#|#|#', J: '..##|...#|...#|#..#|.##.', K: '#..#|#.#.|##..|#.#.|#..#', L: '#..|#..|#..|#..|###',
    M: '#...#|##.##|#.#.#|#...#|#...#', N: '#..#|##.#|#.##|#..#|#..#', O: '.##.|#..#|#..#|#..#|.##.', P: '###.|#..#|###.|#...|#...',
    Q: '.##.|#..#|#..#|#.##|.###', R: '###.|#..#|###.|#.#.|#..#', S: '.###|#...|.##.|...#|###.', T: '###|.#.|.#.|.#.|.#.',
    U: '#..#|#..#|#..#|#..#|.##.', V: '#...#|#...#|.#.#.|.#.#.|..#..', W: '#...#|#...#|#.#.#|##.##|#...#', X: '#..#|#..#|.##.|#..#|#..#',
    Y: '#.#|#.#|.#.|.#.|.#.', Z: '####|...#|.##.|#...|####', 0: '.#.|#.#|#.#|#.#|.#.', 1: '.#.|##.|.#.|.#.|###', 2: '###.|...#|.##.|#...|####',
    3: '###.|...#|.##.|...#|###.', 4: '#..#|#..#|####|...#|...#', 5: '####|#...|###.|...#|###.', 6: '.##.|#...|###.|#..#|.##.',
    7: '####|...#|..#.|.#..|.#..', 8: '.##.|#..#|.##.|#..#|.##.', 9: '.##.|#..#|.###|...#|.##.', ' ': '..|..|..|..|..', '.': '.|.|.|.|#',
    ',': '..|..|..|.#|#.', '-': '...|...|###|...|...', '–': '...|...|###|...|...', '_': '....|....|....|....|####', '(': '.#|#.|#.|#.|.#', ')': '#.|.#|.#|.#|#.',
    "'": '#|#|.|.|.', '’': '#|#|.|.|.', '&': '.#..|#.#.|.#..|#.##|.##.', '!': '#|#|#|.|#', '?': '##.|..#|.#.|...|.#.', '+': '...|.#.|###|.#.|...',
    ':': '.|#|.|#|.', '/': '..#|..#|.#.|#..|#..', '#': '.#.#.|#####|.#.#.|#####|.#.#.', '@': '.##.|#..#|#.##|#...|.##.', '=': '...|###|...|###|...',
    '[': '##|#.|#.|#.|##', ']': '##|.#|.#|.#|##', '%': '#..#|...#|.##.|#...|#..#', '…': '.....|.....|.....|.....|#.#.#', '"': '#.#|#.#|...|...|...',
  };
  // accents, two rows above the letter: any Latin name can be sewn
  const ACCENT = { '\u0301': '..#|.#.', '\u0300': '#..|.#.', '\u0302': '.#.|#.#', '\u0303': '.#.#|#.#.', '\u0308': '#.#|...', '\u030a': '.#.|.#.', '\u030c': '#.#|.#.' };

  const KEY = { r: '#a3292d', R: '#c9443f', p: '#d98a8c', P: '#eec0b6', b: '#28406b', B: '#4a6ea3', s: '#9db8cf', g: '#3f5f36', G: '#6d8b49', l: '#a7b46a',
    y: '#d9a53a', Y: '#f0cf74', o: '#c96f2d', n: '#5a3a22', N: '#8d6239', t: '#c6a06c', w: '#fbf6e8', k: '#2a211c', v: '#6a4a78', V: '#a084ac', e: '#e4dac2', q: '#77716a' };

  const SPOTS = {
    heart: { mirror: true, rows: ['.rr.', 'rRrr', 'rrrr', 'rrrr', '.rrr', '..rr', '...r'] },
    tulip: { mirror: true, rows: ['...r', '.r.r', '.rRr', '.rRr', '.rrr', '..rr', '...g', 'G..g', 'gG.g', '.gGg', '..gg', '...g'] },
    bird: { rows: ['......bb...', '.....bBBb..', '.....bBkBy.', 'b....bBBb..', 'bb..bBBBb..', 'bBbbBBrrb..', '.bBBBrrrb..', '..bbbrrb...', '....bbb....', '....y.y....'] },
    berry: { mirror: true, rows: ['...g', 'g.gg', '.ggG', 'rrgr', 'rRry', 'ryrr', 'rrrR', '.rrr', '.ryr', '..rr', '...r'] },
    star: { mirror: true, rows: ['....y', '....y', '...yY', 'yyyYY', '.yYYY', '..yYY', '.yYyy', 'yyy.y', 'y....'], },
    snow: { mirror: true, rows: ['b...b', '.b..B', '..b.b', '...bB', 'bBbBw', '...bB', '..b.b', '.b..B', 'b...b'] },
    cat: { rows: ['k....k.....', 'kk..kk.....', 'kkkkkk.....', 'kykkyk.....', 'kkkkkk....k', '.kkkkkk...k', '..kkkkkk..k', '..kkkkkkk.k', '..kkkkkkkkk', '..kkkkkkkk.', '..kk.kk.kk.'] },
    crown: { mirror: true, rows: ['.....y', 'y...yY', 'yy.yYy', 'yYyYyr', 'yYYYYY', 'yryYbY', 'yyyyyy'] },
    clover: { mirror: true, rows: ['..gg.', '.gGGg', '.gGGg', 'gggg.', 'GGGgg', 'GGGgg', 'ggg.g', '....g', '...gg'] },
    moth: { mirror: true, rows: ['v....n', '.v..n.', 'VVv..n', 'VyVv.n', 'VVyVvn', '.VVVvn', '..vvVn', '.vVVvn', '.vyV.n', '..vv..'] },
    pansy: { mirror: true, rows: ['.vv.', 'vVVv', 'vVVv', '.vvy', 'VVyY', 'VVVy', '.VVV', '..g.', '.gg.', '...g'] },
    fish: { rows: ['...oooo....', 'o.oRRRRoo..', 'ooRRwRRRko.', 'oRRwRRwRRRo', 'ooRRwRRRoo.', 'o.oRRRRoo..', '...oooo....'] },
    pear: { mirror: true, rows: ['...n', '.ggn', '...l', '..ll', '..lY', '.llY', 'llYY', 'lYYl', 'llll', '.lll'] },
    key: { rows: ['.yyy......', 'yY.Yy.....', 'y...yyyyyy', 'yY.Yy..y.y', '.yyy...y.y'] },
  };

  // eighty-odd threads, wound so that any icon finds its colours
  const THREADS = ('fbf6e8 e9e1cf cfc6b4 a9a196 827b73 5f5953 3f3a37 211d1c f3c9c0 e79a93 d86a66 c03f40 962a30 651c24 f6b7a0 ee8b66 dd6237 b7451f 7e2d17 f04a3c dc2a2c b01c26 ' +
    'f7cf9a f0ab54 df8527 b2621b f8e59a f3cd50 dfae24 a87c18 f1f0b4 d8d96b b0b637 7f8528 cfe3a6 9fc56b 6d9f3f 46742d 2b4c22 bfe3c4 7fc090 429263 236545 164030 ' +
    'b9e4de 74c3bd 339490 1c6466 123f45 bfe2f2 82c0e4 429bd1 1f73ae 17507f 12314f c3d0f0 8ea6e0 5b78c9 3a52a3 27356f 171e42 d6c8ec ab93d8 7f61b9 583d8d 352458 ' +
    'edc4e2 d78dc3 b4539b 7f2f6c f5b9cd e97fa3 cf4676 962450 e5cdb0 cda57a a97848 7d5230 543520 35211a d9b9a0 b48b74 ffffff').split(' ').map((c) => '#' + c);

  /** Rows of a motif, mirrored when only half is written down. */
  function rows(name) {
    const m = SPOTS[name];
    return m.mirror ? m.rows.map((r) => r + [...r].reverse().join('').slice(1)) : m.rows;
  }

  /** A word in the small letters: { w, on: [[x, y]…] }, y -2…4. */
  function word(text) {
    const on = []; let x = 0;
    for (const ch of text.normalize('NFD').toUpperCase()) {
      if (ACCENT[ch]) {
        const mark = ACCENT[ch].split('|');
        mark.forEach((r, y) => [...r].forEach((c, i) => c === '#' && on.push([Math.max(0, x - 5) + i, y - 3])));
        continue;
      }
      const glyph = FONT[ch];
      if (!glyph) { if (/\p{L}|\p{N}/u.test(ch)) return null; continue; } // a script the pattern book doesn't have
      const lines = glyph.split('|');
      lines.forEach((r, y) => [...r].forEach((c, i) => c === '#' && on.push([x + i, y])));
      x += lines[0].length + 1;
    }
    return { w: Math.max(0, x - 1), on };
  }

  window.Pattern = { KEY, THREADS, SPOTS: Object.keys(SPOTS), rows, word };
})();
