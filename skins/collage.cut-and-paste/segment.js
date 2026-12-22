// The AI cut-out: BiRefNet lite (Zheng et al. 2024, MIT licence) on WebGPU. In independent October 2026 browser
// benchmarks it has about a third less edge error than IS-Net, so hair, fur and thin bits come out right.
//
// Nothing is kept around: the model file (123 MB) is downloaded once and cached on disk, the GPU session is made
// when you cut and released again a minute after your last cut (or when the editor closes). It needs WebGPU.
(function () {
  'use strict';
  // pinned to a commit, so the file can't change under us (a WebGPU-ready export of the unchanged weights)
  const MODEL = 'https://huggingface.co/wonfy/BiRefNet_lite-ONNX-webgpu/resolve/c40eaa22fb1af9edcf75c7b79d25ed8a8e901140/onnx/model_fp16.onnx';
  const ORT_DIST = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/'; // must match the bundled ort
  const SIZE = 1024, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225], IDLE = 60e3;
  let session = null, loading = null, idleTimer = null;

  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });

  /** the model file: from the disk cache if we have it, else downloaded (reporting progress) and cached */
  async function modelBytes(progress) {
    let cache = null;
    try {
      cache = await caches.open('cut-and-paste-models');
      const hit = await cache.match(MODEL);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    } catch { cache = null; }
    const res = await fetch(MODEL);
    if (!res.ok) throw new Error(`model download failed (${res.status})`);
    const total = +res.headers.get('content-length') || 123210389, reader = res.body.getReader(), chunks = [];
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      progress?.('fetch:birefnet', got, total);
    }
    const blob = new Blob(chunks);
    try { await cache?.put(MODEL, new Response(blob)); } catch {}
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function getSession(progress) {
    clearTimeout(idleTimer);
    if (session) return session;
    loading ??= (async () => {
      const ort = window.CollageCutter.ort;
      ort.env.wasm.wasmPaths = ORT_DIST;
      ort.env.wasm.numThreads = 1; // threads need cross-origin isolation, which a desktop skin doesn't have
      const bytes = await modelBytes(progress);
      progress?.('compute:start', 0, 1);
      session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
      return session;
    })().finally(() => { loading = null; });
    return loading;
  }

  /** let the GPU memory go; the next cut makes a new session from the cached file */
  async function release() {
    clearTimeout(idleTimer);
    const s = session;
    session = null;
    try { await s?.release(); } catch {}
  }

  /** a mask canvas the size of `src`: white, its alpha the subject */
  async function birefnet(src, progress) {
    const s = await getSession(progress);
    progress?.('compute:run', 0, 1);
    const ort = window.CollageCutter.ort, n = SIZE * SIZE;
    const c = canvas(SIZE, SIZE), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, SIZE, SIZE);
    const d = ctx.getImageData(0, 0, SIZE, SIZE).data, input = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) input[k * n + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
    const logits = out[s.outputNames[0]].data, m = ctx.createImageData(SIZE, SIZE), md = m.data;
    for (let i = 0; i < n; i++) { md[i * 4] = md[i * 4 + 1] = md[i * 4 + 2] = 255; md[i * 4 + 3] = 255 / (1 + Math.exp(-logits[i])); }
    ctx.putImageData(m, 0, 0);
    const mask = canvas(src.width, src.height), mctx = mask.getContext('2d');
    mctx.imageSmoothingQuality = 'high';
    mctx.drawImage(c, 0, 0, mask.width, mask.height);
    clearTimeout(idleTimer); idleTimer = setTimeout(release, IDLE);
    return mask;
  }

  /** cut(canvas, progress(key, cur, total)) -> mask canvas; progress keys start with 'fetch:' while downloading */
  async function cut(src, progress) {
    if (!navigator.gpu || !window.CollageCutter?.ort) throw new Error('this needs a graphics card with WebGPU; the scissors work without');
    try { return await birefnet(src, progress); } catch (err) { await release(); throw err; }
  }

  /** what Collage Studio's scissors ask for: a picture blob in, a PNG whose
   *  alpha is the cut out */
  async function removeBackground(blob, cfg = {}) {
    const bmp = await createImageBitmap(blob), c = canvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    const mask = await cut(c, cfg.progress);
    return new Promise((r) => mask.toBlob(r, 'image/png'));
  }

  window.Segmenter = { cut, removeBackground, release };
})();
