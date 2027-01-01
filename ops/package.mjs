import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {demoHTML} from '../build-demo.mjs';
import {releaseName} from '../lib/version.mjs';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
if(git('status','--porcelain'))throw Error('请先提交改动，确保源码包和离线演示来自同一版本。');
const dist=join(cwd,'dist');
mkdirSync(dist,{recursive:true});
const zip=join(dist,releaseName+'.zip');
const html=join(dist,releaseName+'-离线演示.html');
git('archive','--format=zip','--prefix='+releaseName+'/','-o',zip,'HEAD');
writeFileSync(html,demoHTML);
console.log(zip+'\n'+html);
