import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const packages = {
  'macos-universal': [['universal-apple-darwin/release/bundle/dmg', '.dmg']],
  'windows-x64': [['release/bundle/nsis', '-setup.exe']],
  'linux-x64': [
    ['release/bundle/deb', '.deb'],
    ['release/bundle/rpm', '.rpm'],
  ],
};

const platform = process.argv[2];
if (!Object.hasOwn(packages, platform)) throw new Error('Choose macos-universal, windows-x64, or linux-x64.');

const { version } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
const output = 'release-packages';
await mkdir(output, { recursive: true });
const checksums = [];

for (const [path, suffix] of packages[platform]) {
  const directory = join('src-tauri', 'target', path);
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter(file => file.isFile() && file.name.endsWith(suffix));

  if (files.length !== 1) throw new Error(`Expected one ${suffix} installer in ${directory}, found ${files.length}.`);

  const name = `Rama-Reader-${version}-${platform}${suffix}`;
  const destination = join(output, name);
  await copyFile(join(directory, files[0].name), destination);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(destination)) hash.update(chunk);
  checksums.push(`${hash.digest('hex')}  ${name}`);
}

await writeFile(join(output, `SHA256SUMS-${platform}.txt`), checksums.join('\n') + '\n');
