const fs = require('fs');
const path = require('path');
const archiver = require('archiver');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const publish = path.join(root, 'publish');
const manifest = path.join(root, 'manifest.json');
const outputPath = path.join(publish, 'com.johanforeva.simpleflashcards.jpl');

if (!fs.existsSync(path.join(dist, 'index.js'))) {
  throw new Error('dist/index.js not found. Run webpack first.');
}
fs.mkdirSync(publish, { recursive: true });
fs.copyFileSync(manifest, path.join(dist, 'manifest.json'));

const output = fs.createWriteStream(outputPath);
const archive = archiver('zip', { zlib: { level: 9 } });
output.on('close', () => console.log(`Created ${outputPath} (${archive.pointer()} bytes)`));
archive.on('error', error => { throw error; });
archive.pipe(output);
archive.file(path.join(dist, 'index.js'), { name: 'index.js' });
archive.file(path.join(dist, 'manifest.json'), { name: 'manifest.json' });
archive.finalize();
