import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function blendPixel(buf, idx, r, g, b, alpha = 1) {
  if (alpha <= 0) return;
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + r * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  buf[idx + 3] = Math.min(255, Math.round(buf[idx + 3] * inv + 255 * alpha));
}

function renderIconRgba(size, options = {}) {
  const { maskable = false, roundClip = false, transparentBg = false } = options;
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const emblemScale = maskable ? 0.72 : 0.88;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x - cx) / (size / 2);
      const ny = (y - cy) / (size / 2);
      const dist = Math.hypot(nx, ny);

      if (roundClip && dist > 0.96) {
        continue;
      }

      if (!transparentBg) {
        const t = Math.min(1, Math.max(0, (x + y) / (2 * size)));
        buf[idx] = lerp(0, 15, t);
        buf[idx + 1] = lerp(13, 35, t);
        buf[idx + 2] = lerp(37, 66, t);
        buf[idx + 3] = 255;
      }

      const sx = nx / emblemScale;
      const sy = ny / emblemScale;
      const sDist = Math.hypot(sx, sy);

      // Emerald inner circle badge
      if (sDist <= 0.62) {
        const edge = Math.min(1, (0.62 - sDist) * (size * 0.35));
        const gT = Math.min(1, Math.max(0, (sx + sy + 1.2) / 2.4));
        blendPixel(buf, idx, 0, lerp(109, 137, gT), lerp(48, 62, gT), edge);
      } else if (sDist <= 0.67 && !transparentBg) {
        const ringAlpha = Math.max(0, 1 - Math.abs(sDist - 0.645) / 0.025) * 0.45;
        blendPixel(buf, idx, 197, 255, 202, ringAlpha);
      }

      // Stylized white fork (left) and knife (right)
      const inForkProng1 = sx >= -0.31 && sx <= -0.25 && sy >= -0.34 && sy <= -0.08;
      const inForkProng2 = sx >= -0.21 && sx <= -0.15 && sy >= -0.34 && sy <= -0.08;
      const inForkProng3 = sx >= -0.11 && sx <= -0.05 && sy >= -0.34 && sy <= -0.08;
      const inForkBridge = sx >= -0.31 && sx <= -0.05 && sy >= -0.11 && sy <= -0.03;
      const inForkStem = sx >= -0.22 && sx <= -0.14 && sy >= -0.05 && sy <= 0.36;

      const inKnifeBlade = sx >= 0.09 && sx <= 0.28 && sy >= -0.34 && sy <= 0.05 && !(sx > 0.21 && sy < -0.24);
      const inKnifeHandle = sx >= 0.09 && sx <= 0.19 && sy >= 0.04 && sy <= 0.36;

      if (
        inForkProng1 ||
        inForkProng2 ||
        inForkProng3 ||
        inForkBridge ||
        inForkStem ||
        inKnifeBlade ||
        inKnifeHandle
      ) {
        blendPixel(buf, idx, 255, 255, 255, 1);
      }
    }
  }
  return buf;
}

function writePng(relPath, size, options) {
  const full = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const rgba = renderIconRgba(size, options);
  fs.writeFileSync(full, encodePng(size, size, rgba));
}

// PWA & iOS Web icons
writePng('public/pwa-192x192.png', 192, { maskable: false });
writePng('public/pwa-512x512.png', 512, { maskable: false });
writePng('public/pwa-maskable-512x512.png', 512, { maskable: true });
writePng('public/apple-touch-icon.png', 180, { maskable: false });

// Android mipmap launcher icons (generated if android/ exists)
const androidResDir = path.join(ROOT, 'android/app/src/main/res');
if (fs.existsSync(androidResDir)) {
  const densities = [
    ['mipmap-mdpi', 48, 108],
    ['mipmap-hdpi', 72, 162],
    ['mipmap-xhdpi', 96, 216],
    ['mipmap-xxhdpi', 144, 324],
    ['mipmap-xxxhdpi', 192, 432],
  ];
  for (const [folder, legacySize, fgSize] of densities) {
    writePng(`android/app/src/main/res/${folder}/ic_launcher.png`, legacySize, { maskable: false });
    writePng(`android/app/src/main/res/${folder}/ic_launcher_round.png`, legacySize, {
      maskable: false,
      roundClip: true,
    });
    writePng(`android/app/src/main/res/${folder}/ic_launcher_foreground.png`, fgSize, {
      maskable: true,
      transparentBg: true,
    });
  }

  // Branded #000D25 navy splash screens so launch does not display generic Capacitor logo
  const splashTargets = [
    ['drawable', 480, 320],
    ['drawable-port-mdpi', 320, 480],
    ['drawable-port-hdpi', 480, 800],
    ['drawable-port-xhdpi', 720, 1280],
    ['drawable-land-mdpi', 480, 320],
    ['drawable-land-hdpi', 800, 480],
    ['drawable-land-xhdpi', 1280, 720],
  ];
  for (const [folder, w, h] of splashTargets) {
    const outPath = path.join(androidResDir, folder, 'splash.png');
    if (fs.existsSync(path.dirname(outPath))) {
      const buf = Buffer.alloc(w * h * 4);
      const emblemSize = Math.round(Math.min(w, h) * 0.34);
      const emblemRgba = renderIconRgba(emblemSize, { maskable: false });
      const offX = Math.floor((w - emblemSize) / 2);
      const offY = Math.floor((h - emblemSize) / 2);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const t = Math.min(1, Math.max(0, (x + y) / (w + h)));
          buf[idx] = lerp(0, 15, t);
          buf[idx + 1] = lerp(13, 35, t);
          buf[idx + 2] = lerp(37, 66, t);
          buf[idx + 3] = 255;
        }
      }
      for (let sy = 0; sy < emblemSize; sy++) {
        for (let sx = 0; sx < emblemSize; sx++) {
          const srcIdx = (sy * emblemSize + sx) * 4;
          const dstIdx = ((offY + sy) * w + (offX + sx)) * 4;
          const alpha = emblemRgba[srcIdx + 3] / 255;
          if (alpha > 0) {
            blendPixel(buf, dstIdx, emblemRgba[srcIdx], emblemRgba[srcIdx + 1], emblemRgba[srcIdx + 2], alpha);
          }
        }
      }
      fs.writeFileSync(outPath, encodePng(w, h, buf));
    }
  }
}

console.log('Generated Smart Mess icons successfully.');
