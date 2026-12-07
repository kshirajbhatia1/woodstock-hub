'use strict';

// Draws simple landscape illustrations (PNG) and one-page PDF reports for the
// sample content, so the demo has real files to show without using anyone's photos.
const zlib = require('zlib');

// --- PNG encoding -----------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (stride + 1);
    raw[row] = 1; // "Sub" filter: smaller files for smooth gradients
    for (let i = 0; i < stride; i += 1) {
      const cur = rgb[y * stride + i];
      const left = i >= 3 ? rgb[y * stride + i - 3] : 0;
      raw[row + 1 + i] = (cur - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Landscape drawing ------------------------------------------------------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function ridgeHeights(width, height, layer, rand) {
  const phases = layer.amps.map(() => rand() * Math.PI * 2);
  const out = new Float32Array(width);
  for (let x = 0; x < width; x += 1) {
    let y = layer.base * height;
    layer.amps.forEach(([a, f], i) => {
      const s = Math.sin((x / width) * f * Math.PI * 2 + phases[i]);
      y -= (layer.sharp ? a * (1 - Math.abs(s)) ** 1.7 : a * s) * height;
    });
    out[x] = y;
  }
  if (layer.trees) {
    // Deodar silhouettes: three stacked cones per tree.
    for (let t = 0; t < layer.trees; t += 1) {
      const tx = rand() * width;
      const th = (0.05 + rand() * 0.07) * height * (layer.treeScale || 1);
      const base = out[Math.min(width - 1, Math.max(0, Math.round(tx)))] + 3;
      for (let tier = 0; tier < 3; tier += 1) {
        const top = base - th + (th * tier) / 3.6;
        const w = th * 0.16 * (0.5 + tier * 0.33);
        for (let x = Math.floor(tx - w); x <= Math.ceil(tx + w); x += 1) {
          if (x < 0 || x >= width) continue;
          const y = top + (Math.abs(x - tx) / w) * th * 0.48;
          if (y < out[x]) out[x] = y;
        }
      }
    }
  }
  return out;
}

/**
 * Renders a layered mountain scene and returns PNG bytes.
 * scene = { sky: [top, bottom], sun: {x, y, r, color} | null, layers: [{ base, amps, color, sharp, haze, trees }] }
 */
function landscapePng(scene, { width = 1200, height = 750, seed = 1 } = {}) {
  const rand = rng(seed);
  const skyTop = hex(scene.sky[0]);
  const skyBottom = hex(scene.sky[1]);
  const layers = scene.layers.map((l) => ({
    ...l,
    rgb: hex(l.color),
    heights: ridgeHeights(width, height, l, rand),
  }));
  const sun = scene.sun ? { ...scene.sun, rgb: hex(scene.sun.color) } : null;
  const rgb = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    const sky = mix(skyTop, skyBottom, Math.min(1, y / (height * 0.75)));
    for (let x = 0; x < width; x += 1) {
      let c = sky;
      if (sun) {
        const d = Math.hypot(x - sun.x * width, y - sun.y * height) / (sun.r * width);
        if (d < 1) c = sun.rgb;
        else if (d < 3.2) c = mix(c, sun.rgb, ((3.2 - d) / 2.2) ** 2 * 0.45);
      }
      for (const l of layers) {
        const top = l.heights[x];
        if (y >= top) {
          const depth = Math.min(1, (y - top) / (height * 0.5));
          let lc = mix(l.rgb, [0, 0, 0], depth * 0.22);
          if (l.snow && y - top < height * l.snow) lc = mix(lc, [250, 252, 255], 0.85 * (1 - (y - top) / (height * l.snow)));
          c = mix(lc, sky, l.haze || 0);
        }
      }
      const i = (y * width + x) * 3;
      rgb[i] = c[0];
      rgb[i + 1] = c[1];
      rgb[i + 2] = c[2];
    }
  }
  return encodePng(width, height, rgb);
}

const SCENES = {
  morning: {
    sky: ['#5FA6D3', '#DCEEF7'],
    sun: { x: 0.78, y: 0.2, r: 0.035, color: '#F7E6A6' },
    layers: [
      { base: 0.5, amps: [[0.2, 2.4], [0.07, 7], [0.025, 17]], color: '#C9DCE8', sharp: true, snow: 0.06, haze: 0.15 },
      { base: 0.62, amps: [[0.04, 1.8], [0.02, 5]], color: '#8FB3A6', haze: 0.25 },
      { base: 0.72, amps: [[0.05, 1.5], [0.02, 4.5]], color: '#7C9A56' },
      { base: 0.84, amps: [[0.04, 2.2], [0.015, 6]], color: '#1F5A3A', trees: 40 },
      { base: 0.95, amps: [[0.03, 1.6], [0.01, 5]], color: '#0B3D24', trees: 26, treeScale: 1.6 },
    ],
  },
  monsoon: {
    sky: ['#94A9B4', '#E2E9EB'],
    sun: null,
    layers: [
      { base: 0.55, amps: [[0.08, 1.6], [0.03, 5]], color: '#9DB2AE', haze: 0.55 },
      { base: 0.66, amps: [[0.06, 2.1], [0.02, 6]], color: '#6F9472', haze: 0.4, trees: 30 },
      { base: 0.78, amps: [[0.05, 1.7], [0.02, 5.5]], color: '#3F7A4C', haze: 0.2, trees: 40 },
      { base: 0.92, amps: [[0.04, 2], [0.012, 7]], color: '#1F5A3A', trees: 30, treeScale: 1.7 },
    ],
  },
  golden: {
    sky: ['#E3A75A', '#F8E7BF'],
    sun: { x: 0.3, y: 0.45, r: 0.05, color: '#FFF1C7' },
    layers: [
      { base: 0.55, amps: [[0.16, 2.1], [0.05, 8]], color: '#B79A8C', sharp: true, haze: 0.35 },
      { base: 0.66, amps: [[0.05, 1.9], [0.02, 6]], color: '#8E7A6A', haze: 0.25 },
      { base: 0.76, amps: [[0.05, 1.4], [0.02, 4]], color: '#6B4F3A' },
      { base: 0.9, amps: [[0.04, 2.3], [0.015, 6]], color: '#2E3B24', trees: 36, treeScale: 1.4 },
    ],
  },
  winter: {
    sky: ['#A4C8E1', '#F2F7FA'],
    sun: { x: 0.18, y: 0.18, r: 0.03, color: '#FFFFFF' },
    layers: [
      { base: 0.48, amps: [[0.22, 2.8], [0.06, 9], [0.02, 21]], color: '#DDE8F0', sharp: true, snow: 0.12, haze: 0.05 },
      { base: 0.64, amps: [[0.06, 2], [0.02, 6]], color: '#AFC6CF', snow: 0.02, haze: 0.2 },
      { base: 0.8, amps: [[0.04, 1.6], [0.015, 5]], color: '#5D7F61', trees: 34 },
      { base: 0.93, amps: [[0.03, 2.1], [0.01, 6]], color: '#0B3D24', trees: 24, treeScale: 1.5 },
    ],
  },
  dusk: {
    sky: ['#34507A', '#E3A27C'],
    sun: { x: 0.62, y: 0.62, r: 0.045, color: '#F6C98A' },
    layers: [
      { base: 0.6, amps: [[0.14, 2.5], [0.05, 7.5]], color: '#5A5C7E', sharp: true, haze: 0.3 },
      { base: 0.7, amps: [[0.05, 1.8], [0.02, 5]], color: '#3F4A63', haze: 0.2 },
      { base: 0.82, amps: [[0.04, 2.2], [0.015, 6]], color: '#22352F', trees: 40 },
      { base: 0.94, amps: [[0.03, 1.7], [0.01, 5]], color: '#0E1F17', trees: 28, treeScale: 1.6 },
    ],
  },
  forest: {
    sky: ['#7DB8DA', '#E5F2F2'],
    sun: { x: 0.86, y: 0.14, r: 0.03, color: '#F7E6A6' },
    layers: [
      { base: 0.52, amps: [[0.06, 1.5], [0.02, 5]], color: '#9CC0B4', haze: 0.35, trees: 50 },
      { base: 0.64, amps: [[0.05, 2], [0.02, 6]], color: '#5E8F5A', haze: 0.15, trees: 60 },
      { base: 0.78, amps: [[0.05, 1.7], [0.02, 5]], color: '#2C6B42', trees: 55, treeScale: 1.3 },
      { base: 0.95, amps: [[0.04, 2.4], [0.012, 7]], color: '#0B3D24', trees: 30, treeScale: 2.2 },
    ],
  },
};

// --- Minimal PDF ---------------------------------------------------------------
function simplePdf(title, lines) {
  const esc = (s) => String(s).replace(/[\\()]/g, (m) => `\\${m}`).replace(/[^\x20-\x7e]/g, '-');
  let content = `0.043 0.239 0.141 rg 0 742 612 50 re f\n1 1 1 rg BT /F2 20 Tf 54 760 Td (${esc(title)}) Tj ET\n0 0 0 rg\n`;
  let y = 700;
  for (const line of lines) {
    const bold = line.startsWith('# ');
    const t = bold ? line.slice(2) : line;
    content += `BT /${bold ? 'F2' : 'F1'} ${bold ? 14 : 11} Tf 54 ${y} Td (${esc(t)}) Tj ET\n`;
    y -= bold ? 24 : 17;
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/**
 * The illustrations used by the sample content. They are drawn once and kept in
 * scripts/sample-media/ (run `npm run sample-media` to redraw them), because drawing
 * them takes almost a minute on a small free server.
 */
const SAMPLE_IMAGES = [
  ...Object.keys(SCENES).map((key, i) => ({ name: `sample-${key}`, scene: key, seed: 11 + 37 * (i + 1) })),
  { name: 'sample-morning-2', scene: 'morning', seed: 501 },
  { name: 'sample-monsoon-2', scene: 'monsoon', seed: 733 },
];
const SAMPLE_MEDIA_DIR = require('path').join(__dirname, '..', 'sample-media');

/** Returns the PNG bytes for a sample illustration: the saved file if present, otherwise draws it. */
function sampleImage(name) {
  const spec = SAMPLE_IMAGES.find((s) => s.name === name);
  if (!spec) throw new Error(`Unknown sample image: ${name}`);
  const file = require('path').join(SAMPLE_MEDIA_DIR, `${name}.png`);
  try {
    return require('fs').readFileSync(file);
  } catch {
    return landscapePng(SCENES[spec.scene], { seed: spec.seed });
  }
}

module.exports = { landscapePng, simplePdf, SCENES, SAMPLE_IMAGES, SAMPLE_MEDIA_DIR, sampleImage };
