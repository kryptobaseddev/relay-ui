import {useState, useEffect, useRef, type CSSProperties, type ReactNode} from 'react'
import {Icon} from './Icon'
import {Dial,Line,Bars,Blank,grouped,Pill,Meter,round,avg,end,sum,say,missing} from './Visuals'
import {canSet,layoutOf,nextStep,quality,type Field,type Spec,type Size} from './catalog'
import type {State} from './transport'

const minutes=(t:number)=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const palette=['#ffbd60','#ffe7b5','#fcfcf5','#89c6ff','#b299ff','#ff92ad']
const modes:Record<string,string>={Cool:'snow',Heat:'fire',Auto:'fan',Off:'power'}
/** The main values of a card. Without them its icon and colour would claim something. With a question mark, a card may leave the field out. */
const states:Record<string,string[]>={
 lock:['locked'],alarm:['mode'],router:['online'],contact:['open'],motion:['detected'],battery:['level'],raid:['health'],switch:['ports'],camera:['privacy?'],
 light:['on?'],fan:['on?'],source:['on?'],warmth:['on?'],outlet:['on?'],toggle:['on'],wifi:['on'],air:['value'],humidity:['value','low?','high?'],request:['decision?'],
 queue:['running?'],download:['running?','progress'],backup:['running?','progress'],thermostat:['mode?'],tabs:['mode'],scenes:['scene'],
 player:['track','playing?'],volume:['volume','muted?'],slider:['value'],counter:['value'],number:['value'],logs:['first?'],
 power:['history'],latency:['history'],thermal:['history'],traffic:['down','up?'],solar:['hourly'],cpu:['cores'],
 storage:['media?','backups?','other?','capacity'],volumes:['usage'],memory:['used','total']
}
const css=(v:Record<string,string|number>)=>v as CSSProperties
function Numeric({value,send,min,max,step,unit,label}:{value:number;send:(n:number)=>void;min?:number;max?:number;step?:number;unit?:string;label:string}){
 const [draft,set]=useState(String(value))
 useEffect(()=>set(String(value)),[value])
 return <form className="numeric row" onSubmit={e=>{e.preventDefault();send(+draft)}}><input type="number" min={min} max={max} step={step} required aria-label={label} value={draft} onChange={e=>set(e.target.value)}/><small>{unit}</small><button type="submit" className="btn">Apply</button></form>
}
export type CardProps={spec:Spec;size:Size;pinGuarded?:boolean;state:State;send:(action:string,args:State)=>void;wire?:boolean;inspect?:()=>void;
 /** Image addresses by track, request title or camera frame. Anything missing shows an icon. */
 artwork?:Record<string,string>
 /** Draw values only. Nothing can be pressed, and no command leaves the card. */
 readOnly?:boolean
 /** How old the values are. Shown on every size. */
 reading?:Reading
 /** One labelled control that opens more about this card, also when it is read only. */
 details?:{label:string;open:()=>void}
 /** Grow to the height of the container, and never below the height of the size. */
 fill?:boolean}
/** `at` is text for people, such as "5 min ago" or "14:05". The library reads no clock, so a server and a browser draw the same. */
export type Reading={at?:string;status:'current'|'stale'|'unknown';note?:string}
const age=({at,status,note}:Reading)=>[...(status==='current'?[at?'Checked '+at:'Current']:[status==='stale'?'Out of date':'Unconfirmed',at]),note].filter(Boolean).join(' · ')
export function HubCard({spec:c,size,state,send,wire,inspect,pinGuarded,artwork,readOnly=false,reading,details,fill,paused}:CardProps&{/** Set by ConnectedCard: the controls rest, the details stay open to all. */paused?:boolean}){
 // Only what is known. A field that is absent here is unknown, and every line below has to say so.
 const s:State=Object.fromEntries(Object.entries(state).filter(([,v])=>!missing(v)))
 const [chosen,setRange]=useState(24),range=readOnly?24:chosen
 const [slot,setSlot]=useState(0)
 const [confirm,ask]=useState<State|null>(null)
 useEffect(()=>ask(null),[s.locked,s.mode,c.id,readOnly]) // A confirmation belongs to the state it was asked for.
 const id=layoutOf(c),small=size==='Small',compact=size==='Compact',large=size==='Large',full=!small&&!compact
 const known=(k:string)=>s[k]!==undefined
 // A field that the card does not have is not unknown. An own card can leave one out of a layout.
 const has=(k:string)=>Object.hasOwn(c.fields,k),gap=(k:string)=>has(k)&&!known(k)
 const n=(k:string)=>known(k)?Number(s[k]):NaN,str=(k:string)=>has(k)||known(k)?say(s[k]):'',arr=(k:string)=>(s[k]??[]) as number[]
 const is=(k:string,yes:string,no:string)=>known(k)||(k==='running'&&!has(k))?(s[k]?yes:no):'Unknown'
 const tell=(k:string,name:string,text:string)=>gap(k)?name+' Unknown':known(k)||!text.includes('undefined')?text:''
 // The latest value, for an own card that kept `set` from an earlier drawing.
 const closed=useRef(readOnly);closed.current=readOnly
 // A card offers a change only when enough is known for it. An own card decides that itself.
 const live=(k:string,v?:State[string])=>!readOnly&&canSet(c,s,k,v)
 const set=(k:string,v:State[string])=>{if(!closed.current&&(c.render||canSet(c,s,k,v)))send(c.fields[k].write!,{[k]:v})}
 // A card whose state is unknown takes no colour that could mean one.
 const told=states[id],unsure=!c.render&&(told??(['task','health'].includes(id)?Object.keys(c.fields).filter(k=>typeof c.fields[k].initial==='boolean'):[])).some(k=>k.endsWith('?')?gap(k.slice(0,-1)):!known(k))
 const accent=unsure?'var(--relay-dim)':id==='light'&&s.on&&known('color')?str('color'):id==='thermostat'&&s.mode==='Heat'?'#ff9b66':c.accent
 const btn=(icon:string,label:string,act:()=>void,cls='',disabled=false)=><button type="button" className={'ib '+cls} aria-label={label} title={label} onClick={act} disabled={disabled}><Icon name={icon} size={20}/></button>
 // A switch states the opposite of now, so it needs to know what now is.
 const sw=(k='on')=>live(k,!s[k])&&<button type="button" className="switch" role="switch" aria-checked={!!s[k]} aria-label={c.label+' '+c.fields[k].help} onClick={()=>set(k,!s[k])}><i/></button>
 const metric=(v:ReactNode,unit?:string)=><div className="metric"><strong>{missing(v)?'Unknown':v}</strong>{unit&&!missing(v)&&v!=='Unknown'&&<span>{unit}</span>}</div>
 const slide=(k:string,kind='')=>{
 if(!has(k))return null
 const f=c.fields[k],value=n(k)
 const part=(value-(f.min??0))/((f.max??100)-(f.min??0))*100,text=value+' '+(f.unit??'')
 if(!live(k))return kind==='tempRange'&&known(k)?<div className="band tempRange" role="img" aria-label={f.help+': '+text}><i style={{left:part+'%'}}/></div>:<Meter value={part} label={f.help} text={text}/>
 return <input className={'range '+kind} type="range" aria-label={f.help} aria-valuetext={text} min={f.min} max={f.max} step={f.step} value={value} onChange={e=>set(k,+e.target.value)} style={css({'--relay-pct':part+'%'})}/>
 }
 const seg=(k:string,secure=false)=>live(k)&&<div className="segment" aria-label={c.fields[k].help}>{c.fields[k].options?.map(v=><button type="button" key={v} aria-pressed={v===s[k]} onClick={()=>secure&&!pinGuarded?ask({[k]:v}):set(k,v)} disabled={secure&&v===s[k]}>{v}</button>)}</div>
 const detail=(a:ReactNode,b:ReactNode)=>(a||b)&&<div className="spread details"><small>{a}</small><small>{b}</small></div>
 const pick=(k:string,icon?:string)=>!has(k)?null:readOnly?!small&&<Pill text={str(k)} icon={icon}/>:<label className="pick">{icon&&<Icon name={icon} size={15}/>}<select value={known(k)?str(k):''} onChange={e=>set(k,e.target.value)} aria-label={c.fields[k].help}>{!known(k)&&<option value="" disabled>Unknown</option>}{c.fields[k].options?.map(v=><option key={v}>{v}</option>)}</select><Icon name="chevron" size={14}/></label>
 const stepper=(k:string,child:ReactNode)=>!live(k)?<div className="spread stepper">{child}</div>:<div className="spread stepper">{btn('minus','Decrease '+c.fields[k].help,()=>set(k,nextStep(c.fields[k],n(k),-1)),'round',nextStep(c.fields[k],n(k),-1)>=n(k))}{child}{btn('plus','Increase '+c.fields[k].help,()=>set(k,nextStep(c.fields[k],n(k),1)),'round',nextStep(c.fields[k],n(k),1)<=n(k))}</div>
 const transport=(k:string)=>live(k,!s[k])&&(btn(s[k]?'pause':'play',s[k]?'Pause':'Resume',()=>set(k,!s[k]),'round'))
 const art=(key:string,icon:string)=>artwork&&Object.hasOwn(artwork,key)?<img alt="" src={artwork[key]}/>:<span className="art"><Icon name={icon} size={24}/></span>
 const toggleState=has('on')?is('on','On','Off'):''
 // What is known to be on says so, also when its level is not known or not there.
 const power=(k:string,name:string,text:string)=>has('on')&&!s.on?metric(toggleState):known(k)?metric(text):s.on?metric('On',gap(k)&&!small?name+' Unknown':undefined):metric('Unknown')
 let main:ReactNode,glance:ReactNode,extra:ReactNode,top:ReactNode,icon=c.icon
 const list=(rows:ReactNode[])=> <div className="rows">{rows.map((r,i)=><div className="row" key={i}>{r}</div>)}</div>
 const lamp=(v:number,isSwitch:boolean)=><i style={{background:v?(isSwitch?(v>=1000?'var(--relay-green)':'var(--relay-gold)'):(v>=90?'var(--relay-green)':'var(--relay-gold)')):'var(--relay-faint)'}}/>
 const ports=(values:number[],isSwitch=false)=>{
 const name=(v:number,i:number)=>isSwitch?'Port '+(i+1)+', '+(v?v+' Mbps':'No link'):'Bay '+(i+1)+', '+v+'% health'
 const short=(v:number)=>!isSwitch?v+'%':!v?'–':v>=1000?round(v/1000)+'G':v
 return <div className={'ports '+(isSwitch?'ether':'')+(values.length>8?' many':'')}>{values.map((v,i)=>readOnly?<span key={i} role="img" aria-label={name(v,i)}>{lamp(v,isSwitch)}{i+1}<small>{short(v)}</small></span>:<button type="button" key={i} aria-label={(isSwitch?'Port ':'Bay ')+(i+1)} aria-pressed={i===Math.min(slot,values.length-1)} onClick={()=>setSlot(i)}>{lamp(v,isSwitch)}{i+1}</button>)}</div>
 }
 if(c.render)({glance,main,top,extra}=c.render({spec:c,size,state,set,readOnly}))
 else switch(id){
 case 'thermostat': {
   glance=known('target')?metric(say(n('target'),'°'),gap('mode')?'Mode Unknown':str('mode')):metric(str('mode')||'Unknown',gap('target')&&known('mode')?'Target Unknown':undefined)
   top=pick('mode',modes[str('mode')])
   main=stepper('target',!has('target')||(compact&&!known('target'))?glance:compact?metric(say(n('target'),'°')):<Dial onSet={!live('target')?undefined:value=>set('target',value)} target={n('target')} current={has('current')?n('current'):undefined} off={s.mode==='Off'} min={c.fields.target.min} max={c.fields.target.max} step={c.fields.target.step} unit={c.fields.target.unit}/>)
   extra=(has('current')||has('fan'))&&<div className="spread details">{has('current')&&<small>Indoor {say(s.current,c.fields.current.unit)}</small>}{has('fan')&&<div className="row"><small>Fan</small>{pick('fan','fan')}</div>}</div>
   break
 }
 case 'light':{
   const level=has('on')&&!s.on?toggleState:known('brightness')?n('brightness')+'%':s.on?'On':'Unknown'
   top=sw()
   glance=metric(level)
   main=<div className={'lightBody '+(s.on===false?'dimmed':'')}>
    {(full||!has('brightness'))&&metric(level,has('brightness')?tell('brightness','Brightness','Brightness'):undefined)}
    {has('brightness')&&<div className="row lightbar"><Icon name="sun" size={17}/>{slide('brightness','bright')}<Icon name="sun" size={24}/></div>}
    {compact?has('brightness')&&<small>{has('on')&&!s.on?toggleState:known('brightness')?n('brightness')+'% brightness':(s.on?'On · ':'')+'Brightness Unknown'}</small>:!has('color')?null:readOnly?<div className="row shade"><i style={{background:known('color')?str('color'):undefined}}/><small>Color</small><span>{known('color')?str('color').toUpperCase():'Unknown'}</span></div>:<div className="spread swatches">{palette.map((v,i)=><button type="button" key={v} aria-label={['Amber','Warm white','Daylight','Blue','Lavender','Rose'][i]} style={{background:v}} aria-pressed={v===s.color} onClick={()=>set('color',v)}/>)}<label className="rainbow"><input type="color" aria-label={known('color')?'Custom color':'Custom color, now Unknown'} value={known('color')?str('color'):'#000000'} onChange={e=>set('color',e.target.value)}/></label></div>}
   </div>
   extra=readOnly?detail(has('on')&&'Power · '+toggleState,has('brightness')&&'Stored level '+say(n('brightness'),'%')):has('color')&&detail('Selected color',known('color')?str('color').toUpperCase():'Unknown')
   break
 }
 case 'power':case 'traffic':case 'latency':case 'thermal':{
   const traffic=id==='traffic',v=arr(traffic?'down':'history'),up=traffic&&has('up')?arr('up'):undefined
   const unit=c.fields[traffic?'down':'history']?.unit??''
   top=!small&&(readOnly?<small>24 hours</small>:<label className="pick period"><select aria-label="Chart period" value={range} onChange={e=>setRange(+e.target.value)}>{[24,12,4].map(v=><option key={v} value={v}>{v}h</option>)}</select><Icon name="chevron" size={14}/></label>)
   glance=metric(end(v),unit)
   main=<><div className="row hero">{traffic?<div className="row duplex"><Icon name="arrowDown" size={18}/>{metric(end(v),up?undefined:unit)}{up&&<><Icon name="arrowUp" size={18}/>{metric(end(up),unit)}</>}</div>:glance}
   {full&&id==='power'&&gap('change')&&<small>Change Unknown</small>}
   {full&&id==='power'&&known('change')&&<span className={'trend '+(n('change')>0?'warn':'')} title="Change vs. previous 24 hours"><Icon name={n('change')>0?'arrowUp':'arrowDown'} size={15}/>{Math.abs(n('change'))}%</span>}
   {full&&id==='thermal'&&has('limit')&&<small className={end(v)>=n('limit')?'warn':''}>Limit {say(s.limit,'°')}</small>}</div>
   <Line values={v} second={up} range={range} unit={unit} compact={compact}/></>
   const slice=v.slice(-Math.max(3,Math.ceil(v.length*range/24)))
   extra=id==='latency'?detail(tell('jitter','Jitter','Jitter '+s.jitter+' ms'),tell('loss','Loss','Loss '+s.loss+'%')):detail('Peak '+say(Math.max(...slice),' '+unit),traffic?up&&'Peak up '+say(Math.max(...up.slice(-slice.length)),' Mbps'):id==='thermal'?'Min '+say(Math.min(...slice),' °C'):'Mean '+say(avg(slice),' kW'))
   break
 }
 case 'camera':{
   const open=s.privacy===false||(!has('privacy')&&!known('privacy')) // Unknown privacy hides the picture too.
   const picture=known('frame')?artwork?.[str('frame')]??(str('frame').startsWith('/')?str('frame'):undefined):undefined
   glance=<small>{tell('privacy','Privacy',s.privacy?'Private':'Camera on')}</small>
   top=sw('privacy')
   main=<div className={'feed '+(open?'':'shut')}>
    {open&&!wire&&(picture?<img src={picture} alt={c.label+' camera view'}/>:<span className="placeholder">{gap('frame')?'Picture Unknown':'No picture'}</span>)}
    {open&&wire&&<span className="placeholder">Camera frame</span>}
    {!open?<span className="row"><Icon name={known('privacy')?'lock':'more'}/>{tell('privacy','Privacy','Privacy on')}</span>:(picture||wire)&&<span className="live"><i/> LIVE</span>}
    <div className="spread feedFoot"><strong className="row"><Icon name="camera"/>{c.label}</strong><div className="row">{live('privacy')&&btn(s.privacy?'unlock':'lock',s.privacy?'Show camera':'Enable privacy',()=>set('privacy',!s.privacy))}{inspect&&btn('expand','Inspect camera',inspect)}</div></div></div>
   extra=detail(str('resolution'),known('motion')?(s.motion?'Motion detected':'No motion'):'Motion Unknown')
   break
 }
 case 'storage':{
   const kinds=['media','backups','other'].map((k,i)=>({k,i})).filter(({k})=>has(k)),parts=kinds.map(({k})=>n(k)),used=parts.length?round(sum(parts)):NaN,total=n('capacity'),p=round(used/total*100)
   const colors=[c.accent,'#64b5fa','#f7bb69','var(--relay-track)']
   glance=<div className="metric"><strong>{say(used)}</strong>{!(missing(used)&&missing(total))&&<span>/ {say(total,' TB')}</span>}</div>
   top=!small&&<small>{missing(p)?'Usage Unknown':Math.round(p)+'% used'}</small>
   main=<>{glance}{missing(p)?<Blank name="Used space" kind="allocation"/>:<div className="allocation" aria-label={p+'% used'}>{parts.map((v,i)=><i key={i} style={{width:v/total*100+'%',background:colors[kinds[i].i]}}/>)}</div>}
   {full&&<div className="legend">{[...kinds.map(({k,i})=>[n(k),i]),[round(total-used),3]].map(([v,i])=><div key={i} className="row"><i style={{background:colors[i]}}/><small>{['Media','Backups','Other','Free'][i]}</small><span>{say(v,' TB')}</span></div>)}</div>}</>
   extra=detail(missing(total-used)?'Free space Unknown':round(total-used)+' TB available',missing(p)?'Usage Unknown':p+'% utilized')
   break
 }
 case 'player':{
   const tracks=c.fields.track?.options??[],at=tracks.indexOf(str('track')),change=(by:number)=>()=>{if(tracks.length>1)set('track',tracks[(at+by+tracks.length)%tracks.length])}
   glance=<strong>{str('track')}</strong>
   top=small?(readOnly?known('playing')&&<small>{is('playing','Playing','Paused')}</small>:transport('playing')):has('zone')&&<div className="row speaker"><Icon name="volume" size={15}/>{str('zone')}</div>
   main=<><div className="row album">{art(str('track'),'music')}<div><strong>{str('track')}</strong><small>{c.fields.track?.labels?.[at]}{gap('playing')&&' Playback Unknown'}{readOnly&&compact&&known('playing')&&' · '+is('playing','Playing','Paused')}</small></div>
   {compact&&transport('playing')}</div>
   {full&&<>{has('elapsed')&&<div className="row seek"><small>{known('elapsed')?minutes(n('elapsed')):'Unknown'}</small>{slide('elapsed','thin')}<small>{minutes(c.fields.elapsed.max!)}</small></div>}
   {readOnly?has('playing')&&<small className="playback">{is('playing','Playing','Paused')}</small>:<div className="row playback">{btn('prev','Previous track',change(-1),'',!known('track'))}{transport('playing')}{btn('next','Next track',change(1),'',!known('track'))}</div>}</>}</>
   extra=has('volume')&&<div className="row details"><Icon name="volume" size={18}/>{slide('volume')}<small>{say(s.volume,'%')}</small></div>
   break
 }
 case 'request':{
   glance=<strong>{str('decision')}</strong>
   top=!small&&has('decision')&&<Pill text={str('decision')}/>
   main=<>{full&&<div className="row album">{art(str('item'),'inbox')}<div><strong>{str('item')}</strong>{has('by')&&<small>Requested by {str('by')}</small>}</div></div>}
    {compact&&<strong>{str('item')}</strong>}
    {s.decision==='Pending'&&!readOnly?<div className="row decisions"><button type="button" className="btn" aria-label={'Deny, '+str('item')} onClick={()=>set('decision','Denied')}><Icon name="close" size={17}/>Deny</button><button type="button" className="btn good" aria-label={'Approve, '+str('item')} onClick={()=>set('decision','Approved')}><Icon name="check" size={17}/>Approve</button></div>:has('decision')&&<small>{tell('decision','Decision','Request '+str('decision').toLowerCase())}</small>}</>
   extra=detail(str('ref'),str('format'))
   break
 }
 case 'download':case 'backup':{
   const backup=id==='backup',done=n('progress')===100,status=done?'Complete':known('progress')?is('running','Running','Paused'):is('running','Running','Not running')
   const sec=(100-n('progress'))/100*n('total')*1000/n('rate'),left=!has('rate')||!has('total')?'':missing(sec)?'Time left Unknown':Math.floor(sec/60)+' min '+Math.floor(sec%60)+' sec left'
   glance=metric(n('progress'),'%')
   top=done&&live('running')?btn('refresh','Run again',()=>set('running',true),'round'):transport('running')
   main=<>{full&&<strong className="truncate">{str(backup?'destination':'file')}</strong>}<div className="spread">{glance}<small>{s.running&&!backup&&has('rate')?tell('rate','Rate',s.rate+' MB/s'):status}</small></div><Meter value={n('progress')}/>
    {full&&<small>{backup?has('scope')&&'Backup · '+str('scope'):done?'Ready':s.running?left:gap('running')?'Transfer Unknown':'Transfer paused'}</small>}</>
   extra=backup?detail(str('schedule'),str('destination')):detail(!has('total')?'':missing(n('total')*n('progress'))?'Received Unknown':round(n('total')*n('progress')/100)+' GB received',tell('total','Size',s.total+' GB total'))
   break
 }
 case 'alarm':case 'lock':{
   const lock=id==='lock',mode=lock?is('locked','Locked','Unlocked'):!known('mode')?'Unknown':s.mode==='Disarmed'?'Disarmed':'Armed · '+s.mode
   icon=lock&&!s.locked?'unlock':icon
   glance=metric(mode)
   main=confirm&&live(lock?'locked':'mode')?<><strong>{lock?(confirm.locked?'Lock door?':'Unlock door?'):'Set mode to '+confirm.mode+'?'}</strong><div className="row decisions"><button type="button" className="btn" onClick={()=>ask(null)}>Cancel</button><button type="button" className="btn primary" onClick={()=>{set(lock?'locked':'mode',Object.values(confirm)[0]);ask(null)}}>Confirm</button></div></>:<>{glance}{full&&<small>{lock?tell('battery','Battery',s.battery+'% battery'):tell('zones','Zones',s.zones+' zones monitored')}</small>}{lock?live('locked')&&<button type="button" className="btn" aria-label={(s.locked?'Unlock':'Lock')+' door, '+c.label} onClick={()=>pinGuarded?set('locked',!s.locked):ask({locked:!s.locked})}>{s.locked?'Unlock':'Lock'} door</button>:seg('mode',true)}</>
   extra=detail(str('area'),lock?tell('battery','Battery',s.battery+'% battery'):tell('zones','Zones',s.zones+' zones'))
   break
 }
 case 'cpu':case 'solar':{
   const solar=id==='solar',v=arr(solar?'hourly':'cores')
   glance=metric(solar?(v.length?round(sum(v)):NaN):avg(v),solar?'kWh':'%')
   top=!small&&<small>{solar?'Today':v.length?v.length+' cores':'Cores Unknown'}</small>
   main=<>{glance}<Bars values={v} solar={solar} compact={compact}/></>
   extra=solar?detail('Peak '+say(Math.max(...v),' kWh'),tell('panels','Panels',s.panels+' panels')):detail(tell('clock','Clock',s.clock+' GHz'),tell('temp','Temperature',s.temp+'°C'))
   break
 }
 case 'switch':case 'raid':{
   const swt=id==='switch',v=arr(swt?'ports':'health'),at=readOnly?v.indexOf(swt?Math.max(...v):Math.min(...v)):Math.min(slot,v.length-1) // Nobody can pick one, so show the fastest port or the weakest drive.
   const text=!v.length?'Unknown':swt?v.filter(Boolean).length+' / '+v.length+' active':Math.min(...v)>=90?'Healthy':'Check drives'
   glance=<strong>{text}</strong>
   top=!small&&<small>{text}</small>
   main=!v.length?<>{metric('Unknown')}<Blank name={swt?'Ports':'Bays'} kind="meter"/></>:<>{ports(v,swt)}<div className="spread"><strong>{readOnly&&(swt?'Fastest · ':'Lowest · ')}{swt?'Port':'Bay'} {at+1}</strong><small>{swt?(v[at]?v[at]+' Mbps':'No link'):v[at]+'% health'+(has('temps')?' · '+say(arr('temps')[at],'°C'):'')}</small></div></>
   extra=swt?detail(str('model'),tell('watts','PoE',s.watts+' W PoE')):detail(v.length&&gap('temps')?str('raid')+' · Temperatures Unknown':str('raid'),str('capacity'))
   break
 }

 case 'fan':case 'source':case 'tabs':{
   const fan=id==='fan',tv=id==='source',key=fan?'speed':tv?'source':'mode'
   const off=s.on===false
   if(c.fields.on)top=sw()
   glance=power(key,fan?'Speed':'Input',str(key))
   main=<>{glance}{full&&<small>{fan?(off?'Standby':tell('direction','Rotation',s.direction+' rotation')):tv?(off?'Standby':tell('audio','Audio','Connected to '+s.audio)):!known('mode')?gap('mode')&&'Policy Unknown':s.mode==='Home'?'Comfort settings active':s.mode==='Away'?'Lights off, economy temperature':'Night lights and quiet hours'}</small>}
   {live(key)&&<fieldset disabled={off}>{seg(key)}</fieldset>}</>
   extra=fan?has('direction')&&<div className="spread details"><small>Direction</small>{pick('direction')}</div>:tv?detail(str('resolution'),str('audio')):detail(str('area'),str('origin'))
   break
 }
 case 'humidity':case 'air':{
   const air=id==='air',range=has('low')&&has('high'),v=n('value'),p=air?Math.min(100,v/1.5):v
   const status=air?(known('value')?quality(v):'Unknown'):missing(v+n('low')+n('high'))?'Unknown':v<n('low')?'Low':v>n('high')?'High':'In range'
   top=!small&&(air||range)&&<Pill text={status}/>
   glance=metric(v,air?'AQI':'%')
   main=<>{glance}{(air?!known('value'):range&&missing(n('low')+n('high')))?<Blank name={air?'Level':'Target range'} kind="band"/>:<div className="band" style={{background:air?'linear-gradient(to right,var(--relay-green) 33%,var(--relay-gold) 33% 66%,var(--relay-red) 66%)':!range?'var(--relay-track)':'linear-gradient(to right,var(--relay-track) '+s.low+'%,var(--relay-green) '+s.low+'% '+s.high+'%,var(--relay-track) '+s.high+'%)'}}>{!missing(p)&&<i style={{left:p+'%'}}/>}</div>}
    {full&&<div className="spread"><small>{air?'Good':'0%'}</small><small>{air?'Moderate':!range?'':known('low')||known('high')?str('low')+'–'+say(s.high,'% target'):'Target Unknown'}</small><small>{air?'High':'100%'}</small></div>}</>
   extra=air?detail(tell('dust','PM2.5','PM2.5 · '+s.dust+' µg/m³'),tell('co2','CO₂','CO₂ · '+s.co2+' ppm')):detail(str('sensor'),tell('temp','Temperature',s.temp+'°F'))
   break
 }
 case 'warmth':case 'slider':case 'volume':{
   const warm=id==='warmth',vol=id==='volume',k=vol?'volume':'value'
   if(warm)top=sw()
   if(vol)top=!live('muted')?!small&&gap('muted')&&<small>Mute Unknown</small>:btn(s.muted?'mute':'volume',s.muted?'Unmute':'Mute',()=>set('muted',!s.muted),'round')
   glance=warm?power(k,'Warmth',say(s[k],' K')):metric(s.muted?'Muted':say(s[k],'%'),vol&&small&&gap('muted')?'Mute Unknown':undefined)
   main=<>{glance}{slide(k,warm?'tempRange':'')}{full&&(id==='slider'?!live(k)?<div className="spread"><small>Closed</small><small>Open</small></div>:<div className="segment">{['Closed','Half','Open'].map((v,i)=><button type="button" key={v} aria-pressed={s.value===50*i} onClick={()=>set('value',50*i)}>{v}</button>)}</div>:has(k)&&<div className="spread"><small>{warm?'Warm · 2200 K':'Quiet'}</small><small>{warm?'Cool · 6500 K':'Loud'}</small></div>)}</>
   extra=warm?detail(str('room'),toggleState):vol?detail(str('source'),str('group')):detail(str('location'),str('kind'))
   break
 }
 case 'scenes':{
   glance=metric(str('scene'))
   if(full&&!readOnly&&!known('scene'))top=<small>Scene Unknown</small>
   main=readOnly?<>{glance}<small>{str('area')}</small></>:compact?pick('scene'):<div className="tiles">{c.fields.scene?.options?.map((v,i)=><button type="button" className="btn" aria-pressed={v===s.scene} onClick={()=>set('scene',v)} key={v}><Icon name={['sun','bulb','tv','moon'][i]}/>{v}</button>)}</div>
   extra=detail(str('area'),tell('count','Lights',s.count+' lights'))
   break
 }
 case 'battery':{
   glance=metric(n('level'),'%')
   main=<>{glance}{!known('level')?<Blank name="Charge" kind="meter"/>:<div className="cells">{Array.from({length:10},(_,i)=><i key={i} style={{background:'linear-gradient(to right, var(--relay-accent) '+(n('level')-10*i)*10+'%, var(--relay-track) 0)'}}/>)}</div>}{full&&<small>{[tell('status','Direction',str('status')),s.status!=='Idle'&&tell('rate','Rate',s.rate+' kW')].filter(Boolean).join(' · ')}</small>}</>
   extra=detail(!has('capacity')?'':missing(n('capacity')*n('level'))?'Energy left Unknown':round(n('capacity')*n('level')/100)+' kWh left',tell('capacity','Capacity',s.capacity+' kWh total'))
   break
 }
 case 'outlet':case 'toggle':case 'wifi':{
   const plug=id==='outlet',wifi=id==='wifi'
   top=plug&&readOnly&&compact?<small>{toggleState}</small>:sw()
   const row=plug?toggleState:wifi?(s.on===false&&has('clients')?'0 clients':tell(gap('on')?'on':'clients','Clients',s.clients+' clients')):tell('type','Type',str('type'))
   glance=!plug?metric(toggleState):s.on===false&&has('load')?metric(0,'W'):known('load')&&!gap('on')?metric(n('load'),'W'):power('load','Load','')
   main=<>{glance}<small>{plug?tell('today','Today',s.today+' kWh today'):wifi?tell('ssid','Network',str('ssid')):tell('channel','Channel',str('channel'))}</small>
    {full&&row&&<div className="row"><Icon name={c.icon} size={17}/>{row}</div>}</>
   extra=plug?detail(tell('area','Location',str('area')),tell('rating','Rating',str('rating'))):wifi?detail(tell('band','Band',str('band')),known('isolated')?(s.isolated?'Isolated':'Shared'):'Isolation Unknown'):detail(tell('location','Location',str('location')),tell('channel','Channel',str('channel')))
   break
 }
 case 'volumes':{
   glance=metric(Math.max(...arr('usage')),'% peak')
   main=!known('usage')?<>{glance}<Blank name="Usage" kind="meter"/></>:<div className="volumeRows">{arr('usage').map((v,i)=><div className="row" key={i}><small>{c.fields.usage.labels?.[i]??'Volume '+(i+1)}</small><Meter value={v}/><span>{v}%</span></div>)}</div>
   extra=detail(str('pool'),str('parity'))
   break
 }
 case 'router':case 'contact':{
   const router=id==='router'
   glance=metric(router?is('online','Online','Offline'):is('open','Open','Closed'))
   main=<>{glance}<small>{router?tell('clients','Connected devices',s.clients+' connected devices'):tell('duration','Duration','For '+s.duration)}</small>{full&&(router||has('since'))&&<div className="spread"><span>{router?tell('ip','Address',str('ip')):'Last change'}</span><small>{router?tell('uptime','Uptime',str('uptime')):str('since')}</small></div>}</>
   extra=router?detail(tell('isp','Provider',str('isp')),tell('firmware','Version','v'+s.firmware)):detail(tell('signal','Signal',s.signal+' dBm'),tell('battery','Battery',s.battery+'% battery'))
   break
 }
 case 'motion':{
   glance=metric(is('detected','Motion','Clear'))
   main=<>{glance}{!has('events')?null:!known('events')?<Blank name="Detections" kind="meter"/>:<div className={'cells'+(arr('events').length>16?' many':'')}>{grouped(arr('events')).map((v,i)=><i key={i} style={{background:'var(--relay-accent)',opacity:Math.min(1,.1+v*.17)}} title={v+' events'}/>)}</div>}{full&&has('last')&&<small>Last movement · {str('last')}</small>}</>
   extra=detail(has('events')&&tell('events','Last hour','Last hour · 5 min each'),tell('battery','Battery',s.battery+'% battery'))
   break
 }
 case 'queue':case 'logs':case 'task':case 'health':{
   const queue=id==='queue',task=id==='task',health=id==='health'
   if(queue)top=readOnly||gap('running')?!small&&<Pill text={is('running','Running','Paused')}/>:transport('running')
   const keys=task?Object.keys(c.fields).filter(k=>typeof c.fields[k].initial==='boolean'):health?Object.keys(c.fields).filter(k=>typeof c.fields[k].initial==='boolean'):['first','second','third'].filter(has)
   const count=keys.every(known)?keys.filter(k=>s[k]).length:NaN // One unknown row makes the total unknown.
   glance=task||health?metric(say(count,'/'+keys.length),task?'done':'online'):<strong className="truncate">{queue?is('running','Running','Paused'):str('first')}</strong>
   if((task||health)&&!small)top=<small>{say(count,' / '+keys.length+' '+(task?'done':'online'))}</small>
   main=compact&&task?<>{glance}<Meter value={count/keys.length*100}/></>:list(keys.map((k,i)=>task&&!live(k)?<><Icon name={known(k)?s[k]?'check':'circle':'more'} size={16}/><span className="truncate">{c.fields[k].help}</span><small>{is(k,'Done','Open')}</small></>:task?<label className="row"><input type="checkbox" checked={!!s[k]} onChange={()=>set(k,!s[k])}/>{c.fields[k].help}</label>:health?<><span>{c.fields[k].labels?.[0]??c.fields[k].help}</span><small className={is(k,'ok','warn')}>{is(k,'Online','Offline')}</small></>:<><Icon name={queue?(k!=='first'||gap('running')?'clock':s.running?'play':'pause'):gap(k)?'more':({first:'check',second:'refresh'}[k]??'wifi')} size={16}/><span className="truncate">{str(k)}</span></>))
   extra=queue?detail(!gap('running')&&!s.running&&has('workers')?'0 workers':tell(gap('running')?'running':'workers','Workers',s.workers+' workers'),tell('rate','Rate',s.rate+' jobs/h')):task?detail(str('owner'),tell('due','Due','Due '+s.due)):health?detail(str('host'),tell('period','Interval','Every '+s.period+'s')):detail(str('source'),str('retention'))
   break
 }
 case 'counter':case 'number':{
   const counter=id==='counter',f:Partial<Field>=c.fields.value??{}
   glance=metric(n('value'),counter?'guests':f.unit)
   main=readOnly||(!counter&&!live('value'))?<>{full&&!counter&&<strong>Cycle duration</strong>}{glance}{full&&has('value')&&<small>{f.min}–{f.max} {f.unit}</small>}</>:counter?<>{stepper('value',glance)}{full&&live('value')&&<button type="button" className="btn" onClick={()=>set('value',0)}>Reset count</button>}</>:<>{full&&<strong>Cycle duration</strong>}<Numeric label={f.help??''} min={f.min} max={f.max} step={f.step} unit={f.unit} value={n('value')} send={v=>set('value',v)}/>{full&&<small>{f.min}–{f.max} {f.unit}</small>}</>
   extra=detail(str('area'),counter?has('value')&&'Max '+f.max:str('frequency'))
   break
 }
 case 'memory':{
   const p=Math.round(n('used')/n('total')*100)
   glance=metric(p,'%')
   main=<div className="row memory">{missing(p)?<Blank name="Memory used" kind="donut"/>:<div className="donut" style={css({'--relay-pct':p+'%'})}><strong>{p}%</strong></div>}<div><strong>{tell('used','Used',s.used+' GB used')}</strong><small>{missing(p)?'Free Unknown':round(n('total')-n('used'))+' GB free'}</small></div></div>
   extra=detail(tell('total','Total',s.total+' GB total'),tell('swap','Swap',s.swap+' GB swap'))
   break
 }
 }
 if(unsure&&['lock','alarm','battery','task'].includes(id))icon='more' // Their pictures say locked, protected, charged and done.
 const camera=id==='camera'&&!small
 return <article aria-label={c.label+' · '+c.title} data-card={c.id} className={'card '+size+' '+id+(wire?' wire':'')+(readOnly?' readonly':'')+(reading||details?' footed':'')+(fill?' fill':'')} style={css({'--relay-accent':accent})}>
  {!camera&&<header className="spread" inert={paused}><div className="row name"><span className="token"><Icon name={icon} size={19}/></span><strong className="truncate" title={c.label}>{small&&id==='queue'?'Queue':c.label}</strong></div>{top}</header>}
  <div className="body" inert={paused}>{small?glance:main}</div>
  {large&&extra&&<div className="extra" inert={paused}>{extra}</div>}
  {(reading||details)&&<div className="foot">
   {reading&&<small className="reading" data-status={reading.status}>{age(reading)}</small>}
   {details&&<button type="button" className="more" aria-label={details.label+', '+c.label} onClick={()=>details.open()}>{details.label}<Icon name="right" size={14}/></button>}
  </div>}
 </article>
}

