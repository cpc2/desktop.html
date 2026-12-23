// The engraving press: draws bodies in white lines on black. The lines follow a coordinate that runs along each limb,
// so they wrap around it; they split in two where the surface turns towards you and there is room for more, like the
// ridges of a fingerprint, and they swell with the light. Nothing here knows about the Desktop.
(function () {
  'use strict';

  const ENGRAVE = `
    uniform float uDense;                // device pixels per CSS pixel
    uniform highp sampler2D uDepth;      // what is in front, drawn beforehand
    uniform vec2 uSize; uniform vec4 uVoid;   // the dark in the middle that the arms come out of: centre, radii
    out vec4 ink;

    float hash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
    vec3 hash3(vec3 p) { return vec3(hash(p), hash(p + 17.3), hash(p + 41.7)); }
    float noise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }

    const float DEEP = 4000.;
    float depthAt(vec2 at) { return (.5 - texelFetch(uDepth, ivec2(clamp(at, vec2(0), uSize - 1.)), 0).r) * DEEP; }

    // x: 1 where something in front cuts a black gap into this, y: how much light things in front take away
    vec2 behind(float z, float gap, float reach) {
      float cut = 0., shade = 0.; vec2 at = gl_FragCoord.xy;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * .5236; vec2 d = vec2(cos(a), sin(a));
        cut = max(cut, step(z + 14., depthAt(at + d * gap)));
      }
      float turn = hash(vec3(at, 1.)) * 6.283;
      for (int i = 0; i < 14; i++) {
        float r = (float(i) + .5) / 14., a = float(i) * 2.399 + turn;
        vec2 d = vec2(cos(a), sin(a)) * r * reach + vec2(-.35, .45) * reach * .6;
        float over = depthAt(at + d) - z;
        shade += smoothstep(8., 30., over) * (1. - r * .55);
      }
      return vec2(cut, shade / 9.5);
    }

    // white lines along s covering 'tone' of the surface, about 'pitch' pixels apart whatever the scale
    float lines(float s, float tone, float pitch) {
      float g = max(length(vec2(dFdx(s), dFdy(s))), 1e-5);
      float level = -log2(g * pitch), f = fract(level), rate = exp2(floor(level));
      float gap = 1. / (g * rate), u = s * rate;
      f = smoothstep(.12, .88, f);
      float h1 = tone * gap / (2. * (1. + f)), h2 = f * h1;
      float d1 = abs(fract(u + .5) - .5) * gap, d2 = abs(fract(u) - .5) * gap;
      float w = max(smoothstep(-.55, .55, h1 - d1) * smoothstep(.0, .35, h1), smoothstep(-.55, .55, h2 - d2) * smoothstep(.0, .35, h2));
      return mix(w, tone, smoothstep(1.4, .7, gap / (1. + f)));   // too small to draw: leave the grey
    }

    // lines crossing the first ones cut the darker tones into dashes and lozenges
    float engrave(float s, float across, float tone, float pitch) {
      float w = lines(s, tone, pitch);
      float dark = smoothstep(.46, .16, tone) * .5;
      return dark > .02 ? min(w, lines(across, 1. - dark, pitch * 1.15) + step(dark, .02)) : w;
    }

    float inTheDark(vec2 at) { return uVoid.z < 1. ? 1. : smoothstep(1., 1.62, length((at - uVoid.xy) / uVoid.zw)); }
    // broken stone: flat faces at odd angles, each hatched its own way. xyz: direction of its lines, w: distance to a crack
    vec4 stone(vec3 p) {
      vec3 i = floor(p - .5), near = vec3(0); float a = 9., b = 9.;
      for (int k = 0; k < 8; k++) {
        vec3 c = i + vec3(k & 1, (k >> 1) & 1, k >> 2), at = c + .15 + .7 * hash3(c); float d = distance(at, p);
        if (d < a) { b = a; a = d; near = c; } else b = min(b, d);
      }
      return vec4(hash3(near + 5.) * 2. - 1., b - a);
    }

    uniform vec3 uKey;                   // where the light comes from
    float lit(vec3 n, float open) {
      float key = clamp(dot(n, uKey) * .86 + .14, 0., 1.);
      float back = pow(clamp(1. - n.z, 0., 1.), 3.) * clamp(dot(n, normalize(vec3(-sign(uKey.x) * .8, -.35, .1))) + .25, 0., 1.);
      return key * key * .62 * mix(.12, 1., open * open) + key * .30 * open + back * .42 * open + .03;
    }
    // a hairline around the outside, so that the dark side doesn't dissolve: where what lies next to it is far behind
    float contour(float z) {
      float out_ = 0.; vec2 at = gl_FragCoord.xy;
      for (int i = 0; i < 8; i++) { float a = float(i) * .7854; out_ = max(out_, step(depthAt(at + vec2(cos(a), sin(a)) * 1.15), z - 16.)); }
      return out_;
    }`;

  const HAND_VERTEX = `
    layout(location=0) in float aStripe; layout(location=1) in vec4 aDigit; layout(location=2) in float aInk;
    layout(location=3) in vec4 iAt;      // x, y, z in pixels; pixels per centimetre
    layout(location=4) in vec4 iTurn;    // quaternion
    layout(location=5) in vec4 iCurl; layout(location=6) in vec4 iMore;  // curl of index..little; thumb, mirror, thickness, seed
    layout(location=7) in vec4 iLook;    // stone, light, wave, hidden above (cm)
    uniform highp usampler2D uPlace; uniform mediump sampler2D uShade; uniform vec3 uLow, uHigh; uniform int uPoints, uSteps; uniform vec2 uView;
    out vec3 vNormal, vRest; out float vStripe, vOpen, vInk, vZ; flat out vec4 vLook; flat out float vSeed, vPitch;
    vec3 spin(vec3 v, vec4 q) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    ivec2 cell(int i) { return ivec2(i & 1023, i >> 10); }
    vec3 place(int step) { return mix(uLow, uHigh, vec3(texelFetch(uPlace, cell(step * uPoints + gl_VertexID), 0).xyz) / 65535.); }
    vec4 shade(int step) {
      vec3 t = texelFetch(uShade, cell(step * uPoints + gl_VertexID), 0).xyz; vec2 o = t.xy * 2. - 1.;
      vec3 n = vec3(o, 1. - abs(o.x) - abs(o.y)); if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
      return vec4(normalize(n), t.z);
    }
    void main() {
      float curl = clamp(dot(aDigit, iCurl) + (1. - dot(aDigit, vec4(1))) * iMore.x, 0., 1.) * float(uSteps - 1);
      int a = min(int(curl), uSteps - 2); float f = curl - float(a);
      vec3 p = mix(place(a), place(a + 1), f); vec4 s = mix(shade(a), shade(a + 1), f);
      vec3 n = normalize(s.xyz);
      float fleshy = smoothstep(7.5, 11., aStripe);
      p += n * iMore.z * mix(.5, 1., fleshy);
      p.y -= 6.;                         // turn about the palm
      p.x *= iMore.y; n.x *= iMore.y;
      p = spin(p, iTurn); n = spin(n, iTurn);
      p.xy *= 1. + p.z * .016;           // what reaches towards you is larger
      vec3 at = vec3(iAt.xy, iAt.z) + p * iAt.w;
      gl_Position = vec4(at.xy / uView * 2. - 1., -at.z / 2000., 1.);
      vNormal = n; vRest = place(0); vStripe = aStripe; vOpen = s.w; vInk = aInk; vZ = at.z; vLook = iLook; vSeed = iMore.w; vPitch = clamp(2.05 + iAt.w * .075, 2.4, 4.6);
    }`;

  const HAND_FRAGMENT = `
    in vec3 vNormal, vRest; in float vStripe, vOpen, vInk, vZ; flat in vec4 vLook; flat in float vSeed, vPitch;
    void main() {
      if (vStripe < -90.) discard;
      vec3 n = normalize(vNormal); float old = vLook.x;
      vec2 front = behind(vZ, 2.9, 34.);
      if (front.x > .5) { ink = vec4(0, 0, 0, 1); return; }
      float wobble = (noise(vRest * .9 + vSeed) - .5) * .5 + (noise(vRest * 3.1 + vSeed) - .5) * .10;
      float swell = exp(-pow((vStripe - vLook.z) / 2.6, 2.)); // what runs down the arm when something is opened
      float s = vStripe + wobble - swell * 1.6, across = vRest.x * 1.1 + vRest.z * .5 + wobble, crack = 0., open = vOpen;
      if (old > .01) {
        // it turns to stone from the wrist up
        float front = old * 34. - 14. + (noise(vRest * .8 + vSeed) - .5) * 5.;
        if (vStripe < front) {
          vec4 f = stone(vRest * .62 + vSeed);
          n = normalize(n + f.xyz * .55);
          s = dot(vRest, normalize(f.xyz + vec3(0, .8, 0))) * 1.15; across = dot(vRest, normalize(f.yzx));
          crack = smoothstep(.10, .03, f.w); open *= .9;
        }
        crack = max(crack, smoothstep(.35, .1, abs(vStripe - front)));
      }
      float tone = lit(n, open) * (1. - .85 * clamp(front.y, 0., 1.));
      tone = clamp(tone * (1. + vLook.y) + swell * .55, 0., .97) * (1. - .92 * smoothstep(.10, .62, vInk)) * (1. - crack);
      float dark = inTheDark(gl_FragCoord.xy);
      tone *= dark;
      float w = engrave(s, across, tone, vPitch * mix(1., uDense, .6));
      w *= 1. - smoothstep(.55, .8, vInk);
      w = max(w, contour(vZ) * (.45 + .4 * open) * dark);
      ink = vec4(vec3(w), 1);
    }`;

  // Reliefs: normals, shade and height as pictures, engraved the way medals were: straight lines that bend over the relief.
  const RELIC_VERTEX = `
    layout(location=3) in vec4 iAt;      // x, y, z, half its size in pixels
    layout(location=4) in vec4 iLook;    // layer, colour 0..1, light, turn
    uniform vec2 uView; out vec2 vUv; flat out vec4 vAt, vLook;
    void main() {
      vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vUv = vec2(c.x, -c.y) * .5 + .5;
      vec2 at = iAt.xy + c * iAt.w; gl_Position = vec4(at / uView * 2. - 1., -iAt.z / 2000., 1.); vAt = iAt; vLook = iLook;
    }`;
  const RELIC_COMMON = `
    in vec2 vUv; flat in vec4 vAt, vLook;
    uniform mediump sampler2DArray uRelief, uPaint;
    float put(vec4 r, out float z) { z = vAt.z + (r.w - .35) * vAt.w * 1.1; return .5 - z / 4000.; }`;
  const RELIC_DEPTH = `${RELIC_COMMON}
    void main() { if (texture(uPaint, vec3(vUv, vLook.x)).a < .5) discard; float z; gl_FragDepth = put(texture(uRelief, vec3(vUv, vLook.x)), z); }`;
  const RELIC_FRAGMENT = `${RELIC_COMMON}
    void main() {
      vec4 paint = texture(uPaint, vec3(vUv, vLook.x)), r = texture(uRelief, vec3(vUv, vLook.x));
      if (paint.a < .5) discard;
      float z; gl_FragDepth = put(r, z);
      vec2 front = behind(z, 2.0, 16.);
      if (front.x > .5) { ink = vec4(0, 0, 0, 1); return; }
      vec3 n = vec3(r.xy * 2. - 1., 0); n.z = sqrt(max(0., 1. - dot(n.xy, n.xy)));
      vec3 colour = pow(paint.rgb / max(paint.a, .01), vec3(1.)); float light = dot(colour, vec3(.3, .59, .11));
      float key = clamp(dot(n, uKey) * .8 + .3, 0., 1.) * mix(.25, 1., r.z);
      float tone = clamp(light * .80 + .08, 0., 1.) * mix(.10, 1.32, key * key) * (1. - .6 * clamp(front.y, 0., 1.)) * (1. + .35 * vLook.z) + .02;
      vec2 px = (vUv - .5) * 2. * vAt.w;
      float s = (px.y * .97 + px.x * .22 - r.w * vAt.w * .34) / 10.;
      float w = engrave(s, (px.x - px.y * .3 + r.w * vAt.w * .2) / 10., clamp(tone, 0., .96), 2.65 * uDense);
      w = max(w, contour(z) * .95);
      // under the hand that reaches for it, colour comes back into the lines
      vec3 bright = colour / max(max(colour.r, max(colour.g, colour.b)), .02);
      bright = mix(bright, colour, .35); float grey = max(max(colour.r, colour.g), colour.b);
      vec3 inked = mix(vec3(1), mix(vec3(1), bright, smoothstep(.0, .12, grey)), vLook.y) * w;
      inked += colour * vLook.y * .34 * (1. - w);
      ink = vec4(inked, 1);
    }`;

  const HEAD_VERTEX = `
    layout(location=0) in vec3 aPlace; layout(location=1) in vec4 aShade; layout(location=2) in float aStripe;
    uniform vec3 uLow, uHigh; uniform vec4 uAt, uTurn; uniform vec2 uView;
    out vec3 vNormal, vRest; out float vStripe, vOpen, vInk, vZ;
    vec3 spin(vec3 v, vec4 q) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    void main() {
      vec2 o = aShade.xy * 2. - 1.; vec3 n = vec3(o, 1. - abs(o.x) - abs(o.y));
      if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
      vRest = mix(uLow, uHigh, aPlace); vNormal = spin(normalize(n), uTurn);
      vec3 p = spin(vRest, uTurn); p.xy *= 1. + p.z * .008;
      vec3 at = uAt.xyz + p * uAt.w; gl_Position = vec4(at.xy / uView * 2. - 1., -at.z / 2000., 1.);
      vStripe = aStripe; vOpen = aShade.z; vInk = aShade.w; vZ = at.z;
    }`;
  const HEAD_FRAGMENT = `
    in vec3 vNormal, vRest; in float vStripe, vOpen, vInk, vZ; uniform vec4 uLook; // wave, light, pitch, fade below (cm)
    void main() {
      if (vRest.y < uLook.w) discard;
      vec3 n = normalize(vNormal); vec2 front = behind(vZ, 2.8, 60.);
      if (front.x > .5) { ink = vec4(0, 0, 0, 1); return; }
      float tone = lit(n, vOpen) * (1. - .92 * clamp(front.y, 0., 1.)) * (1. + uLook.y);
      float wobble = (noise(vRest * .55) - .5) * .9 + (noise(vRest * 2.1) - .5) * .14;
      float fade = smoothstep(uLook.w, uLook.w + 6.5, vRest.y);
      tone = clamp(tone, 0., .97) * (1. - smoothstep(.15, .7, vInk)) * fade;
      float s = (vStripe + wobble - uLook.x) * 1.35, across = (atan(vRest.x, vRest.z + 1.) * 5. + vRest.y * .3) * 1.2 + wobble;
      float w = engrave(s, across, tone, uLook.z * uDense) * (1. - smoothstep(.5, .75, vInk));
      ink = vec4(vec3(max(w, contour(vZ) * .8 * fade)), 1);
    }`;

  // The halo is the clock: sixty rays, the long broad one for the hour, the long thin one for the minute.
  const HALO_FRAGMENT = `
    in vec2 vUv; flat in vec4 vAt, vLook; uniform vec4 uClock; uniform vec4 uRing; // hour, minute in turns, glow, wave; radii x, y, breadth
    void main() {
      vec2 p = (vUv - .5) * vec2(2, -2) * vAt.w; float k = length(p / uRing.xy); float r = (k - 1.) * min(uRing.x, uRing.y);
      float a = atan(p.x / uRing.x, p.y / uRing.y) / 6.28318; a = fract(a + 1.);
      float n = floor(a * 60. + .5), off = abs(a * 60. - n) / 60. * 6.28318 * length(p); n = mod(n, 60.);
      float five = step(mod(n, 5.), .5), reach = uRing.z * mix(.42, .66, five), w = mix(.8, 1.3, five);
      float to = smoothstep(1., -.6, r / reach) ;
      float ray = smoothstep(.7, -.1, off - w * (1. - r / reach * .85)) * step(0., r) * step(r, reach);
      vec2 clock = vec2(uClock.x, uClock.y); vec2 miss = abs(fract(a - clock + .5) - .5) * 6.28318 * length(p);
      float hour = smoothstep(.7, -.3, miss.x - 5.2 * (1. - r / (uRing.z * .92))) * step(0., r) * step(r, uRing.z * .92);
      float minute = smoothstep(.7, -.3, miss.y - 2.4 * (1. - r / (uRing.z * 1.45))) * step(0., r) * step(r, uRing.z * 1.45);
      float gap = max(step(miss.x, 12.) * step(r, uRing.z), step(miss.y, 6.)) * step(0., r);
      float ring = max(smoothstep(1.6, .6, abs(r + 3.)), smoothstep(1.2, .3, abs(r + 8.)));
      vec2 front = behind(vAt.z, 2.6, 20.);
      float v = max(max(ray * (1. - gap), max(hour, minute)), ring) * (1. - front.x);
      if (v < .02) discard;
      ink = vec4(vec3(v), 1);
    }`;

  // Paper: a strip with something printed on it. Shadow on it is black hatching, the reverse of everything else.
  const PAPER_VERTEX = `
    layout(location=0) in vec3 aAt; layout(location=1) in vec3 aOn; uniform vec2 uView; out vec3 vOn; out float vZ;  // u, v along in pixels, light
    void main() { gl_Position = vec4(aAt.xy / uView * 2. - 1., -aAt.z / 2000., 1.); vOn = aOn; vZ = aAt.z; }`;
  const PAPER_FRAGMENT = `
    in vec3 vOn; in float vZ; uniform sampler2D uPrint; uniform vec4 uRoll;  // height of the picture, how much of its top isn't out yet, a stretch that stays blank
    void main() {
      vec2 front = behind(vZ, 2.4, 26.); if (front.x > .5) { ink = vec4(0, 0, 0, 1); return; }
      float v = vOn.y + uRoll.y; vec3 print = max(texture(uPrint, vec2(vOn.x, v / uRoll.x)).rgb, vec3(step(uRoll.z, vOn.y) * step(vOn.y, uRoll.w)));
      float seen = step(0., dFdx(vOn.x)); vec3 c = mix(vec3(1), print, seen * step(0., v) * step(v, uRoll.x));
      float shade = clamp(vOn.z * (1. - .8 * clamp(front.y, 0., 1.)), 0., 1.);
      float w = shade > .93 ? 1. : lines(vOn.y / 10. + vOn.x * .4, smoothstep(-.05, 1., shade), 3.4 * uDense);
      float edge = smoothstep(0., 1.4, min(vOn.x, 1. - vOn.x) / max(fwidth(vOn.x), 1e-5));
      ink = vec4(c * w * mix(.0, 1., edge), 1);
    }`;

  // A tube from the wrist back into the dark, along a curve. It takes over exactly where the hand's mesh ends.
  const ARM_VERTEX = `
    layout(location=0) in vec2 aAt;      // along 0..1, around 0..1
    layout(location=3) in vec4 iAt; layout(location=4) in vec4 iTurn; layout(location=5) in vec4 iFrom; // shoulder x, y, z, its scale
    layout(location=6) in vec4 iMore;    // bow sideways, mirror, thickness, seed
    layout(location=7) in vec4 iLook;    // stone, light, wave, grown 0..1
    uniform vec2 uView;
    out vec3 vNormal, vRest; out float vStripe, vOpen, vInk, vZ; flat out vec4 vLook; flat out float vSeed, vPitch;
    vec3 spin(vec3 v, vec4 q) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    void main() {
      const float CUT = -10.85;
      vec3 x = spin(vec3(iMore.y, 0, 0), iTurn), y = spin(vec3(0, 1, 0), iTurn);
      vec3 a = spin(vec3(0, CUT, 0), iTurn); a.xy *= 1. + a.z * .016; a = iAt.xyz + a * iAt.w;
      vec3 d = iFrom.xyz; float far = length(d.xy - a.xy);
      vec3 b = a - y * max(far * .36, iAt.w * 7.), c = mix(a, d, .70) + vec3(normalize(vec2(-y.y, y.x) + 1e-5) * iMore.x * far, 0.);
      c.z = mix(a.z, d.z, .55);
      float t = aAt.x * iLook.w, u = 1. - t;
      vec3 p = u*u*u*a + 3.*u*u*t*b + 3.*u*t*t*c + t*t*t*d;
      vec3 T = normalize(3.*u*u*(b-a) + 6.*u*t*(c-b) + 3.*t*t*(d-c));
      vec3 S = normalize(x - T * dot(x, T)), U = normalize(cross(S, -T)) * iMore.y;
      float k = mix(iAt.w, iFrom.w, smoothstep(0., 1., t)), cm = far * t / iAt.w;
      float flesh = 2.46 + 1.45 * smoothstep(0., 11., cm) - .75 * smoothstep(13., 24., cm) + .7 * smoothstep(26., 36., cm);
      float deep = mix(1. / 1.38, .92, smoothstep(0., 12., cm));
      float angle = aAt.y * 6.28318, e = cos(angle), g = sin(angle);
      float cord = .10 * smoothstep(0., 3., cm + 1.) * (1. - smoothstep(6., 16., cm)) * (exp(-pow((e + .20) / .10, 2.)) + exp(-pow((e - .06) / .10, 2.))) * step(0., g);
      float r = flesh + iMore.z + cord;
      vec3 n = normalize(S * e * deep + U * g);
      vec3 at = p + (S * e * r + U * g * r * deep) * k;
      gl_Position = vec4(at.xy / uView * 2. - 1., -at.z / 2000., 1.);
      vNormal = n; vRest = vec3(e * r, -5. - cm, g * r * deep); vStripe = -4.85 - cm + .28 * vRest.z;
      vOpen = 1. - .45 * smoothstep(.45, 1., t); vInk = 0.; vZ = at.z;
      vLook = vec4(iLook.x > .3 ? 1. : 0., iLook.yz, 0.); vSeed = iMore.w; vPitch = clamp(2.05 + iAt.w * .075, 2.4, 4.6);
    }`;

  function start(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    if (!gl) return null;
    const compile = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, `#version 300 es\nprecision highp float; precision highp int;\n${text}`); gl.compileShader(s); return s; };
    /** Compiles in the background, all programs side by side; the first use waits for its own. */
    function program(vertex, fragment) {
      const p = gl.createProgram(), parts = [compile(gl.VERTEX_SHADER, vertex), compile(gl.FRAGMENT_SHADER, fragment)]; let at = null;
      for (const s of parts) gl.attachShader(p, s); gl.linkProgram(p);
      return { p, get at() {
        if (at) return at;
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(parts.map((s) => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(p));
        at = {}; const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < count; i++) { const u = gl.getActiveUniform(p, i).name.replace('[0]', ''); at[u] = gl.getUniformLocation(p, u); }
        for (const s of parts) gl.deleteShader(s);
        return at;
      } };
    }
    const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

    // ---------------------------------------------------------------- the plate: depth first, then lines
    const plate = {};
    function resize(w, h) { if (plate.w !== w || plate.h !== h) { rest(); canvas.width = plate.w = w; canvas.height = plate.h = h; } }
    /** The surfaces it is drawn on are some 100 MB. The canvas keeps the finished picture, so they go while nothing moves. */
    function rest() {
      if (!plate.depth) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteTexture(plate.depth); gl.deleteRenderbuffer(plate.color); gl.deleteRenderbuffer(plate.z);
      for (const f of ['first', 'second']) { gl.deleteFramebuffer(plate[f]); plate[f] = null; }
      plate.depth = null; gl.flush();
    }
    function prepare() {
      const { w, h } = plate; if (plate.depth) return;
      plate.depth = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, plate.depth);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      plate.first ||= gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, plate.first);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, plate.depth, 0); gl.drawBuffers([gl.NONE]);
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      plate.second ||= gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, plate.second);
      plate.color = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, plate.color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, plate.color);
      plate.z = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, plate.z); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, plate.z);
    }

    // ---------------------------------------------------------------- hands
    const hand = program(HAND_VERTEX, ENGRAVE + HAND_FRAGMENT), handDepth = program(HAND_VERTEX, 'void main() {}');
    const meshes = [];
    function addHand(m) {
      const total = m.points * m.steps, rows = Math.ceil(total / 1024);
      const texture = (inner, format, type, data, Kind, channels) => {
        const t = gl.createTexture(), full = new Kind(rows * 1024 * channels); full.set(data);
        gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, inner, 1024, rows, 0, format, type, full);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        return t;
      };
      const place = texture(gl.RGB16UI, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array(bytes(m.position).buffer), Uint16Array, 3);
      const shade = texture(gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, bytes(m.shade), Uint8Array, 3);
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const attribute = (at, data, size, type) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, type, type !== gl.FLOAT, 0, 0);
      };
      attribute(0, Float32Array.from(new Uint16Array(bytes(m.stripe).buffer), (v) => v / 65535 * 40 - 8), 1, gl.FLOAT);
      attribute(1, bytes(m.digit), 4, gl.UNSIGNED_BYTE); attribute(2, bytes(m.ink), 1, gl.UNSIGNED_BYTE);
      const instances = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, i * 16); gl.vertexAttribDivisor(3 + i, 1); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bytes(m.index).buffer), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      meshes.push({ place, shade, vao, instances, count: m.faces * 3, points: m.points, low: m.low, high: m.high, steps: m.steps });
    }
    addHand(HAND);

    /** draws hands: 20 numbers each, laid out as in the vertex shader. `size` 0 is the light mesh, 1 the fine one */
    function hands(size, data, count, first) {
      if (!count) return;
      const m = meshes[size] || meshes[0], { p, at } = first ? handDepth : hand;
      gl.useProgram(p); gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.instances); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 20), gl.DYNAMIC_DRAW);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, m.place); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, m.shade);
      gl.uniform1i(at.uPlace, 1); gl.uniform1i(at.uShade, 2); gl.uniform3fv(at.uLow, m.low); gl.uniform3fv(at.uHigh, m.high);
      gl.uniform1i(at.uPoints, m.points); gl.uniform1i(at.uSteps, m.steps);
      common(at);
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0, count);
    }
    // ---------------------------------------------------------------- arms
    const arm = program(ARM_VERTEX, ENGRAVE + HAND_FRAGMENT), armDepth = program(ARM_VERTEX, 'void main() {}');
    const tube = (() => {
      const long = 90, round = 30, at = [], index = [];
      for (let i = 0; i <= long; i++) for (let j = 0; j <= round; j++) at.push(i / long, j / round);
      for (let i = 0; i < long; i++) for (let j = 0; j < round; j++) { const a = i * (round + 1) + j, b = a + round + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(at), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const instances = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, i * 16); gl.vertexAttribDivisor(3 + i, 1); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, instances, count: index.length };
    })();
    function arms(data, count, first) {
      if (!count) return;
      const { p, at } = first ? armDepth : arm;
      gl.useProgram(p); gl.bindVertexArray(tube.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tube.instances); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 20), gl.DYNAMIC_DRAW);
      common(at); gl.drawElementsInstanced(gl.TRIANGLES, tube.count, gl.UNSIGNED_SHORT, 0, count);
    }

    // ---------------------------------------------------------------- relics
    const relic = program(RELIC_VERTEX, ENGRAVE + RELIC_FRAGMENT), relicDepth = program(RELIC_VERTEX, RELIC_DEPTH), halo = program(RELIC_VERTEX, ENGRAVE + HALO_FRAGMENT);
    const LAYER = 192, shelf = { vao: gl.createVertexArray(), instances: gl.createBuffer() };
    gl.bindVertexArray(shelf.vao); gl.bindBuffer(gl.ARRAY_BUFFER, shelf.instances);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(3 + i, 1); }
    gl.bindVertexArray(null);
    /** makes room for this many reliefs; `cast` then fills one: both are 192 x 192 RGBA */
    function room(layers) {
      for (const k of ['relief', 'paint']) {
        if (shelf[k]) gl.deleteTexture(shelf[k]);
        shelf[k] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf[k]);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 4, gl.RGBA8, LAYER, LAYER, layers);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, w, gl.CLAMP_TO_EDGE);
      }
    }
    function cast(layer, relief, paint) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf.relief); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, LAYER, LAYER, 1, gl.RGBA, gl.UNSIGNED_BYTE, relief);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf.paint); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, LAYER, LAYER, 1, gl.RGBA, gl.UNSIGNED_BYTE, paint);
    }
    function settle() { for (const k of ['relief', 'paint']) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf[k]); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); } }
    function quads(p, data, count) {
      gl.bindVertexArray(shelf.vao); gl.bindBuffer(gl.ARRAY_BUFFER, shelf.instances); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 8), gl.DYNAMIC_DRAW);
      common(p.at); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    function relics(data, count, first) {
      if (!count || !shelf.relief) return;
      const p = first ? relicDepth : relic; gl.useProgram(p.p);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf.relief); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, shelf.paint);
      gl.uniform1i(p.at.uRelief, 3); gl.uniform1i(p.at.uPaint, 4); quads(p, data, count);
    }
    function clock(at, ring, time, first) {
      if (first) return;
      gl.useProgram(halo.p); gl.uniform4fv(halo.at.uClock, time); gl.uniform4fv(halo.at.uRing, ring); quads(halo, new Float32Array([...at, 0, 0, 0, 0]), 1);
    }

    // ---------------------------------------------------------------- the head
    const skull = program(HEAD_VERTEX, ENGRAVE + HEAD_FRAGMENT), skullDepth = program(HEAD_VERTEX, 'in vec3 vRest; uniform vec4 uLook; void main() { if (vRest.y < uLook.w) discard; }');
    const bust = (() => {
      const m = SCULPTURE.head, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const put = (at, data, size, type, stride) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, type, type !== gl.FLOAT, stride, 0);
      };
      put(0, bytes(m.position), 3, gl.UNSIGNED_SHORT, 8); put(1, bytes(m.shade), 4, gl.UNSIGNED_BYTE, 0); put(2, bytes(m.stripe), 1, gl.FLOAT, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, bytes(m.index), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: m.faces * 3, type: m.points < 65536 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, low: m.low, high: m.high };
    })();
    function head(at, turned, look, first) {
      const p = first ? skullDepth : skull; gl.useProgram(p.p); gl.bindVertexArray(bust.vao);
      gl.uniform3fv(p.at.uLow, bust.low); gl.uniform3fv(p.at.uHigh, bust.high); gl.uniform4fv(p.at.uAt, at); gl.uniform4fv(p.at.uTurn, turned);
      if (p.at.uLook) gl.uniform4fv(p.at.uLook, look);
      common(p.at); gl.drawElements(gl.TRIANGLES, bust.count, bust.type, 0);
    }

    // ---------------------------------------------------------------- paper
    const paper = program(PAPER_VERTEX, ENGRAVE + PAPER_FRAGMENT), paperDepth = program(PAPER_VERTEX, 'void main() {}');
    const roll = { vao: gl.createVertexArray(), points: gl.createBuffer() };
    gl.bindVertexArray(roll.vao); gl.bindBuffer(gl.ARRAY_BUFFER, roll.points);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
    gl.bindVertexArray(null);
    function sheet(picture, old) {
      const t = old || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
      return t;
    }
    /** a strip: pairs of points of six numbers (x, y, z, u, v, light) */
    function strip(points, count, print, rolled, first) {
      const p = first ? paperDepth : paper; gl.useProgram(p.p); gl.bindVertexArray(roll.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, roll.points); gl.bufferData(gl.ARRAY_BUFFER, points.subarray(0, count * 6), gl.DYNAMIC_DRAW);
      if (!first) { gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, print); gl.uniform1i(p.at.uPrint, 5); gl.uniform4fv(p.at.uRoll, rolled); }
      common(p.at); gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
    }

    let hollow = [0, 0, 0, 0], dense = 1, key = [-.458, .598, .657];
    function common(at) {
      gl.uniform2f(at.uView, plate.w, plate.h);
      if (at.uDepth) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, plate.depth); gl.uniform1i(at.uDepth, 0); }
      if (at.uSize) gl.uniform2f(at.uSize, plate.w, plate.h);
      if (at.uVoid) gl.uniform4fv(at.uVoid, hollow);
      if (at.uKey) gl.uniform3fv(at.uKey, key);
      if (at.uDense) gl.uniform1f(at.uDense, dense);
    }

    /** Draws everything twice through `scene(first)`: once for what is in front of what, once in lines. With `clip`
        ([x, y, width, height]) only that part is drawn again. */
    function print(scene, { clip, scale = 1, light } = {}) {
      dense = scale; if (light) key = light;
      prepare();
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.viewport(0, 0, plate.w, plate.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
      const part = (grow) => { if (clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(clip[0] - grow, clip[1] - grow, clip[2] + grow * 2, clip[3] + grow * 2); } else gl.disable(gl.SCISSOR_TEST); };
      part(0); gl.bindFramebuffer(gl.FRAMEBUFFER, plate.first); gl.clear(gl.DEPTH_BUFFER_BIT); scene(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, plate.second); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); scene(false);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, plate.second); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, plate.w, plate.h, 0, 0, plate.w, plate.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.SCISSOR_TEST);
    }

    return { gl, plate, resize, rest, addHand, hands, arms, room, cast, settle, relics, clock, head, sheet, strip, print, dark: (ellipse) => { hollow = ellipse; } };
  }

  // ---------------------------------------------------------------- small mathematics
  const turn = {
    about: (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; },
    then: (b, a) => [ // a first, then b
      b[3] * a[0] + b[0] * a[3] + b[1] * a[2] - b[2] * a[1], b[3] * a[1] - b[0] * a[2] + b[1] * a[3] + b[2] * a[0],
      b[3] * a[2] + b[0] * a[1] - b[1] * a[0] + b[2] * a[3], b[3] * a[3] - b[0] * a[0] - b[1] * a[1] - b[2] * a[2]],
    apply: (q, v) => {
      const [x, y, z, w] = q, cx = y * v[2] - z * v[1] + w * v[0], cy = z * v[0] - x * v[2] + w * v[1], cz = x * v[1] - y * v[0] + w * v[2];
      return [v[0] + 2 * (y * cz - z * cy), v[1] + 2 * (z * cx - x * cz), v[2] + 2 * (x * cy - y * cx)];
    },
  };

  window.Press = { start, turn };
})();
