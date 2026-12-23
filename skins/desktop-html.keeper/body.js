// Where the hands go: rings around the hidden face, cut off by the top and bottom of the screen, so that left and right
// they pile up like the feathers of two wings.
(function () {
  'use strict';

  /** the most generous hands that still make `count` places. Returns { k, places: [{ x, y, angle, ring }] }, y upwards */
  function arrange(count, w, h, face) {
    const cx = w / 2, cy = h / 2;
    const attempt = (k) => {
      const places = [], sideways = 11.2 * k, outwards = 15.2 * k, mx = cx - 7.5 * k, my = cy - 6.4 * k;
      for (let ring = 0; ring < 14; ring++) {
        // the rings are a little wider than tall, like the screen
        const rx = face.x + 7.2 * k + ring * outwards, ry = face.y + 6.6 * k + ring * outwards;
        if (rx > mx + 1 && ry > my + 1 && (rx - mx) > outwards * .4) break;
        const at = (a) => [Math.cos(a) * rx, Math.sin(a) * ry];
        // the part of a quarter ring that is on the screen
        let from = 0, to = Math.PI / 2;
        if (rx > mx) from = Math.acos(Math.min(1, mx / rx));
        if (ry > my) to = Math.asin(Math.min(1, my / ry));
        if (to <= from) continue;
        // walk along the right half from below to above
        const steps = 240, spans = [];
        if (from > 0) spans.push([-to, -from], [from, to]); else spans.push([-to, to]);
        for (const [a0, a1] of spans) {
          let long = 0; const track = [[a0, 0]];
          for (let i = 1; i <= steps; i++) {
            const a = a0 + (a1 - a0) * i / steps, p = at(a), q = at(a0 + (a1 - a0) * (i - 1) / steps);
            long += Math.hypot(p[0] - q[0], p[1] - q[1]); track.push([a, long]);
          }
          const whole = to >= Math.PI / 2 - .001; // the ring closes over the top: leave half a gap on each side of it
          const n = whole ? Math.floor(long / sideways) : Math.floor(long / sideways) + 1;
          for (let i = 0; i < n; i++) {
            const want = whole ? (i + .5) / n * long : n === 1 ? long / 2 : i / (n - 1) * long;
            const a = track.find((t) => t[1] >= want - .01)[0], [x, y] = at(a);
            // fingers point away from the face, and a little towards the corners
            const angle = Math.atan2(y * 1.12, x);
            places.push({ x: cx + x, y: cy + y, angle, ring, right: true }, { x: cx - x, y: cy + y, angle: Math.PI - angle, ring, right: false });
          }
        }
      }
      return places;
    };
    let low = 3, high = 19;
    for (let i = 0; i < 22; i++) { const k = (low + high) / 2; if (attempt(k).length >= count) low = k; else high = k; }
    return { k: low, places: attempt(low) };
  }

  window.Body = { arrange };
})();
