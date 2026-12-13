import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';

const [repository, packageDirectory, outputDirectory] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !packageDirectory || !outputDirectory) {
  throw new Error('Usage: node scripts/generate-channel-metadata.mjs OWNER/REPO PACKAGE_DIR OUTPUT_DIR');
}

const { version } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Use a stable x.y.z package version.');
const homepage = `https://github.com/${repository}`;
const release = `${homepage}/releases/download/v${version}`;
const dmg = `Rama-Reader-${version}-macos-universal.dmg`;
const nsis = `Rama-Reader-${version}-windows-x64-setup.exe`;

async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(packageDirectory, filename))) hash.update(chunk);
  return hash.digest('hex');
}

const [dmgHash, nsisHash] = await Promise.all([sha256(dmg), sha256(nsis)]);
const casks = join(outputDirectory, 'Casks');
await mkdir(casks, { recursive: true });
await writeFile(join(casks, 'rama-reader.rb'), `cask "rama-reader" do
  version "${version}"
  sha256 "${dmgHash}"

  url "${homepage}/releases/download/v#{version}/Rama-Reader-#{version}-macos-universal.dmg"
  name "Rama Reader"
  desc "Offline desktop reader for Markdown, JSON, and YAML"
  homepage "${homepage}"

  depends_on macos: ">= :sequoia"

  app "Rama Reader.app"
end
`);

const identifier = 'VictorZuAg.RamaReader';
const prefix = { PackageIdentifier: identifier, PackageVersion: version };
const wingetDirectory = join(outputDirectory, 'winget', version);
await mkdir(wingetDirectory, { recursive: true });

async function writeManifest(suffix, type, fields) {
  const manifestVersion = '1.6.0';
  const schema = `https://aka.ms/winget-manifest.${type}.${manifestVersion}.schema.json`;
  const manifest = { ...prefix, ...fields, ManifestType: type, ManifestVersion: manifestVersion };
  await writeFile(join(wingetDirectory, `${identifier}${suffix}.yaml`),
    `# yaml-language-server: $schema=${schema}\n\n${stringify(manifest)}`);
}

await Promise.all([
  writeManifest('', 'version', { DefaultLocale: 'en-US' }),
  writeManifest('.installer', 'installer', {
    InstallerType: 'nullsoft',
    Scope: 'user',
    Installers: [{ Architecture: 'x64', InstallerUrl: `${release}/${nsis}`, InstallerSha256: nsisHash.toUpperCase() }],
  }),
  writeManifest('.locale.en-US', 'defaultLocale', {
    PackageLocale: 'en-US',
    Publisher: 'VictorZuAg',
    PackageName: 'Rama Reader',
    PackageUrl: homepage,
    License: 'MIT',
    LicenseUrl: `${homepage}/blob/v${version}/LICENSE`,
    ShortDescription: 'Offline desktop reader for Markdown, JSON, and YAML.',
  }),
]);
