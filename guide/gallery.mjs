import {cards,seed,sizes,scale} from '../src/catalog.ts'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {writeFileSync,readFileSync,unlinkSync} from 'node:fs'
import {build} from 'esbuild'
await build({entryPoints:['src/Card.tsx'],bundle:true,outfile:'dist/print-view.mjs',platform:'node',format:'esm',external:['react','react/*'],loader:{'.svg':'dataurl','.jpg':'dataurl'},jsx:'automatic'})
const {HubCard}=await import('../dist/print-view.mjs')
const style=['base','card'].map(name=>readFileSync('src/'+name+'.css','utf8')).join('\n')
const html=['<meta charset="UTF-8"><style>'+style+
'body{background:white}section{width:850px;display:grid;gap:15px;padding:6px 5px}section>div{display:flex;justify-content:space-between;align-items:center}h3{font-size:16px;margin:0 0 10px;color:#282341;font-weight:600}h3 span{font-size:14px;color:#606477;font-weight:450;margin-left:8px}section article.card{box-shadow:none}section:first-of-type{width:1030px}section:first-of-type>div{gap:15px}</style>']
function box(spec,i,wire=false,title=true){
 const content=renderToStaticMarkup(createElement(HubCard,{spec,size:sizes[i],wire,pinGuarded:spec.id==="alarm"||spec.id==="lock",state:seed[spec.id],send:()=>{},inspect:()=>{}}),{identifierPrefix:spec.id+i+String(wire)+String(title)})
 return '<div style="width:'+scale[i][0]+'px">'+(title?'<h3>'+(wire?'Wireframe':sizes[i])+'<span>'+scale[i][0]+' × '+scale[i][1]+' px</span></h3>':'')+content+'</div>'
}
html.push('<section id="intro"><div>'+[0,3,2].map(i=>box(cards[i],2,false,false)).join('')+'</div></section>')
for(const c of cards){
 html.push('<section id="'+c.id+'"><div>'+box(c,0)+box(c,1)+box(c,2,true)+'</div><div>'+box(c,2)+box(c,3)+'</div></section>')
}
writeFileSync('guide/print.html',html.join(''))
unlinkSync('dist/print-view.mjs')
