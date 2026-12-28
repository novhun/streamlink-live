// Copies FFmpeg into the desktop app's resources, for a packaged build.
// Set STREAMLINK_BUNDLE_FFMPEG to the path of another build, such as one that has SRT.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { root } from './python.mjs';

const packaged = createRequire(import.meta.url)('ffmpeg-static');
const source = process.env.STREAMLINK_BUNDLE_FFMPEG || packaged;
if (!source || !existsSync(source)) {
  console.error('FFmpeg was not found. Run "npm run setup" first.');
  process.exit(1);
}
const folder = join(root, 'apps', 'desktop', 'resources', 'bin');
const target = join(folder, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
mkdirSync(folder, { recursive: true });
copyFileSync(source, target);
chmodSync(target, 0o755);
if (source === packaged) {
  const license = [`${packaged}.LICENSE`, join(dirname(packaged), 'ffmpeg.LICENSE'), join(dirname(packaged), 'LICENSE')].find(existsSync);
  if (license) copyFileSync(license, join(folder, 'ffmpeg.LICENSE'));
}
console.log(execFileSync(target, ['-version'], { encoding: 'utf8' }).split('\n')[0]);
