const fs = require('fs');
const path = require('path');
const tar = require('tar');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const publish = path.join(root, 'publish');
const manifest = path.join(root, 'manifest.json');
const outputPath = path.join(publish, 'com.johanforeva.simpleflashcards.jpl');

async function main() {
  if (!fs.existsSync(path.join(dist, 'index.js'))) {
    throw new Error('dist/index.js not found. Run webpack first.');
  }
  
	const sessionScript = path.join(root, 'src', 'session.js');

	if (!fs.existsSync(sessionScript)) {
	  throw new Error('src/session.js not found.');
	}

	fs.copyFileSync(
	  sessionScript,
	  path.join(dist, 'session.js')
	);  

  fs.mkdirSync(publish, { recursive: true });
  fs.copyFileSync(manifest, path.join(dist, 'manifest.json'));

  await tar.create(
    {
      file: outputPath,
      cwd: dist,
      portable: true,
    },
    ['index.js', 'session.js', 'manifest.json'],
  );

  console.log(`Created ${outputPath}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});