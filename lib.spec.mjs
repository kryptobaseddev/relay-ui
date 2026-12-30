// Checks the files a host installs, in plain Node with no browser, the way a server renders them.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {expected,neutral} from './tests/changed-since-1.3.0.mjs'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {HubCard,RelayRoot,PinHost,HttpGatewayAccess,cards,lookup,seed,sizes,validate,reduce,requestId,nextStep,nearestStep,settles,protectsView,TransportError} from '@kryptobaseddev/relay-ui'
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
validate(thermostat,{...seed.thermostat,target:71.6})
validate(player,{...seed.player,elapsed:83.4})
validate(light,{...seed.light,on:false,brightness:0})
assert.throws(()=>validate(light,{...seed.light,on:true,brightness:0}))
assert.throws(()=>reduce(thermostat,seed.thermostat,'setTarget',{target:71.6}),'a value someone sets must land on a step')
assert.ok(draw(player,{...seed.player,elapsed:83.4}).includes('1:23'))
assert.equal(nextStep(thermostat.fields.target,71.6,1),72)
assert.equal(nextStep(thermostat.fields.target,71.6,-1),71)
assert.equal(nextStep(thermostat.fields.target,86,1),86)
for(const step of [.001,.125,.1]){
  const f={initial:0,help:'',min:0,max:1,step,write:'setX'},one={...lookup.counter,id:'x',layout:'counter',fields:{...lookup.counter.fields,value:f}}
  let state={...seed.counter,value:0}
  for(let i=0;i<7;i++)state=reduce(one,state,'setX',{value:nextStep(f,state.value,1)})
  assert.ok(Math.abs(state.value-7*step)<1e-9)
}
validate({...lookup.thermal,fields:{...lookup.thermal.fields,history:{initial:[1],help:'',unit:'°C'}}},{...seed.thermal,history:[-18,4]})
assert.throws(()=>validate(cpu,{...seed.cpu,cores:[-1]}))
assert.equal(nextStep({min:0,max:1,step:.3},.9,1),.9)
assert.equal(nearestStep({min:0,max:40,step:.125},20.13),20.125)
assert.equal(nearestStep({min:0,max:1,step:.3},1),.9)
{ // A light that is off at 0 can be switched on, also through the wire format.
  const on=reduce(light,{...seed.light,on:false,brightness:0},'setPower',{on:true})
  assert.ok(on.on&&on.brightness>0)
}
assert.ok(!/\d\.\d{3,}/.test(draw(thermostat).match(/<svg viewBox="0 0 180.*?<\/svg>/s)[0]),'server and browser must draw the same dial')
assert.ok((draw(lookup.motion,{...seed.motion,events:Array(60).fill(1)}).match(/ events"/g)??[]).length<=48)
for(const key of ['constructor','__proto__','nope'])assert.throws(()=>reduce(key,{},'a',{}),/Unknown card/)
assert.ok(!draw(lookup.solar,{...seed.solar,hourly:Array(24).fill(1)}).includes('27:00'))
assert.ok(draw(cpu,{...seed.cpu,cores:Array(1000).fill(9)}).includes('1000 values'))
for(const id of ['scenes','alarm','slider'])draw({...lookup[id],id:'bare',layout:id,fields:Object.fromEntries(Object.entries(lookup[id].fields).map(([k,{options,unit,labels,...f}])=>[k,f]))},seed[id])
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

// Own cards are protected too, and hidden until opened unless the host says otherwise.
assert.ok(protectsView({...lookup.camera,id:'porch'}))
assert.ok(protectsView({...lookup.camera,id:'porch',layout:'camera'}))
assert.ok(protectsView(own)&&!protectsView({...own,protectView:false})&&protectsView({...light,protectView:true}))
assert.ok(settles({...own,fields:{level:{initial:1,help:'',min:0,max:9,step:1,write:'setValue'}}},'setValue')&&!settles(light,'setPower'))
assert.ok(!html(h(HubCard,{spec:light,state:seed.light,size:'Large',send(){}})).match(/<button(?! type)/))

assert.ok(!draw(lookup.camera).includes('LIVE'),'no picture, no LIVE')
assert.ok(draw(lookup.camera,{...seed.camera,frame:'/porch.jpg'}).includes('LIVE'))

// A PIN never travels over plain HTTP, except to this computer.
const ask=async()=>false
for(const url of ['https://hub.example/api','http://localhost:3000/api','http://127.0.0.1/api'])new HttpGatewayAccess(url,ask)
for(const url of ['http://hub.example/api','http://192.0.2.4/api','http://localhost.example/api','https://a:b@hub.example/'])assert.throws(()=>new HttpGatewayAccess(url,ask))

// A missing reading is said to be unknown. It never turns into 0, off or a sample value.
const bare=(spec,state,size='Large',more={})=>html(h(HubCard,{spec,state,size,send(){},...more}))
const words=markup=>markup.replace(/<select.*?<\/select>/gs,list=>list.match(/selected="">([^<]*)/)?.[1]??'').replace(/<[^>]+>/g,' ')
const without=(id,...keys)=>Object.fromEntries(Object.entries(seed[id]).filter(([key])=>!keys.includes(key)))
const broken=/NaN|Infinity|undefined|null|\[object/
for(const c of cards){
  for(const size of sizes)for(const empty of [{},Object.fromEntries(Object.keys(c.fields).map(key=>[key,undefined])),Object.fromEntries(Object.keys(c.fields).map(key=>[key,null]))]){
    const out=bare(c,empty,size)
    assert.ok(words(out).includes('Unknown'),c.id+' '+size+' does not say Unknown')
    assert.ok(!broken.test(out),c.id+' '+size+' '+out.match(broken))
    assert.ok(!/aria-checked|aria-valuenow| checked|LIVE/.test(out),c.id+' '+size+' shows a state nobody read')
    assert.ok(!/(^|\s)-?0(\.0)?\s*(%|°|\/|W|GB|TB|kW|kWh|clients|workers|jobs|active|cores)/.test(words(out).replace('0%  Target','')),c.id+' '+size+' shows zero: '+words(out))
  }
  for(const key of Object.keys(c.fields)){
    const out=bare(c,{...without(c.id,key),...(c.id==='backup'&&key==='running'&&{progress:50})}) // A finished backup is finished either way.
    assert.ok(words(out).includes('Unknown'),c.id+' without '+key+' does not say Unknown')
    assert.ok(!broken.test(out),c.id+' without '+key+' '+out.match(broken))
    validate(c,without(c.id,key),{partial:true})
    assert.throws(()=>validate(c,without(c.id,key)),'a full state stays required unless the caller says otherwise')
  }
  validate(c,{},{partial:true})
  assert.throws(()=>validate(c,{nope:1},{partial:true}))
  assert.throws(()=>validate(c,{[Object.keys(c.fields)[0]]:null},{partial:true}))
}
assert.ok(!words(bare(storage,without('storage','other'))).includes('6.6'),'no total from an incomplete sum')
assert.ok(words(bare(storage,without('storage','other'))).includes('4.2 TB'),'what is known stays')
assert.ok(!/\d+ ?%/.test(words(bare(lookup.memory,without('memory','used')))))
assert.ok(!/In range|Low|High/.test(words(bare(lookup.humidity,without('humidity','value')))))
assert.ok(!words(bare(lookup.health,without('health','sync'))).includes('Offline'))
assert.ok(words(bare(raid,without('raid','temps'))).includes('99% health · Unknown'))
assert.ok(!bare(lookup.camera,{...without('camera','privacy'),frame:'/porch.jpg'}).includes('porch.jpg'),'no picture while privacy is unknown')
assert.ok(words(bare(light,without('light','brightness'),'Small')).includes('On'))
assert.throws(()=>validate(storage,{capacity:12,media:99},{partial:true}))
assert.throws(()=>validate(light,{brightness:0,on:true},{partial:true}))
// Without the option, reduce refuses a gap as it did in 1.3.0. A server that stores the result relies on it.
const gap={partial:true},limits=(fields)=>({...lookup.humidity,id:'own',layout:'humidity',fields:{...lookup.humidity.fields,...fields}})
const own2=limits({low:{...lookup.humidity.fields.low,write:'setLow'},high:{...lookup.humidity.fields.high,write:'setHigh'}})
const job={...lookup.download,id:'job',layout:'download',fields:{...lookup.download.fields,progress:{...lookup.download.fields.progress,write:'setProgress'}}}
for(const [card,state,action,args] of [['lock',{},'setLocked',{locked:false}],['alarm',without('alarm','zones'),'setMode',{mode:'Disarmed'}],
  ['backup',{...without('backup','progress'),running:false},'setRunning',{running:true}],[own2,without('humidity','high'),'setLow',{low:90}],[light,without('light','color'),'setPower',{on:false}]])
  assert.throws(()=>reduce(card,state,action,args),/Invalid/)
assert.throws(()=>reduce(light,seed.light,'setPower',{on:undefined}),/Invalid on/)
// With it, a change that starts from an unknown value, or is limited by one, is refused.
for(const [card,state,action,args] of [['lock',without('lock','locked'),'setLocked',{locked:true}],['toggle',without('toggle','on'),'setPower',{on:true}],
  ['thermostat',without('thermostat','target'),'setTarget',{target:70}],['counter',without('counter','value'),'setCount',{value:0}],['slider',without('slider','value'),'setPosition',{value:50}],
    ['backup',{...without('backup','progress'),running:false},'setRunning',{running:true}],['download',{...without('download','progress'),running:false},'setRunning',{running:true}],
  ['player',{...without('player','elapsed'),playing:false},'setPlaying',{playing:true}],
  ['lock',{...seed.lock,locked:null},'setLocked',{locked:false}],['backup',{...seed.backup,progress:null},'setRunning',{running:true}],[job,without('download','running'),'setProgress',{progress:100}],
  [own2,without('humidity','high'),'setLow',{low:90}],[own2,without('humidity','low'),'setHigh',{high:10}],[light,seed.light,'setPower',{on:undefined}]])
  assert.throws(()=>reduce(card,state,action,args,gap),undefined,action)
assert.throws(()=>reduce(light,without('light','color'),'setBrightness',{brightness:900},gap))
assert.throws(()=>reduce(request,without('request','decision'),'decide',{decision:'Approved'},gap))
assert.deepEqual(reduce(light,without('light','color'),'setPower',{on:false},gap),{...without('light','color'),on:false},'a gap stays a gap')
assert.equal(reduce('download',without('download','progress'),'setRunning',{running:false},gap).running,false,'what is known to run can always be stopped')
assert.equal(reduce('alarm',without('alarm','zones'),'setMode',{mode:'Disarmed'},gap).mode,'Disarmed','the zone count limits nothing')
assert.ok(bare(lookup.alarm,without('alarm','zones'),'Medium').includes('>Disarmed</button>'))
assert.equal(reduce('thermostat',without('thermostat','mode'),'setMode',{mode:'Heat'},gap).mode,'Heat','a choice does not depend on the last one')
// The card offers nothing that reduce would refuse.
for(const [id,key,gone] of [['backup','progress',/aria-label="Resume"/],['player','elapsed',/aria-label="Resume"/],['slider','value',/segment|range/],['counter','value',/<button/],['number','value',/<input|<button/],['thermostat','target',/role="slider"|tabindex|Decrease/]])
  assert.ok(!gone.test(bare(lookup[id],{...without(id,key),...('running' in seed[id]&&{running:false}),...('playing' in seed[id]&&{playing:false})},'Medium')),id+' without '+key+' still offers a change')

// An unknown state looks neutral: no colour and no picture of any state it could have.
for(const [id,key] of [['lock','locked'],['alarm','mode'],['router','online'],['contact','open'],['motion','detected'],['battery','level'],['raid','health'],['switch','ports'],['health','api'],['camera','privacy'],
  ['light','on'],['fan','on'],['source','on'],['warmth','on'],['outlet','on'],['toggle','on'],['wifi','on'],['air','value'],['humidity','value'],['request','decision'],['queue','running'],['task','disks'],['thermostat','mode']])
  assert.match(bare(lookup[id],without(id,key),'Large').match(/--relay-accent:([^";]*)/)[1],/var\(--relay-dim\)/,id+' without '+key+' keeps its colour')
const picture=(id,state)=>bare(lookup[id],state,'Large').match(/<span class="token">(.*?)<\/span>/)[1]
for(const locked of [true,false])assert.notEqual(picture('lock',without('lock','locked')),picture('lock',{...seed.lock,locked}))
for(const [id,key] of [['alarm','mode'],['battery','level'],['task','disks']])assert.notEqual(picture(id,without(id,key)),picture(id,seed[id]),id+' keeps a picture that says all is well')
for(const c of cards)assert.match(bare(c,{},'Small').match(/--relay-accent:([^";]*)/)[1],/var\(--relay-dim\)/,c.id+' has a colour for nothing')
const shut=bare(lookup.camera,{...seed.camera,privacy:true}).match(/<span class="row">(<svg.*?<\/svg>)Privacy on/)[1]
assert.ok(!bare(lookup.camera,without('camera','privacy')).includes(shut),'a closed padlock says that privacy is on')
assert.ok(!bare(lookup.air,without('air','value')).includes('--relay-red'),'no good to high colours without a value')
// The words say it too, not only the colour.
for(const c of cards)for(const key of Object.keys(c.fields))for(const size of ['Compact','Medium']){
  const state={...without(c.id,key),...(['backup','download'].includes(c.id)&&{progress:50})}
  if(key in state)continue
  if(/--relay-accent:var\(--relay-dim\)/.test(bare(c,state,size)))assert.ok(words(bare(c,state,size)).includes('Unknown'),c.id+' '+size+' is grey without '+key+' and does not say why')
}
// An own card can reuse a layout without one of its fields. It draws what 1.3.0 drew, except for the changes listed with their reasons in tests/changed-since-1.3.0.mjs.
{
  const drawn=expected(JSON.parse(readFileSync('tests/drawn-by-1.3.0.json','utf8'))),plain=markup=>markup.replace(/<select.*?<\/select>/gs,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()
  const wrong=[]
  for(const [name,text] of Object.entries(drawn)){
    const [id,key,size]=name.split(' '),{[key]:_,...fields}=lookup[id].fields,spec={...lookup[id],id:'own',layout:id,fields}
    try{
      const out=bare(spec,without(id,key),size);if(plain(out)!==text)wrong.push(name+'\n  expected: '+text+'\n  now:   '+plain(out))
      if(out.includes('--relay-accent:var(--relay-dim)')!==neutral.includes(id+' '+key))wrong.push(name+' has the wrong colour')
      bare(spec,without(id,key),size,{readOnly:true})
    }catch(error){wrong.push(name+' '+error.message)}
  }
  assert.ok(!wrong.length,wrong.length+' of '+Object.keys(drawn).length+' differ:\n'+wrong.slice(0,12).join('\n'))
}
// Without a field the card leaves its row out, at every size. Only the value that a layout is about has to be there.
const about={power:['history'],traffic:['down'],latency:['history'],thermal:['history'],storage:['capacity'],player:['track'],download:['progress'],backup:['progress'],alarm:['mode'],cpu:['cores'],switch:['ports'],raid:['health'],
  humidity:['value'],air:['value'],scenes:['scene'],solar:['hourly'],battery:['level'],volumes:['usage'],toggle:['on'],volume:['volume'],slider:['value'],counter:['value'],number:['value'],tabs:['mode'],memory:['used','total'],
  lock:['locked'],contact:['open'],motion:['detected'],router:['online'],camera:['motion'],wifi:['on','isolated']}
const having=(id,keep)=>({...lookup[id],id:'own',layout:id,fields:Object.fromEntries(Object.entries(lookup[id].fields).filter(([key])=>keep(key)))})
const only=(id,keep)=>Object.fromEntries(Object.entries(seed[id]).filter(([key])=>keep(key)))
{
  const wrong=[]
  for(const c of cards)for(const key of Object.keys(c.fields))for(const size of sizes)for(const readOnly of [false,true])try{
    const keep=k=>k!==key,out=bare(having(c.id,keep),only(c.id,keep),size,{readOnly}),text=words(out).replace(/\s+/g,' ').trim()
    if(broken.test(out)||(!about[c.id]?.includes(key)&&/Unknown|(·|Requested by|Last change|Due|Direction|Fan|Indoor|Limit)$/.test(text)))wrong.push([c.id,key,size,readOnly?'read only':'',text].join(' '))
  }catch(error){wrong.push([c.id,key,size,error.message].join(' '))}
  assert.ok(!wrong.length,wrong.length+':\n'+wrong.slice(0,40).join('\n'))
}
// Such a card can also be used: what it has still changes, and nothing is added that it does not have.
for(const c of cards)for(const gone of Object.keys(c.fields)){
  const spec=having(c.id,k=>k!==gone),state={...only(c.id,k=>k!==gone),...(['download','backup'].includes(c.id)&&gone!=='progress'&&{progress:50})}
  for(const [key,f] of Object.entries(spec.fields))if(f.write){
    const value=f.options?f.options.find(v=>v!==state[key]):typeof f.initial==='boolean'?!state[key]:typeof f.initial==='string'?'#55ffaa':f.min
    const next=reduce(spec,state,f.write,{[key]:value});assert.equal(next[key],value,c.id+' without '+gone);assert.ok(!(gone in next))
  }
}
for(const on of [true,false])for(const size of sizes)for(const id of ['light','fan','warmth','source','outlet']){
  const text=words(bare(having(id,k=>k==='on'),{on},size,{readOnly:true})).replace(/\s+/g,' ')
  assert.ok(text.includes(on?'On':'Off')&&!text.includes('Unknown'),id+' '+size+': '+text)
}
assert.ok(!/range|swatches|shade|meter/.test(bare(having('light',k=>k==='on'),{on:true})),'a plain lamp has no dimmer and no colours')
assert.ok(!words(bare(having('lock',k=>k!=='battery'),without('lock','battery'))).includes('attery'))
// What is known to be on says so, also when its level is not known.
for(const [id,key,name] of [['light','brightness','Brightness'],['fan','speed','Speed'],['source','source','Input'],['warmth','value','Warmth'],['outlet','load','Load']])for(const size of sizes)for(const readOnly of [false,true]){
  const text=words(bare(lookup[id],{...without(id,key),on:true},size,{readOnly}))
  assert.match(text,/\bOn\b/,id+' '+size)
  if(size!=='Small')assert.ok(text.includes(name+' Unknown'),id+' '+size+': '+text)
  assert.match(words(bare(lookup[id],{...without(id,key),on:false},size,{readOnly})),/\bOff\b|\b0\b/,id+' '+size)
}
for(const size of sizes)assert.match(words(bare(thermostat,{...without('thermostat','target'),mode:'Heat'},size,{readOnly:true})),/\bHeat\b/)
assert.match(words(bare(thermostat,{...without('thermostat','target'),mode:'Heat'},'Small')),/Heat\s+Target Unknown/)
// A switch names what it does not know.
for(const [key,name] of [['channel','Channel'],['type','Type'],['location','Location']]){
  const text=words(bare(lookup.toggle,without('toggle',key),'Large',{readOnly:true}))
  assert.equal(text.split('Unknown').length,text.split(name+' Unknown').length,text)
}
// The main value that a card leaves out is said to be unknown, with the neutral look and without a picture of a state.
for(const [id,key,claims] of [['lock','locked',/Locked|Unlocked/],['contact','open',/Open|Closed/],['motion','detected',/Clear|\bMotion\b/],['router','online',/Online|Offline/]])for(const size of sizes)for(const readOnly of [false,true]){
  const out=bare(having(id,k=>k!==key),only(id,k=>k!==key),size,{readOnly}),text=words(out)
  assert.ok(text.includes('Unknown')&&!claims.test(text.replace(lookup[id].label,'')),id+' '+size+': '+text)
  assert.match(out,/--relay-accent:var\(--relay-dim\)/)
}
assert.equal(bare(having('lock',k=>k!=='locked'),{},'Small').match(/<span class="token">.*?<\/span>/)[0],bare(lookup.lock,{},'Small').match(/<span class="token">.*?<\/span>/)[0])
// A camera without a privacy field shows its picture, but never while the state says that it is private.
for(const size of ['Compact','Medium','Large']){
  const spec=having('camera',k=>k!=='privacy'),state={...only('camera',k=>k!=='privacy'),frame:'/porch.jpg'}
  assert.ok(bare(spec,state,size).includes('/porch.jpg'))
  for(const readOnly of [false,true]){const out=bare(spec,{...state,privacy:true},size,{readOnly});assert.ok(!/porch\.jpg|LIVE/.test(out)&&out.includes('Privacy on'))}
}
// The rest of the second review.
assert.ok(words(bare(lookup.volume,without('volume','muted'),'Small')).includes('Mute Unknown'))
assert.ok(bare(light,without('light','color')).includes('aria-label="Custom color, now Unknown"'))
{
  const out=bare(net,{...seed.switch,ports:[1000,0,2500,100]},'Medium',{readOnly:true})
  for(const [name,text] of [['Port 1, 1000 Mbps','1G'],['Port 2, No link','–'],['Port 3, 2500 Mbps','2.5G'],['Port 4, 100 Mbps','100']])assert.match(out,new RegExp('aria-label="'+name+'">.*?<small>'+text+'</small>'))
  assert.ok(bare(raid,seed.raid,'Medium',{readOnly:true}).includes('aria-label="Bay 3, 96% health"'))
}

// Read only: the values, and nothing to press, on every card and size.
const usable=/<(button|input|select|textarea|form|fieldset|label|a)\b|role="(switch|slider|button)"|tabindex|class="[^"]*\b(switch|segment|pick|ib|btn)\b/
for(const c of cards){
  for(const size of sizes)for(const state of [seed[c.id],{}])for(const wire of [false,true]){
    const out=bare(c,state,size,{readOnly:true,wire}).replace(/<article[^>]*>/,'')
    assert.ok(!usable.test(out),c.id+' '+size+' offers '+out.match(usable)?.[0])
    assert.ok(!broken.test(out)&&!out.includes('<div class="body"></div>'),c.id+' '+size)
  }
  // No reading gets lost with its control.
  for(const key of Object.keys(c.fields)){
    const out=words(bare(c,{...without(c.id,key),...(c.id==='backup'&&key==='running'&&{progress:50})},'Large',{readOnly:true}))
    assert.ok(out.includes('Unknown'),c.id+' read only does not show '+key+':'+out)
  }
  if(c.id!=='number')assert.ok(!words(bare(c,seed[c.id],'Large',{readOnly:true})).includes('Unknown'),c.id)
}
{
  let context,sent=0
  bare({...own,render:given=>{context=given;return{glance:'',main:''}}},seed.light,'Large',{readOnly:true,send(){sent++}})
  context.set('brightness',20)
  assert.ok(context.readOnly&&sent===0,'an own card cannot send either')
  bare({...own,render:given=>{context=given;return{glance:'',main:''}}},seed.light,'Large',{send(){sent++}})
  context.set('brightness',20)
  assert.ok(!context.readOnly&&sent===1)
}
assert.ok(bare(light,seed.light,'Medium',{readOnly:true}).includes('aria-valuetext="80 %"'))
assert.match(words(bare(raid,seed.raid,'Medium',{readOnly:true})),/Bay\s+3\s+96% health · 38°C/,'the weakest drive, as nobody can pick one')

// The age of a reading: on every size, once, in the words of the app. Nothing here reads a clock.
{
  const real=Date.now,times=(text,part)=>text.split(part).length-1
  Date.now=()=>{throw Error('the library read the clock')}
  try{
    for(const c of cards)for(const size of sizes){
      const out=bare(c,seed[c.id],size,{readOnly:true,reading:{at:'5 min ago',status:'stale',note:'Hub offline'},details:{label:'Details',open(){}}})
      assert.equal(times(out,'Out of date · 5 min ago · Hub offline'),1,c.id+' '+size)
      assert.equal(times(out,'5 min ago'),1,c.id+' '+size+' says it twice')
      assert.equal(times(out,'<button'),1,c.id+' '+size)
      assert.ok(out.includes('<button type="button" class="more" aria-label="Details, '+c.label+'">'))
      assert.ok(!/aria-live|role="(status|alert)"/.test(out),'a live region would repeat it on every refresh')
    }
  }finally{Date.now=real}
  const said=reading=>words(bare(light,seed.light,'Small',{reading})).split('80%')[1].trim()
  assert.equal(said({status:'current',at:'just now'}),'Checked just now')
  assert.equal(said({status:'current'}),'Current')
  assert.equal(said({status:'stale'}),'Out of date')
  assert.equal(said({status:'unknown',note:'Last check failed'}),'Unconfirmed · Last check failed')
  assert.equal(said({at:'today'}),'Unconfirmed · today','without a status nothing is called current')
}
assert.ok(!/class="[^"]*(foot|fill)/.test(bare(light,seed.light)),'nothing new without the new props')
assert.ok(bare(light,seed.light,'Large',{fill:true}).includes(' fill"'))
assert.ok(bare(lookup.camera,seed.camera,'Medium',{readOnly:true,inspect(){},details:{label:'More',open(){}}}).includes('Inspect camera'))

// Plain HTTP on a home address has no crypto.randomUUID. An ID is still random, or nothing is sent.
{
  const real=globalThis.crypto,use=value=>Object.defineProperty(globalThis,'crypto',{value,configurable:true,writable:true})
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  try{
    assert.match(requestId(),uuid)
    use({getRandomValues:array=>real.getRandomValues(array)})
    const made=Array.from({length:200},requestId)
    assert.ok(made.every(id=>uuid.test(id))&&new Set(made).size===200)
    for(const none of [undefined,{}]){use(none);assert.throws(requestId,/no safe random numbers.*Nothing was sent/)}
  }finally{use(real)}
}

// Styles stay inside .relay and use only their own tokens.
const css=readFileSync('dist/lib/styles.css','utf8')
const rules=css.replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^}]*\})*\}/g,'').replace(/@(?:media|container)[^{]+\{/g,'')
for(const [,sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g))assert.ok(sel.includes('.relay'),'unscoped rule: '+sel)
for(const [name] of css.matchAll(/--[a-zA-Z][\w-]*/g))assert.ok(name.startsWith('--relay-'),'unprefixed token '+name)
for(const [,name] of css.matchAll(/@keyframes ([\w-]+)/g))assert.ok(name.startsWith('relay-'))
const code=readdirSync('dist/lib').filter(f=>f.endsWith('.js')).map(f=>readFileSync('dist/lib/'+f,'utf8')).join('\n')
assert.ok(!/Math\.random/.test(code),'Math.random in the library')
assert.ok(!/PinVault|demo:porch'|data:image|setInterval\(\(\)=>\{\s*const p/.test(code),'demo code in the library')
// Server code stays apart: none of it in the browser files, and no React, Node or framework in the plain server entry.
assert.ok(!/PBKDF2|relay-pin|better-auth|createPins/.test(code),'server code in the browser files')
const graph=file=>{
  const source=readFileSync(file,'utf8')
  return source+[...source.matchAll(/from\s*"(\.[^"]+)"/g)].map(([,next])=>graph(join(dirname(file),next))).join('')
}
for(const name of ['index','testing'])assert.ok(!/from\s*"[^.]|import\(|require\(|process\.|Buffer\b/.test(graph('dist/lib/server/'+name+'.js')),name+' needs something from outside')
console.log('Library checks passed: server rendering, flexible lists, own cards, scoped styles, safe PIN address. '+Math.round(code.length/1024)+' KB of code, '+Math.round(css.length/1024)+' KB of styles.')
