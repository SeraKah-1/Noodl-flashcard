import {mkdir,copyFile,readdir} from 'node:fs/promises';
await mkdir('public/vendor',{recursive:true});
await copyFile('node_modules/elkjs/lib/elk.bundled.js','public/vendor/elk-0.11.1.js');
const files=await readdir('node_modules/elkjs');const license=files.find(f=>/^licen[cs]e(?:\.|$)/i.test(f));if(!license)throw Error('ELK license missing');
await copyFile('node_modules/elkjs/'+license,'public/vendor/elk-LICENSE.txt');
