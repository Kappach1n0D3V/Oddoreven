import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('dist/index.html missing. Run "npm run build" first.');
  process.exit(1);
}

const remoteUrl = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
const userName = execFileSync('git', ['config', 'user.name'], { encoding: 'utf8' }).trim() || 'Deploy';
const userEmail =
  execFileSync('git', ['config', 'user.email'], { encoding: 'utf8' }).trim() ||
  'deploy@users.noreply.github.com';

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oddoreven-gh-pages-'));
try {
  fs.cpSync(distDir, stageDir, { recursive: true });
  fs.writeFileSync(path.join(stageDir, '.nojekyll'), '');

  const runGit = (args) => execFileSync('git', args, { cwd: stageDir, stdio: 'inherit' });
  runGit(['init', '-b', 'gh-pages']);
  runGit(['config', 'user.name', userName]);
  runGit(['config', 'user.email', userEmail]);
  runGit(['add', '-A']);
  runGit(['commit', '-m', 'Deploy Hand Cricket static build to GitHub Pages']);
  runGit(['push', '--force', remoteUrl, 'gh-pages:gh-pages']);
  console.log('Successfully pushed dist/ to gh-pages!');
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
