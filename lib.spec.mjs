// Checks the files a host installs, in plain Node with no browser, the way a server renders them.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {HubCard,RelayRoot,PinHost,HttpGatewayAccess,cards,lookup,seed,sizes,validate,reduce,TransportError} from '@kryptobaseddev/relay-ui'
import * as contract from '@kryptobaseddev/relay-ui/contract'
import {MemoryTransport} from '@kryptobaseddev/relay-ui/testing'

assert.equal(typeof document,'undefined')
assert.equal(contract.TransportError,TransportError,'one error class across entries')
const draw=(spec,state=seed[spec.id],size='Large',more={})=>html(h(RelayRoot,null,h(HubCard,{spec,state:validate(spec,state),size,send(){},...more}),h(PinHost)))
for(const c of cards)for(const s of sizes)assert.ok(!draw(c,undefined,s).includes('data:image'),c.id+' ships a sample picture')

// Real homes: any number of drives, ports and cores, and exact sensor readings.
const {raid,switch:net,cpu,volumes,traffic,thermostat,storage,light,player,request}=lookup
for(const n of [1,2,12,48]){
  const list=v=>Array(n).fill(v)
  assert.ok(draw(raid,{...seed.raid,health:list(97),temps:list(34)}).includes('Healthy'))
  assert.ok(draw(net,{...seed.switch,ports:list(1000)}).includes(n+' / '+n+' active'))
  assert.ok(!draw(cpu,{...seed.cpu,cores:list(12)}).includes('NaN'))
  assert.ok(!draw(traffic,{...seed.traffic,down:list(5),up:list(3)}).match(/NaN|Infinity/))
}
assert.ok(draw(volumes,{...seed.volumes,usage:[1,2,3,4]}).includes('Volume 4'))
assert.throws(()=>validate(raid,{...seed.raid,health:[97,97],temps:[34]}))
assert.throws(()=>validate(raid,{...seed.raid,health:[],temps:[]}))
validate(thermostat,{...seed.thermostat,current:71.337})
assert.throws(()=>validate(thermostat,{...seed.thermostat,target:71.337}),'a value someone sets must land on a step')
assert.throws(()=>validate(storage,{...seed.storage,media:99}))

// A host can bring its own cards.
const backup={...storage,id:'nas-backup',title:'Backup NAS',label:'Backup NAS',layout:'storage'}
assert.ok(draw(backup,seed.storage).includes('data-card="nas-backup"')&&draw(backup,seed.storage).includes('Backups'))
const lamp={...light,id:'desk-lamp',layout:'light'}
assert.equal(reduce(lamp,{...seed.light,on:false},'setBrightness',{brightness:30}).on,true)
assert.throws(()=>validate(lamp,{...seed.light,color:'red'}),'layout rules follow the card')
const own={...light,id:'mine',render:({state,size})=>({glance:size,main:h('em',null,'Level '+state.brightness)})}
assert.ok(draw(own,seed.light).includes('<em>Level 80</em>'))
const celsius={...thermostat,id:'c',layout:'thermostat',fields:{...thermostat.fields,target:{...thermostat.fields.target,initial:20,unit:'°C',min:10,max:30,step:.5},current:{...thermostat.fields.current,unit:'°C'}}}
const cold=draw(celsius,{...seed.thermostat,target:20.5,current:19.8})
assert.ok(cold.includes('aria-valuemax="30"')&&cold.includes('20.5 °C')&&!cold.includes('°F'))
const queue={...player,id:'q',layout:'player',fields:{...player.fields,track:{...player.fields.track,options:['A','B','C'],labels:['X','Y','Z']},elapsed:{...player.fields.elapsed,max:600}}}
assert.ok(draw(queue,{...seed.player,track:'B',elapsed:599}).includes('10:00'))
assert.ok(draw(request,undefined,'Large',{artwork:{'Beyond Orion':'/poster.webp'}}).includes('src="/poster.webp"'))
const bus=new MemoryTransport({'nas-backup':seed.storage},(id,s,a,x)=>reduce(backup,s,a,x))
assert.equal(bus.peek('nas-backup').state.media,seed.storage.media)

// A PIN never travels over plain HTTP, except to this computer.
const ask=async()=>false
for(const url of ['https://hub.example/api','http://localhost:3000/api','http://127.0.0.1/api'])new HttpGatewayAccess(url,ask)
for(const url of ['http://hub.example/api','http://192.0.2.4/api','http://localhost.example/api','https://a:b@hub.example/'])assert.throws(()=>new HttpGatewayAccess(url,ask))

// Styles stay inside .relay and use only their own tokens.
const css=readFileSync('dist/lib/styles.css','utf8')
const rules=css.replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^}]*\})*\}/g,'').replace(/@(?:media|container)[^{]+\{/g,'')
for(const [,sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g))assert.ok(sel.includes('.relay'),'unscoped rule: '+sel)
for(const [name] of css.matchAll(/--[a-zA-Z][\w-]*/g))assert.ok(name.startsWith('--relay-'),'unprefixed token '+name)
for(const [,name] of css.matchAll(/@keyframes ([\w-]+)/g))assert.ok(name.startsWith('relay-'))
const code=readdirSync('dist/lib').filter(f=>f.endsWith('.js')).map(f=>readFileSync('dist/lib/'+f,'utf8')).join('\n')
assert.ok(!/PinVault|demo:porch'|data:image|setInterval\(\(\)=>\{\s*const p/.test(code),'demo code in the library')
console.log('Library checks passed: server rendering, flexible lists, own cards, scoped styles, safe PIN address. '+Math.round(code.length/1024)+' KB of code, '+Math.round(css.length/1024)+' KB of styles.')
