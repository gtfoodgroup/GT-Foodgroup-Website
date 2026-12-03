const sharp = require("sharp");
const fs = require("fs");

(async () => {
  const srcPath = "public/images/gt/_box-original-medmeal.jpg";
  const { data, info } = await sharp(srcPath)
    .raw()
    .ensureAlpha()
    .toBuffer({ resolveWithObject: true });
  const W = info.width;

  // Cover MedMeal DIRECT + yellow circle + vertical rule completely
  const left = 538;
  const top = 435;
  const width = 280;
  const height = 168;

  function meanColor(l, t, ww, hh) {
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let y = t; y < t + hh; y++) {
      for (let x = l; x < l + ww; x++) {
        const i = (y * W + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n++;
      }
    }
    return [r / n, g / n, b / n];
  }

  // Sample kraft immediately outside the cover (avoid GT ink on the left)
  const cTL = meanColor(500, top - 6, 24, 16);
  const cTR = meanColor(left + width + 4, top - 6, 16, 16);
  const cBL = meanColor(500, top + height - 10, 24, 16);
  const cBR = meanColor(left + width + 4, top + height - 10, 16, 16);

  function hash(x, y, seed) {
    let n = (x * 374761393) ^ (y * 668265263) ^ (seed * 1274126177);
    n = (n ^ (n >>> 13)) * 1274126177;
    return (n >>> 0) / 4294967295;
  }

  function valueNoise(x, y, scale, seed) {
    const xs = x / scale;
    const ys = y / scale;
    const x0 = Math.floor(xs);
    const y0 = Math.floor(ys);
    const fx = xs - x0;
    const fy = ys - y0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0, seed);
    const b = hash(x0 + 1, y0, seed);
    const c = hash(x0, y0 + 1, seed);
    const d = hash(x0 + 1, y0 + 1, seed);
    return (
      a * (1 - ux) * (1 - uy) +
      b * ux * (1 - uy) +
      c * (1 - ux) * uy +
      d * ux * uy
    );
  }

  const patch = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const vv = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / Math.max(1, width - 1);
      const topC = [
        cTL[0] * (1 - u) + cTR[0] * u,
        cTL[1] * (1 - u) + cTR[1] * u,
        cTL[2] * (1 - u) + cTR[2] * u,
      ];
      const botC = [
        cBL[0] * (1 - u) + cBR[0] * u,
        cBL[1] * (1 - u) + cBR[1] * u,
        cBL[2] * (1 - u) + cBR[2] * u,
      ];
      const n =
        (valueNoise(x, y, 10, 1) - 0.5) * 11 +
        (valueNoise(x, y, 4, 2) - 0.5) * 8 +
        (valueNoise(x * 1.7, y * 0.7, 3, 3) - 0.5) * 6 +
        (hash(x, y, 4) - 0.5) * 8 +
        (hash(x + 7, y * 3, 8) - 0.5) * 4;

      const r = topC[0] * (1 - vv) + botC[0] * vv + n;
      const g = topC[1] * (1 - vv) + botC[1] * vv + n * 0.92;
      const b = topC[2] * (1 - vv) + botC[2] * vv + n * 0.78;
      const i = (y * width + x) * 4;
      patch[i] = Math.max(0, Math.min(255, Math.round(r)));
      patch[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      patch[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      patch[i + 3] = 255;
    }
  }

  const kraftPng = await sharp(patch, {
    raw: { width, height, channels: 4 },
  })
    .sharpen({ sigma: 0.65, m1: 1.0, m2: 0.5 })
    .png()
    .toBuffer();

  const labelW = 236;
  const labelH = 102;
  const labelLeft = left + Math.round((width - labelW) / 2);
  const labelTop = top + 30;

  const svg = Buffer.from(`<svg width="${labelW * 2}" height="${labelH * 2}" xmlns="http://www.w3.org/2000/svg">
    <rect x="3" y="3" width="${labelW * 2 - 6}" height="${labelH * 2 - 6}" fill="none" stroke="#163554" stroke-width="5"/>
    <text x="50%" y="42%" text-anchor="middle" dominant-baseline="middle" fill="#163554" font-family="Georgia, 'Times New Roman', serif" font-size="40" font-weight="700">Your Business</text>
    <text x="50%" y="68%" text-anchor="middle" dominant-baseline="middle" fill="#163554" font-family="Georgia, 'Times New Roman', serif" font-size="40" font-weight="700">Name Here</text>
  </svg>`);

  const labelPng = await sharp(svg)
    .resize(labelW, labelH, { kernel: "lanczos3" })
    .png()
    .toBuffer();

  const out = await sharp(srcPath)
    .composite([
      { input: kraftPng, left, top },
      { input: labelPng, left: labelLeft, top: labelTop },
    ])
    .jpeg({ quality: 93, mozjpeg: true })
    .toBuffer();

  fs.writeFileSync("public/images/gt/programs-produce-box.jpg", out);

  await sharp(out)
    .extract({ left: 500, top: 420, width: 340, height: 200 })
    .png()
    .toFile("public/images/gt/_blur-check.png");

  // Sharpness compare
  const chk = await sharp(out).raw().ensureAlpha().toBuffer({
    resolveWithObject: true,
  });
  function lap(l, t, ww, hh) {
    let sum = 0,
      n = 0;
    const d = chk.data;
    const w = chk.info.width;
    for (let y = t + 1; y < t + hh - 1; y++) {
      for (let x = l + 1; x < l + ww - 1; x++) {
        const i = (y * w + x) * 4;
        const c = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
        const up =
          d[((y - 1) * w + x) * 4] * 0.3 +
          d[((y - 1) * w + x) * 4 + 1] * 0.59 +
          d[((y - 1) * w + x) * 4 + 2] * 0.11;
        const dn =
          d[((y + 1) * w + x) * 4] * 0.3 +
          d[((y + 1) * w + x) * 4 + 1] * 0.59 +
          d[((y + 1) * w + x) * 4 + 2] * 0.11;
        const lf =
          d[(y * w + x - 1) * 4] * 0.3 +
          d[(y * w + x - 1) * 4 + 1] * 0.59 +
          d[(y * w + x - 1) * 4 + 2] * 0.11;
        const rt =
          d[(y * w + x + 1) * 4] * 0.3 +
          d[(y * w + x + 1) * 4 + 1] * 0.59 +
          d[(y * w + x + 1) * 4 + 2] * 0.11;
        sum += Math.abs(4 * c - up - dn - lf - rt);
        n++;
      }
    }
    return sum / n;
  }
  console.log("patch", lap(560, 450, 40, 20).toFixed(2));
  console.log("right", lap(820, 500, 30, 50).toFixed(2));
  console.log("done");
})();
