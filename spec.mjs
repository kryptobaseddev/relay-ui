import assert from 'node:assert/strict'
import {cards,groups,sizes,seed,commands,validate,reduce,lookup} from './src/catalog.ts'
import {MemoryTransport,HttpTransport} from './src/transport.ts'
import {build} from 'esbuild'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {writeFileSync,mkdirSync,unlinkSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const bus=new MemoryTransport(seed,reduce)
assert.equal(cards.length,Object.keys(lookup).length)
assert.equal(Object.keys(groups).length,new Set(cards.map(c=>c.category)).size)
let actions=0
for(const c of cards){
  const sample=seed[c.id]
  validate(c,sample)
  assert.equal(c.anatomy.length,sizes.length)
  assert.throws(()=>validate(c,{}))
  assert.throws(()=>reduce(c.id,sample,'unsupported',{}))
  const allowed=commands(c)
  assert.equal(new Set(allowed.map(([,f])=>f.write)).size,allowed.length)
  for(const [key,f] of allowed){
    const v=f.initial
    const value=f.options?f.options.find(x=>x!==v):typeof v==='boolean'?!v:typeof v==='string'?'#55ffaa':v===f.max?f.min:v+f.step
    const cmd={action:f.write,args:{[key]:value},expectedRevision:bus.peek(c.id).revision,requestId:'demo-'+actions}
    const response=await bus.send(c.id,cmd)
    assert.deepEqual(response.state[key],value)
    assert.deepEqual(await bus.send(c.id,cmd),response)
    await assert.rejects(bus.send(c.id,{...cmd,requestId:'late'}),e=>e.status===409)
    assert.throws(()=>reduce(c.id,sample,f.write,{[key]:null}))
    actions++
  }
}
assert.throws(()=>validate(lookup.storage,{...seed.storage,media:99}))
assert.throws(()=>validate(lookup.camera,{...seed.camera,frame:'//example.test/photo.jpg'}))
assert.throws(()=>reduce('request',{...seed.request,decision:'Denied'},'decide',{decision:'Approved'}))
assert.throws(()=>reduce('thermostat',seed.thermostat,'setTarget',{target:58}))
assert.throws(()=>reduce('light',seed.light,'setBrightness',{brightness:13.2}))
assert.throws(()=>validate(lookup.memory,{...seed.memory,used:18}))
let updates=0
const stop=bus.subscribe('latency',()=>updates++)
bus.push('latency',seed.latency)
stop()
bus.push('latency',seed.latency)
assert.equal(updates,2)
const draft=bus.peek('latency')
draft.state.history[0]=-123
assert.notEqual(bus.peek('latency').state.history[0],-123)
const original=globalThis.fetch
try{
 const calls=[]
 globalThis.fetch=async (url,init)=>{
   calls.push([url,init.method])
   const snapshot=init.method==='GET'?bus.peek('light'):await bus.send('light',JSON.parse(init.body))
   return Response.json(snapshot)
 }
 const http=new HttpTransport('/api')
 const before=await http.read('room/1')
 const result=await http.send('room/1',{expectedRevision:before.revision,action:'setBrightness',args:{brightness:45},requestId:'http-1'})
 assert.equal(result.state.brightness,45)
 assert.deepEqual(calls,[['/api/entities/room%2F1','GET'],['/api/entities/room%2F1/commands','POST']])
}finally{globalThis.fetch=original}
mkdirSync('dist',{recursive:true})
const tmp='dist/.test-card.mjs'
try{
 await build({entryPoints:['src/Card.tsx'],bundle:true,outfile:tmp,platform:'node',format:'esm',external:['react','react/*'],loader:{'.svg':'dataurl','.jpg':'dataurl'},jsx:'automatic'})
 const {HubCard}=await import(pathToFileURL(resolve(tmp)))
 for(const spec of cards)for(const size of sizes)for(const wire of [true,false]){
   const html=renderToStaticMarkup(createElement(HubCard,{spec,size,wire,state:seed[spec.id],send:()=>{}}))
   assert.ok(html.includes('data-card="'+spec.id+'"'))
   assert.ok(!html.includes('<div class="body"></div>'),spec.id+' empty body')
   assert.ok(!html.replace(/data:[^"]+/g,'').includes('NaN'),spec.id+' invalid value')
 }
}finally{try{unlinkSync(tmp)}catch{}}
console.log(cards.length+' schemas, '+actions+' writable bindings, '+cards.length*sizes.length*2+' render cases and mock HTTP checks passed.')

