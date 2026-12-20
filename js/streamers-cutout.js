// VibesByVince — Streamers Toolbox: cut a person out of a photo
//
// Uses Google's MediaPipe Selfie Segmenter (Apache 2.0), stored on this
// site in /assets/vendor/mediapipe. It runs on the visitor's device: the
// photo is never uploaded. The engine (about 14 MB) loads only the first
// time someone asks for a cut-out.
//
// MediaPipe's code also tries to send usage statistics (timings, no
// pictures) to Google. streamers.html blocks that with a
// Content-Security-Policy that only allows connections to this site.
//
//   Cutout.cut(canvas)        -> canvas with a see-through background,
//                                trimmed to the person
//   Cutout.fromAlpha(canvas)  -> the same for a picture that already has a
//                                see-through background, or null if it hasn't
//   Cutout.outline(canvas, color, px) -> canvas with an outline around it
//   Cutout.ready()            -> true once the engine has loaded

const Cutout = (() => {
  const BASE = '/assets/vendor/mediapipe';
  const WORK_PX = 1024; // the model looks at 256 px; this is plenty and quick

  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  let segmenter = null;
  let loaded = false;
  function load() {
    if (!segmenter) {
      segmenter = (async () => {
        const { FilesetResolver, ImageSegmenter } = await import(`${BASE}/vision_bundle.mjs`);
        const files = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
        const seg = await ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: `${BASE}/selfie_segmenter.tflite`, delegate: 'CPU' },
          runningMode: 'IMAGE',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
        loaded = true;
        return seg;
      })();
      segmenter.catch(() => { segmenter = null; }); // let a later try start over
    }
    return segmenter;
  }

  // Cuts the picture to the alpha canvas, then trims the empty edges.
  // Returns null if hardly anything is left.
  function apply(pic, alpha) {
    const out = makeCanvas(pic.width, pic.height);
    const ctx = out.getContext('2d');
    ctx.drawImage(pic, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(alpha, 0, 0, out.width, out.height);
    return trim(out);
  }

  function trim(c) {
    const { width: w, height: h } = c;
    const data = c.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 24) {
          kept++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (kept < w * h * 0.01) return null;
    const out = makeCanvas(x1 - x0 + 1, y1 - y0 + 1);
    out.getContext('2d').drawImage(c, -x0, -y0);
    return out;
  }

  async function cut(pic) {
    const seg = await load();
    const scale = Math.min(1, WORK_PX / Math.max(pic.width, pic.height));
    const small = makeCanvas(pic.width * scale, pic.height * scale);
    small.getContext('2d').drawImage(pic, 0, 0, small.width, small.height);

    const result = seg.segment(small);
    let conf;
    let mw;
    let mh;
    try {
      const masks = result.confidenceMasks || [];
      const mask = masks[masks.length - 1]; // the person, if there are two
      conf = mask.getAsFloat32Array().slice();
      mw = mask.width;
      mh = mask.height;
    } finally {
      result.close();
    }

    // The edges of a photo are mostly background. If the mask says the
    // edges are the person, it's the other way round: flip it.
    let edge = 0;
    let edgeN = 0;
    let middle = 0;
    let middleN = 0;
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const v = conf[y * mw + x];
        if (x < mw * 0.06 || x > mw * 0.94 || y < mh * 0.06) { edge += v; edgeN++; }
        else if (x > mw * 0.3 && x < mw * 0.7 && y > mh * 0.3) { middle += v; middleN++; }
      }
    }
    const flip = edge / edgeN > middle / middleN;

    // soft but firm edge: anything under 30% goes, over 70% stays
    const alpha = makeCanvas(mw, mh);
    const actx = alpha.getContext('2d');
    const img = actx.createImageData(mw, mh);
    for (let i = 0; i < conf.length; i++) {
      const v = flip ? 1 - conf[i] : conf[i];
      const t = Math.min(1, Math.max(0, (v - 0.3) / 0.4));
      img.data[i * 4] = 255;
      img.data[i * 4 + 1] = 255;
      img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = Math.round(t * t * (3 - 2 * t) * 255);
    }
    actx.putImageData(img, 0, 0);
    return apply(pic, alpha);
  }

  // A PNG that is already cut out: at least 5% see-through, edges included
  function fromAlpha(pic) {
    const s = makeCanvas(Math.min(128, pic.width), Math.min(128, pic.height));
    const ctx = s.getContext('2d');
    ctx.drawImage(pic, 0, 0, s.width, s.height);
    const data = ctx.getImageData(0, 0, s.width, s.height).data;
    let clear = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 200) clear++;
    if (clear < (data.length / 4) * 0.05) return null;
    return trim(pic);
  }

  // Outline px wide in color, by stamping a solid copy all the way round
  function outline(pic, color, px) {
    const r = Math.max(1, Math.round(px));
    const shape = makeCanvas(pic.width, pic.height);
    const s = shape.getContext('2d');
    s.drawImage(pic, 0, 0);
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = color;
    s.fillRect(0, 0, shape.width, shape.height);

    const out = makeCanvas(pic.width + r * 2, pic.height + r * 2);
    const o = out.getContext('2d');
    const steps = Math.min(48, Math.max(16, Math.round(r * 1.5)));
    for (let ring = r; ring > 0; ring -= Math.max(2, r / 3)) {
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        o.drawImage(shape, r + Math.cos(a) * ring, r + Math.sin(a) * ring);
      }
    }
    o.drawImage(pic, r, r);
    return out;
  }

  return { cut, fromAlpha, outline, load, ready: () => loaded };
})();
