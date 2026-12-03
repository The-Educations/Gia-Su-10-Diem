import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import vm from 'node:vm';
import { execSync } from 'node:child_process';

console.log('--- Running Automated Verification Suite for 10 Points Tutor Academy ---');

// 1. Verify index.html exists (it is generated — build it if this checkout lacks one)
if (!fs.existsSync('index.html')) execSync('node scripts/build-page.js', { stdio: 'inherit' });
assert.ok(fs.existsSync('index.html'), 'index.html must exist');
const html = fs.readFileSync('index.html', 'utf8');
assert.ok(html.includes("<html lang='vi'>"), 'Landing declares Vietnamese');
console.log('✓ index.html exists and declares Vietnamese.');

// 2. Verify all 16 assets exist in both .png and .svg format
const requiredAssets = [
  'hero', 'about', 'capabilities', 'cta', 'testimonial',
  'method-1', 'method-2', 'method-3', 'method-4',
  'lab-1', 'lab-2', 'lab-3', 'lab-4', 'lab-5',
  'work-1', 'work-2'
];

for (const id of requiredAssets) {
  const pngPath = path.join('assets', `${id}.png`);
  const svgPath = path.join('assets', `${id}.svg`);
  assert.ok(fs.existsSync(pngPath), `Missing ${pngPath}`);
  assert.ok(fs.existsSync(svgPath), `Missing ${svgPath}`);
  assert.ok(fs.statSync(pngPath).size > 1000, `${pngPath} is too small`);
  assert.ok(fs.statSync(svgPath).size > 500, `${svgPath} is too small`);

  // Verify binary PNG header (89 50 4E 47 0D 0A 1A 0A)
  const pngBuffer = fs.readFileSync(pngPath);
  const isPng = pngBuffer[0] === 0x89 &&
                pngBuffer[1] === 0x50 &&
                pngBuffer[2] === 0x4E &&
                pngBuffer[3] === 0x47 &&
                pngBuffer[4] === 0x0D &&
                pngBuffer[5] === 0x0A &&
                pngBuffer[6] === 0x1A &&
                pngBuffer[7] === 0x0A;
  assert.ok(isPng, `${pngPath} is not a valid binary PNG file`);
}
console.log(`✓ All 16 assets verified in assets/ (.png valid binary and .svg vector).`);

// 3. Verify XML well-formedness of all 16 SVG files
execSync("python3 -c '\
import xml.etree.ElementTree as ET\n\
import glob\n\
for f in sorted(glob.glob(\"assets/*.svg\")):\n\
    ET.parse(f)\n\
'", { stdio: 'inherit' });
console.log('✓ All 16 SVG files parsed cleanly as valid XML with zero errors.');

// 4. Verify manifest
assert.ok(fs.existsSync('assets/image-manifest.json'), 'image-manifest.json must exist');
const manifest = JSON.parse(fs.readFileSync('assets/image-manifest.json', 'utf8'));
assert.strictEqual(manifest.slots.length, 16, 'Manifest must have 16 slots');
console.log('✓ image-manifest.json is valid with 16 slots.');

// Landing navigation and artwork must resolve after the redesign.
for (const section of ['hero', 'about', 'labs', 'method', 'capabilities', 'cta']) {
  assert.ok(html.includes(`data-od-id='${section}'`), `Missing section ${section}`);
}
assert.ok(html.includes("<main id='main'"), 'Main landmark must exist');
for (const [, src] of html.matchAll(/src=['"](\/assets\/[^'"]+)['"]/g)) {
  assert.ok(fs.existsSync(src.slice(1)), `Missing referenced asset ${src}`);
}
assert.ok(html.includes("rel='icon' href='/assets/brand-icon-20261031.png'"), 'Versioned brand icon is linked');
assert.ok(fs.readFileSync('assets/favicon.ico').readUInt16LE(2) === 1, 'ICO header is valid');
console.log('✓ Landing sections, artwork and favicon verified.');

// Hero motion runs from CSS on load, so its text never waits for the reveal script.
const hero = html.split("data-od-id='hero'")[1].split('</section>')[0];
assert.ok(!hero.includes('data-reveal'), 'Hero content must not depend on scroll reveals');
assert.ok(hero.includes("class='hero-line hero-line-pen'"), 'Hero title is split into masked lines');
assert.ok(hero.includes("class='teacher-ring'") && hero.includes("pathLength='1'"), 'The 10 mark is circled by a drawn pen stroke');
assert.ok(html.includes("data-mentors hidden"), 'Real-tutor strip ships hidden until data arrives');
assert.ok(html.includes('initMentors'), 'Real-tutor strip initializes');
const en = JSON.parse(html.match(/window\.__EN=(\{.*?\});/s)[1]);
for (const vi of ['Vài người đồng hành của em', 'Xem tất cả gia sư', '✓ Đã xác minh hồ sơ'])
  assert.ok(en[vi], `Missing English for "${vi}"`);
console.log('✓ Hero motion markup, tutor strip and its English verified.');

// 7. Verify Booking Form & interactive filter
assert.ok(html.includes('id=\'tutor-booking-form\''), 'Booking form must exist');
assert.ok(html.includes('id=\'form-subject\''), 'Subject dropdown must exist');
assert.ok(html.includes('data-filter'), 'Interactive filter pills must exist in labs');
assert.ok(html.includes('mobile-menu-toggle'), 'Mobile menu toggle must exist');
assert.ok(html.includes("action='/app/tutors'"), 'Discovery form navigates to real tutor search');
assert.ok(html.includes('initLearningParallax'), 'Learning parallax must initialize');
console.log('✓ Tutor discovery form and subject filter verified.');

// 8. Verify Vietnamese marketplace copy
const vietnameseKeywords = ["Gia Sư 10 Điểm", "Toán", "offer", "minh chứng"];
for (const kw of vietnameseKeywords) {
  assert.ok(html.toLocaleLowerCase('vi').includes(kw.toLocaleLowerCase('vi')), `Missing expected Vietnamese keyword: ${kw}`);
}
console.log("✓ Vietnamese marketplace copy verified.");

// Compile the generated scripts: template escaping must not break browser JavaScript.
for (const [, source] of html.matchAll(/<script(?![^>]*type=["']application\/ld\+json["'])(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
  new vm.Script(source);
}
const ids = [...html.split('<body>')[1].split('<script>')[0].matchAll(/\sid=['"]([^'"]+)['"]/g)].map(match => match[1]);
assert.equal(new Set(ids).size, ids.length, 'IDs must be unique');
for (const [, target] of html.matchAll(/href=['"]#([^'"]+)['"]/g)) {
  assert.ok(ids.includes(target), `Broken section link #${target}`);
}
for (const [, target] of html.matchAll(/aria-labelledby=['"]([^'"]+)['"]/g)) {
  assert.ok(ids.includes(target), `Missing accessible heading ${target}`);
}
console.log('✓ Browser script syntax and section links verified.');
console.log('\n--- ALL VERIFICATION CHECKS PASSED WITH ZERO ERRORS ---');
