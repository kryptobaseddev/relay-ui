import {useId,useState,type PointerEvent} from 'react'
import {Icon} from './Icon'
import {nearestStep,nextStep} from './catalog'
// Rounded, because a server and a browser can differ in the last digits.
const xy=(d:number,r:number)=>[90+r*Math.cos(d*Math.PI/180),89+r*Math.sin(d*Math.PI/180)].map(v=>Math.round(v*100)/100)
export function Dial({target,current,off,onSet,min=60,max=86,step=1,unit='°F'}:{target:number;current?:number;off:boolean;/** Leave out to show the values only. */onSet?:(target:number)=>void;min?:number;max?:number;step?:number;unit?:string}){
 const span=max-min,gone=missing(target),a=147+246*(target-min)/span
 off=off||gone
 const arc=(v:number)=>'M'+xy(147,70).join(',')+' A70,70 0 '+(v>327?1:0)+',1 '+xy(v,70).join(',')
 const grad=useId()
 const set=(next:number)=>{
   const allowed=nearestStep({min,max,step},next)
   if(allowed!==target)onSet?.(allowed)
 }
 const up=nextStep({initial:target,help:'',min,max,step},target,1),down=nextStep({initial:target,help:'',min,max,step},target,-1)
 function drag(e: PointerEvent<HTMLDivElement>){
   const box=e.currentTarget.getBoundingClientRect()
   const scale=Math.min(box.width/180,box.height/142)
   const dx=e.clientX-box.left-box.width/2,dy=e.clientY-box.top-box.height/2-18*scale
   if(Math.hypot(dx,dy)<39*scale)return
   let degrees=Math.atan2(dy,dx)*180/Math.PI
   if(degrees<90)degrees+=360
   set(min+span*(degrees-147)/246)
 }
 const face=<>
  <svg viewBox="0 0 180 142" aria-hidden="true">
   <defs><linearGradient id={grad}><stop stopColor="#7685fa"/><stop offset="1" stopColor="var(--relay-accent)"/></linearGradient></defs>
   {Array.from({length:49},(_,i)=>{let d=147+i*246/48,p=xy(d,81),q=xy(d,i%4?84:87)
    return <path key={i} d={'M'+p.join(',')+'L'+q.join(',')} stroke={!off&&d<=a?'var(--relay-accent)':'var(--relay-faint)'} strokeWidth="1.5"/>})}
   <path d={arc(393)} fill="none" stroke="var(--relay-track)" strokeWidth="10" strokeLinecap="round"/>
   {!off&&<><path d={arc(a)} fill="none" stroke={'url(#'+grad+')'} strokeWidth="10" strokeLinecap="round"/>
   <circle cx={xy(a,70)[0]} cy={xy(a,70)[1]} r="7" fill="white" stroke="var(--relay-accent)" strokeWidth="3"/></>}
  </svg>
  <div><strong className={gone?'gone':undefined}>{say(target,'°')}</strong>{current!==undefined&&<small>Indoor {say(current,'°')}</small>}</div>
 </>
 if(!onSet||gone)return <div className="dial" role="img" aria-label={'Setpoint '+say(target,' '+unit)}>{face}</div>
 return <div className="dial" role="slider" tabIndex={0} aria-label="Thermostat setpoint" aria-valuemin={min} aria-valuemax={max} aria-valuenow={gone?undefined:target} aria-valuetext={say(target,' '+unit)}
   onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag(e)}}
   onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))drag(e)}}
   onKeyDown={e=>{
    const map:Record<string,number>={ArrowUp:up,ArrowRight:up,ArrowDown:down,ArrowLeft:down,Home:min,End:max}
    if(Object.hasOwn(map,e.key)){e.preventDefault();set(map[e.key])}
   }}>
  {face}
 </div>
}
/** True for a value that nobody read: absent, not a number, or a list with a gap. */
export const missing=(v:unknown)=>v===undefined||v===null||v===''||(typeof v==='number'&&!Number.isFinite(v))||(Array.isArray(v)&&(!v.length||!v.every(Number.isFinite)))
/** The value with its unit, or the word Unknown. A calculation with an unknown part ends here as NaN. */
export const say=(v:unknown,after='')=>missing(v)?'Unknown':String(v)+after
/** Stands where a chart or a level would be. Dashed, so it cannot pass for an empty or zero one. */
export const Blank=({name,kind}:{name:string;kind:string})=><div className={kind+' blank'} role="img" aria-label={name+': Unknown'}/>
export const round=(n:number)=>Math.round(n*100)/100
export const sum=(a:number[])=>a.reduce((p,x)=>p+x,0)
export const avg=(a:number[])=>round(sum(a)/a.length)
export const end=(a:number[])=>a[a.length-1]
export function Line({values,second,range,unit,compact}:{values:number[];second?:number[];range:number;unit:string;compact:boolean}){
 const [hover,h]=useState<number|null>(null)
 const key=useId()
 if(missing(values))return <Blank name="History" kind="graph"/>
 if(missing(second))second=undefined
 const pair=(v:number[])=>v.length===1?[v[0],v[0]]:v // One sample still draws a line.
 const a=pair(values.slice(-Math.max(3,Math.ceil(range/24*values.length)))),b=second&&pair(second.slice(-a.length))
 const min=Math.min(0,...a), delta=Math.max(...a,...(b||[]),min+0.01)-min
 const x=(i:number)=>i*300/(a.length-1),y=(v:number)=>82-((v-min)/delta)*74
 const line=(vs:number[])=>vs.reduce((p,v,i)=>{
 if(!i)return 'M0 '+y(v)
 const gap=105/(vs.length-1)
 return p+' C'+(x(i-1)+gap)+' '+y(vs[i-1])+' '+(x(i)-gap)+' '+y(v)+' '+x(i)+' '+y(v)
 },'')
 const mark=hover===null?a.length-1:Math.min(hover,a.length-1)
 return <div className="graph" onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();h(Math.max(0,Math.round((e.clientX-r.left)/r.width*(a.length-1))))}} onPointerLeave={()=>h(null)}>
  <svg width="100%" height="100%" viewBox="0 0 300 88" preserveAspectRatio="none" role="img" aria-label={range+' hour history in '+unit+': '+a.join(', ')+(b?' and '+b.join(', '):'')}>
   <defs><linearGradient id={key} x1="0" x2="0" y1="0" y2="1"><stop stopColor="var(--relay-accent)" stopOpacity=".32"/><stop offset="1" stopColor="var(--relay-accent)" stopOpacity=".01"/></linearGradient></defs>
   {[14,46,78].map(v=><path key={v} d={'M0 '+v+'h300'} stroke="var(--relay-line)" strokeDasharray="3 4"/>)}
   <path fill={'url(#'+key+')'} d={line(a)+' V88 H0Z'}/>
   <path fill="none" stroke="var(--relay-accent)" strokeWidth="2.3" vectorEffect="non-scaling-stroke" d={line(a)}/>
   {b&&<path fill="none" stroke="var(--relay-purple)" strokeWidth="2" vectorEffect="non-scaling-stroke" d={line(b)}/>}
   {hover!==null&&<path d={'M'+x(mark)+' 0v87'} stroke="var(--relay-muted)" strokeDasharray="2 3"/>}
   <circle cx={x(mark)} cy={y(a[mark])} r={compact?3:4} fill="var(--relay-accent)" stroke="var(--relay-card)" strokeWidth="1.5"/>
  </svg>
  {hover!==null&&<span className="plot-tip" style={{left:Math.min(74,Math.max(26,x(mark)/3))+'%'}}>{a[mark]}{b?' / '+b[mark]:''} {unit}</span>}
  {!compact&&<div className="spread axis">{[4,3,2,1,0].map(n=><small key={n}>{n?range*n/4+'h ago':'Now'}</small>)}</div>}
 </div>
}
/** At most 48 marks fit. Past that, each shows the highest value of its group. */
export function grouped(values:number[]){
 const per=Math.ceil(values.length/48)
 return per<2?values:Array.from({length:Math.ceil(values.length/per)},(_,i)=>Math.max(...values.slice(i*per,(i+1)*per)))
}
export function Bars({values,solar=false,compact=false}:{values:number[];solar?:boolean;compact?:boolean}){
 if(missing(values))return <Blank name="Values" kind="bars"/>
 const unit=solar?' kWh':'%',n=values.length,most=Math.max(...values)
 const bars=grouped(values)
 const hour=(i:number)=>String((n<=18?6+i:i)%24).padStart(2,'0')+':00'
 return <div className={'bars'+(n>16?' many':'')} role="img" aria-label={n<=24?values.join(', ')+unit:n+' values, average '+avg(values)+unit+', highest '+most+unit}>{bars.map((v,i)=><i key={i} style={{height:Math.max(2,v/(solar?Math.max(0.1,most):100)*100)+'%'}} title={v+(solar?' kWh':'%')}>{!compact&&(solar?n<=24&&i%7===0:n<=16)&&<small>{solar?hour(i):i+1}</small>}</i>)}</div>
}
export function Pill({text,icon}:{text:string;icon?:string}){
 return <span className={'pill'+(text==='Unknown'?' gone':'')}>{icon&&<Icon name={icon} size={14}/>}{text}</span>
}
export function Meter({value,label='Level',text}:{value:number;label?:string;text?:string}){
 if(missing(value))return <Blank name={label} kind="meter"/>
 return <div className="meter" role="meter" aria-label={label} aria-valuetext={text} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><i style={{width:value+'%'}}/></div>
}

