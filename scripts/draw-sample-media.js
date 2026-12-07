#!/usr/bin/env node
/**
 * Redraws the sample illustrations into scripts/sample-media/.
 * The seed script copies these files instead of drawing them on every start.
 * Usage: npm run sample-media
 */
const fs = require('fs');
const path = require('path');
const { landscapePng, SCENES, SAMPLE_IMAGES, SAMPLE_MEDIA_DIR } = require('./lib/sample-art');

fs.mkdirSync(SAMPLE_MEDIA_DIR, { recursive: true });
for (const { name, scene, seed } of SAMPLE_IMAGES) {
  const bytes = landscapePng(SCENES[scene], { seed });
  fs.writeFileSync(path.join(SAMPLE_MEDIA_DIR, `${name}.png`), bytes);
  console.log(`✓  ${name}.png (${Math.round(bytes.length / 1024)} KB)`);
}
