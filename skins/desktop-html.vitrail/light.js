// Light through the window. A first pass lights the glass from behind, a second blurs it, and a third puts the
// two together: real leaded glass bleeds a little over the came. Nothing is drawn unless something has changed.
(function () {
  'use strict';
  const VERTEX = `#version 300 es
  in vec2 p; out vec2 uv; void main() { uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

  const COMMON = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }`;

  const GLASS = COMMON + `
  uniform sampler2D glass, lead, grain; uniform vec2 size; uniform float px, day, open;
  uniform vec3 sun; uniform vec3 lamp; uniform vec4 lit; uniform vec3 flash;
  float height(vec2 q) { return texture(lead, q).r; }
  void main() {
    vec2 at = vec2(uv.x, 1. - uv.y), q = at * size;              // CSS pixels from the top left
    float h = height(at), id = texture(grain, at).r;
    // hand-made glass: streaks drawn out in one direction, ripples, and seeds of trapped air
    float a = id * 6.283; mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a)); vec2 s = turn * q + id * 900.;
    float streak = fbm(s * vec2(.006, .034)), ripple = fbm(s * vec2(.035, .05));
    vec2 bend = vec2(ripple - fbm(s * vec2(.035, .05) + vec2(.35, 0)), ripple - fbm(s * vec2(.035, .05) + vec2(0, .35)));
    vec2 cell = floor(q / 13.), inside = fract(q / 13.) - .5; float seed = hash(cell + id * 7.);
    float bubble = seed > .93 ? smoothstep(.16, .05, length((inside - vec2(hash(cell + 3.) - .5, hash(cell + 9.) - .5) * .5) * vec2(1., .55 + seed * .4))) : 0.;
    vec3 c = pow(texture(glass, at + bend * 2.4 / size).rgb, vec3(2.2));
    float depth = .72 + streak * .75 + (ripple - .5) * .42;       // thick glass is darker and more saturated
    c = pow(max(c, .0008), vec3(depth));

    // what is behind it: open sky, brightest round the sun, and a lamp carried to where the pointer is
    vec2 r = q + bend * 190.; float ds = distance(r, sun.xy), dl = distance(r, lamp.xy);
    float back = .52 + .2 * fbm(r * .0032) + .78 * exp(-pow(ds / (sun.z * 3.1), 1.35)) + lamp.z * .62 * exp(-pow(dl / 250., 2.));
    float dr = distance(q, lit.xy); // what is pointed at: its own light, a halo round it, and the rest a little quieter
    back *= 1. - .3 * lit.w * smoothstep(lit.z * .95, lit.z * 2.6, dr);
    back += lit.w * (.34 * smoothstep(lit.z * 1.06, lit.z * .3, dr) + 1.05 * smoothstep(lit.z * .8, lit.z * .9, dr) * exp(-pow(max(0., dr - lit.z) / 34., 2.)));
    vec2 v = q - sun.xy; float ray = abs(atan(v.x * sin(flash.x) - v.y * cos(flash.x), v.x * cos(flash.x) + v.y * sin(flash.x)));
    back += flash.z * 1.5 * exp(-pow(ray * length(v) / 58., 2.)) * exp(-pow((length(v) - flash.y) / 170., 2.));
    back *= day * smoothstep(0., .34, open * 1.34 - ds / length(size) * 1.02);
    vec3 col = c * back * 1.52 + bubble * c * back * .55;

    // the came: rounded lead, dull, catching what little light there is in the room
    vec2 e = vec2(1.2 * px, 0.) / size; vec2 n = vec2(height(at + e.xy) - height(at - e.xy), height(at + e.yx) - height(at - e.yx));
    float shade = dot(n, normalize(vec2(-.55, -.83))), cover = smoothstep(.12, .5, h);
    float shine = pow(max(0., .5 - shade * .95), 3.) * .07 + smoothstep(.75, 1., h) * .012;
    float near = lamp.z * exp(-pow(distance(q, lamp.xy) / 210., 2.));
    vec3 metal = vec3(.016, .017, .021) * (.7 + .6 * noise(q * .8)) + vec3(.8, .87, 1.) * shine * (.4 + open * .6) + vec3(1., .82, .5) * max(0., -shade) * near * .12;
    float contact = 1. - .5 * smoothstep(0., .25, height(at + e.xy * 2.5) + height(at - e.xy * 2.5) + height(at + e.yx * 2.5) + height(at - e.yx * 2.5)) * (1. - cover);
    o = vec4(mix(col * contact, metal, cover), cover);
  }`;

  const BLUR = COMMON + `
  uniform sampler2D from; uniform vec2 step; uniform float glassOnly;
  void main() { vec3 s = vec3(0.); float t = 0.;
    for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 26.); vec4 c = texture(from, uv + step * float(i)); s += c.rgb * k; t += k; }
    o = vec4(s / t, 0.); }`;

  const JOIN = COMMON + `
  uniform sampler2D sharp, soft, wide; uniform vec2 size;
  void main() {
    vec4 s = texture(sharp, uv); vec3 near = texture(soft, uv).rgb, all = texture(wide, uv).rgb;
    vec3 c = s.rgb * 1.08 + near * mix(.03, .02, s.a) + all * .012;
    c = 1. - exp(-c * 1.5); c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, 1.08); c = max(c * 1.02 - .006, 0.); c = pow(c, vec3(1. / 2.2));
    vec2 e = uv - .5; c *= 1. - dot(e, e) * .34;
    o = vec4(c + (hash(uv * size) - .5) / 200., 1.);
  }`;

  window.Light = function (canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const programs = {}, textures = {}, targets = {}; let size = [1, 1], dpr = 1;

    function program(name, source) {
      const p = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]]) {
        const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      programs[name] = { p, at: new Proxy({}, { get: (m, k) => (k in m ? m[k] : (m[k] = gl.getUniformLocation(p, k))) }) };
    }
    function setup() {
      program('glass', GLASS); program('blur', BLUR); program('join', JOIN);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.getExtension('EXT_color_buffer_float');
      for (const k in textures) delete textures[k]; for (const k in targets) delete targets[k];
    }
    const wrap = () => { for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
    function upload(name, source) {
      if (textures[name]) gl.deleteTexture(textures[name]);
      gl.bindTexture(gl.TEXTURE_2D, textures[name] = gl.createTexture()); wrap();
      const [inner, format] = name === 'glass' ? [gl.RGBA8, gl.RGBA] : [gl.R8, gl.RED];
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, format, gl.UNSIGNED_BYTE, source);
    }
    function target(name, w, h) {
      if (targets[name]) { gl.deleteTexture(targets[name].t); gl.deleteFramebuffer(targets[name].f); }
      const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); wrap();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      targets[name] = { t, f, w, h };
    }
    function pass(name, to, inputs, set) {
      const { p, at } = programs[name]; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null);
      gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
      Object.entries(inputs).forEach(([k, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at[k], i); });
      set(at); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    setup();

    return {
      size(w, h, d) {
        size = [w, h]; dpr = d; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
        target('sharp', canvas.width, canvas.height);
        for (const [n, k] of [['a', 4], ['soft', 4], ['b', 16], ['wide', 16]]) target(n, Math.ceil(canvas.width / k), Math.ceil(canvas.height / k));
      },
      upload,
      restored(callback) { canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => { setup(); callback(); }); },
      draw(s) {
        const T = targets;
        pass('glass', T.sharp, { glass: textures.glass, lead: textures.lead, grain: textures.grain }, (at) => {
          gl.uniform2f(at.size, ...size); gl.uniform1f(at.px, 1 / Math.min(1, dpr)); gl.uniform1f(at.day, s.day); gl.uniform1f(at.open, s.open);
          gl.uniform3f(at.sun, ...s.sun); gl.uniform3f(at.lamp, ...s.lamp); gl.uniform4f(at.lit, ...s.lit); gl.uniform3f(at.flash, ...s.flash);
        });
        const blur = (from, to, x, y) => pass('blur', to, { from: from.t }, (at) => gl.uniform2f(at.step, x / to.w, y / to.h));
        blur(T.sharp, T.a, 1, 0); blur(T.a, T.soft, 0, 1); blur(T.soft, T.b, 1, 0); blur(T.b, T.wide, 0, 1);
        pass('join', null, { sharp: T.sharp.t, soft: T.soft.t, wide: T.wide.t }, (at) => gl.uniform2f(at.size, canvas.width, canvas.height));
      },
    };
  };
})();
