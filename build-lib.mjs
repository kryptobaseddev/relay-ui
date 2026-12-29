import {build,transform} from 'esbuild'
import {readFileSync as read,writeFileSync,mkdirSync,rmSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const out='dist/lib'
rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true})
await build({
  entryPoints:{index:'src/index.ts',contract:'src/contract.ts',testing:'src/testing.ts'},outdir:out,
  bundle:true,splitting:true,format:'esm',target:'es2022',jsx:'automatic',packages:'external',chunkNames:'chunk-[hash]'
})
// Server code is built apart, so the browser files cannot share or grow by any of it.
await build({
  entryPoints:{index:'src/server/index.ts',testing:'src/server/testing.ts','better-auth':'src/server/better-auth.ts','better-auth-client':'src/server/better-auth-client.ts'},
  outdir:out+'/server',bundle:true,splitting:true,format:'esm',target:'es2022',packages:'external',chunkNames:'chunk-[hash]'
})
// Scope every rule to .relay, so a host page keeps its own look.
const frames=[]
const source=['base','card','pin','touch'].map(n=>read('src/'+n+'.css','utf8')).join('\n')
  .replace(/@keyframes [^\n]+/g,line=>{frames.push(line);return ''})
  .replace(/:root\[data-theme=light\]/g,'&[data-theme=light]').replace(/:root\{/g,'&{')
  .replace(/^body\{[^}]*\}/m,'&{color:var(--relay-text);font-size:1rem;line-height:normal}').replace(/^body,h1/m,'h1')
let css='.relay{'+source+'}\n'+frames.join('\n')
for(const [,name] of frames.join('\n').matchAll(/@keyframes ([\w-]+)/g))
  if(!name.startsWith('relay-'))css=css.replace(new RegExp('(@keyframes |animation:)'+name+'\\b','g'),'$1relay-'+name)
writeFileSync(out+'/styles.css',(await transform(css,{loader:'css',target:['chrome111','safari16.4','firefox113'],minify:true})).code)
execFileSync('node_modules/.bin/tsc',['-p','tsconfig.lib.json'],{stdio:'inherit'})
// Type files must name real files for every resolver.
for(const f of readdirSync(out+'/types',{recursive:true}))if(f.endsWith('.d.ts')){
  const path=out+'/types/'+f
  writeFileSync(path,read(path,'utf8').replace(/(from |import\()(['"])(\.\.?\/[\w-]+)(?:\.tsx?)?\2/g,'$1$2$3.js$2'))
}
