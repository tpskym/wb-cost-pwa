import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {join} from 'node:path';

// Ship a single compressed release. The small copies are a fallback for
// connections that stall midway through a large GitHub Pages response.
const out=process.argv[2]||'dist';
const html=await readFile('index.html','utf8');
const version=html.match(/app\.js\?v=([\d.]+)/)[1];
const {outputFiles:[js]}=await build({
 entryPoints:['app.js'],bundle:true,format:'esm',target:'es2022',write:false,charset:'utf8',
 minify:true,define:{'import.meta.url':'document.baseURI'},
 external:['./model-preview-runtime.js*','./ozon-workbook-runtime.js*','./pdfjs/*']
});
// Resolve optional PDF, model and spreadsheet modules against the page,
// since a Blob URL has no parent directory.
const code=js.text.replace(/\bimport\(("(?:\.\/)[^"]+")\)/g,'import(new URL($1,document.baseURI).href)');
if(/\bimport\(["']\./.test(code))throw Error('Relative import in startup bundle');
const css=await readFile('style.css','utf8');
const pack=gzipSync(JSON.stringify([css,code]),{level:9});
const sha=createHash('sha256').update(pack).digest('hex');
const path='boot-'+version+'-'+sha.slice(0,12);
const size=4096;
await mkdir(join(out,path),{recursive:true});
await writeFile(join(out,path,'all.bin'),pack);
for(let i=0;i<pack.length;i+=size)await writeFile(join(out,path,i/size+'.bin'),pack.subarray(i,i+size));
const loader=await readFile('scripts/startup.js','utf8');
const {code:script}=await transform(loader,{format:'esm',minify:true,target:'es2022',charset:'utf8',
 define:{RELEASE:JSON.stringify({path,size,sha,length:pack.length})}});
await writeFile(join(out,'index.html'),html.replace(/<script type="module">[\s\S]*?<\/script>/,()=>'<script type="module">'+script+'</script>'));
console.log('Startup',path,pack.length,'bytes');
const worker=await readFile('scripts/startup-worker.js','utf8');
await writeFile(join(out,'sw.js'),(await transform(worker,{minify:true,define:{VERSION:JSON.stringify(version),PACK:JSON.stringify(path)}})).code);
