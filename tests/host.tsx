// A stand-in host app. It has its own tokens and tag styles with the same names Relay once used.
import {createRoot} from 'react-dom/client'
import {Component,useState,type ReactNode} from 'react'
import {RelayRoot,HubCard,ConnectedCard,PinHost,HttpGatewayAccess,gatewayPrompt,requestPin,enrollPin,cards,lookup,seed,reduce,type GatewayAccess,type Size,type State,type Spec} from '@kryptobaseddev/relay-ui'
import {MemoryTransport} from '@kryptobaseddev/relay-ui/testing'
const query=new URLSearchParams(location.search),size=(query.get('size')??'Medium') as Size
const sent:unknown[]=[]
Object.assign(window,{sent,requestPin,enrollPin,lockSeed:seed.lock,log:[] as string[]})
const drives:Spec={...lookup.raid,id:'big-nas',layout:'raid',label:'Big NAS'}
const cores:Spec={...lookup.cpu,id:'cores',layout:'cpu',label:'Big server'}
const porch:Spec={...lookup.camera,id:'porch',label:'Porch',render:({state})=>({glance:'',main:<p>SECRET {String(state.resolution)}</p>})}
const level:Spec={...lookup.slider,id:'level',label:'Level',fields:{value:{initial:50,help:'Level',min:0,max:100,step:1,write:'setValue'}},
  render:({state,set})=>({glance:'',main:<input aria-label="Level" type="range" value={Number(state.value)} onChange={e=>set('value',Number(e.target.value))}/>})}
const lamp:Spec={...lookup.light,id:'lamp',layout:'light',label:'Lamp'}
const specs:Record<string,Spec>={lamp,safe:lamp,front:{...lookup.lock,label:'Front door'},back:{...lookup.lock,label:'Back door'},slow:{...lookup.lock,label:'Slow door'},porch,level,'big-nas':drives,cores}
const states:Record<string,State>={lamp:{...seed.light,on:false,brightness:0},safe:seed.light,front:seed.lock,back:seed.lock,slow:seed.lock,porch:seed.camera,level:{value:50},'big-nas':{...seed.raid,health:Array(12).fill(97),temps:Array(12).fill(33)},cores:{...seed.cpu,cores:Array(64).fill(20)}}
class Bus extends MemoryTransport{
  override async send(...a:Parameters<MemoryTransport['send']>){sent.push([a[0],a[1].args]);return super.send(...a)}
  override subscribe(...a:Parameters<MemoryTransport['subscribe']>){(window as any).log.push('subscribe '+a[0]);return super.subscribe(...a)}
}
const bus=new Bus(states,(id,s,a,x)=>reduce(specs[id],s,a,x))
const sam={id:'1',name:'Sam',length:4 as const}
const verify=async(_:string,pin:string)=>pin==='2580'?{ok:true,message:'',remaining:3,lockedUntil:0}:{ok:false,message:'',remaining:2,lockedUntil:0}
const access:GatewayAccess={
  async send(id,command,signal){return await requestPin({title:'locked' in command.args?command.args.locked?'Lock door':'Unlock door':'Change lamp',subject:specs[id].label,signal,profiles:[sam],verify})?bus.send(id,command,signal):null},
  async openView(id,signal){return await requestPin({title:'Open view',subject:specs[id].label,signal,profiles:[sam],verify})?bus.read(id,signal):null}
}
// The real client against a server that the test controls.
const http=new HttpGatewayAccess('https://hub.test/api',gatewayPrompt(()=>[sam],()=>'Unlock slow door'))
function Try({spec}:{spec:Spec}){
  const [state,set]=useState<State>(seed[spec.id]),[error,fail]=useState('')
  if(spec.id==='lock')Object.assign(window,{setLock:(locked:boolean)=>set(old=>({...old,locked}))})
  return <div data-cell={spec.id} data-error={error}><HubCard inspect={spec.id==='camera'?()=>{}:undefined} spec={spec} size={size} state={state} send={(a,x)=>{try{set(reduce(spec,state,a,x))}catch(e){fail(String(e))}}}/></div>
}
// Every card with the additions of 1.4, chosen in the address.
const ages=[{status:'current',at:'5 min ago'},{status:'stale',at:'3 days ago'},{status:'unknown',at:'3 days ago',note:'Last check failed'}] as const
const opened:string[]=[]
Object.assign(window,{opened})
function Board(){return <RelayRoot theme={query.get('theme')==='light'?'light':'dark'}><div id="grid" style={query.has('width')?{gridTemplateColumns:`repeat(auto-fill,${query.get('width')}px)`}:undefined}>
  {cards.map(c=><div key={c.id} data-cell={c.id}><HubCard spec={c} size={size} state={query.has('missing')?{}:seed[c.id]} readOnly={query.has('readonly')} send={(a,x)=>{sent.push([c.id,x])}}
    {...query.has('foot')&&{reading:ages[cards.indexOf(c)%3],details:{label:'Details',open:()=>opened.push(c.id)}}} fill={query.has('fill')}/></div>)}
</div></RelayRoot>}
// Connected cards with the additions of 1.4.
const pushy:Spec={...lookup.toggle,id:'pushy',label:'Own',render:({set,state,readOnly})=>({glance:'',main:<button type="button" onClick={()=>set('on',!state.on)}>{readOnly?'Read only':'Push'}</button>})}
const wired:Record<string,Spec>={gap:{...lookup.light,id:'gap',layout:'light',label:'Gap'},pushy,draft:lamp,lost:{...lookup.slider,id:'lost',layout:'slider',label:'Lost'},tall:lookup.power}
const line=new Bus({gap:{on:true},pushy:seed.toggle,draft:seed.light,lost:seed.slider,tall:seed.power},(id,s,a,x)=>reduce(wired[id],s,a,x,{partial:true}))
// An own card that keeps `set` from an earlier drawing, a dial without a target, and a view that opens without a keypad.
const kept:Spec={...pushy,id:'kept',render:({set})=>{(window as any).keep??=set;return{glance:'',main:null}}}
const {target:_,...noTarget}=seed.thermostat
const open:GatewayAccess={openView:async()=>({revision:1,at:new Date().toISOString(),state:seed.camera}),send:async()=>null}
const cut=Object.assign(Object.create(line) as Bus,{subscribe(id:string,data:Parameters<Bus['subscribe']>[1],fail?:Parameters<Bus['subscribe']>[2]){const stop=line.subscribe(id,data,fail);const timer=setTimeout(()=>fail?.(new Error('The line went dead.')),50);return()=>{clearTimeout(timer);stop()}}})
function Wired(){
  const [frozen,freeze]=useState(false);Object.assign(window,{freeze:()=>freeze(true)})
  const details={label:'Details',open:()=>opened.push('lost')},reading={status:'current',at:'just now'} as const
  return <RelayRoot><div id="grid">
    {['gap','pushy','draft'].map(id=><div key={id} data-door={id}><ConnectedCard spec={wired[id]} entityId={id} transport={line} size={size} readOnly={id==='pushy'||frozen}/></div>)}
    <div data-door="lost"><ConnectedCard spec={wired.lost} entityId="lost" transport={cut} size={size} reading={reading} details={details}/></div>
    <div data-door="tall" style={{height:480}}><ConnectedCard spec={wired.tall} entityId="tall" transport={line} size={size} fill reading={reading}/></div>
    <div data-door="plain" style={{height:480}}><HubCard spec={lookup.camera} state={seed.camera} size={size} send={()=>{}} fill/></div>
    <div data-door="kept"><HubCard spec={kept} state={seed.toggle} size={size} send={(a,x)=>{sent.push(['kept',x])}} readOnly={frozen}/></div>
    <div data-door="dial"><HubCard spec={lookup.thermostat} state={noTarget} size={size} send={(a,x)=>{sent.push(['dial',x])}}/></div>
    <div data-door="vault"><ConnectedCard spec={lookup.camera} entityId="vault" transport={line} access={open} secure size={size} details={{label:'Details',open:()=>opened.push('vault')}}/></div>
    <div data-door="low" style={{height:20}}><HubCard spec={lookup.power} state={seed.power} size={size} send={()=>{}} fill/></div>
  </div></RelayRoot>
}
// Every layout without one of its fields, connected, each on its own so that one crash does not hide the others.
class Alone extends Component<{children:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return{failed:true}}render(){return this.state.failed?'CRASH':this.props.children}}
const fewer=cards.flatMap(c=>Object.keys(c.fields).map(key=>{
  const drop=<T,>(all:Record<string,T>)=>Object.fromEntries(Object.entries(all).filter(([k])=>k!==key))
  return {name:c.id+' '+key,spec:{...c,layout:c.id,fields:drop(c.fields)} as Spec,state:drop(seed[c.id]) as State}
}))
const some=new MemoryTransport(Object.fromEntries(fewer.map(({name,state})=>[name,state])),(_,s)=>s)
function Fewer(){return <RelayRoot>{fewer.map(({name,spec})=><div key={name} data-fewer={name}><Alone><ConnectedCard spec={spec} entityId={name} transport={some} size={size}/></Alone></div>)}</RelayRoot>}
function App(){return <>
  <h1 id="host-h1">Host title</h1><button id="host-button">Host button</button><small id="host-small">Host note</small>
  <RelayRoot theme={query.get('theme')==='light'?'light':'dark'}><div id="grid">
    {(['front','back','slow','porch'] as const).map(id=><div key={id} data-door={id}><ConnectedCard spec={specs[id]} entityId={id} transport={bus} access={id==='slow'?http:access} secure size={size}/></div>)}
    {['lamp','level','big-nas','cores'].map(id=><div key={id} data-door={id}><ConnectedCard spec={specs[id]} entityId={id} transport={bus} size={size}/></div>)}
    <div data-door="safe"><ConnectedCard spec={lamp} entityId="safe" transport={bus} access={access} secure size={size}/></div>
    {cards.map(c=><Try key={c.id} spec={c}/>)}
  </div></RelayRoot>
  {/* Outside RelayRoot on purpose: the keypad must still look right. */}
  <PinHost theme={query.get('theme')==='light'?'light':'dark'}/></>}
createRoot(document.getElementById('root')!).render(query.has('board')?<Board/>:query.has('fewer')?<Fewer/>:query.has('wired')?<Wired/>:<App/>)
