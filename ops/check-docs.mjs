import {readFileSync, readdirSync, statSync} from 'node:fs';
import {resolve, relative, dirname, join, isAbsolute, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const paths = ['', 'docs', '.github', '.github/ISSUE_TEMPLATE'].flatMap(folder =>
  readdirSync(join(root, folder)).filter(f => f.endsWith('.md')).map(f => join(folder, f)));
let links = 0;
const failures = [];
for (const file of paths) {
  const text = readFileSync(join(root,file),'utf8');
  const body = text.replace(/```[\s\S]*?```/g,'');
  for (const match of body.matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)) {
    const href = match[1] || match[2];
    if (/^https?:\/\//.test(href)) continue;
    const [path,anchor] = decodeURI(href).split('#');
    const dest = path ? resolve(root, dirname(file), path) : join(root,file);
    const local = relative(root,dest);
    links++;
    try {
      if (local.startsWith('..') || isAbsolute(local)) throw Error('outside repository');
      let dir = root;
      for (const part of local.split(sep)) {
        if (!readdirSync(dir).includes(part)) throw Error('missing file or case mismatch');
        dir = join(dir,part);
      }
      if (!statSync(dest).isFile()) throw Error('expected a file');
      if (anchor) {
        const headings = [...readFileSync(dest,'utf8').matchAll(/^#+\s+(.+)$/gm)]
          .map(m => m[1].trim().toLowerCase().replace(/\s+/g,'-'));
        if (!headings.includes(anchor)) throw Error('missing heading');
      }
    } catch (error) {
      failures.push(file+' -> '+href+' ('+error.message+')');
    }
  }
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Verified '+links+' local links in '+paths.length+' Markdown files');
}
