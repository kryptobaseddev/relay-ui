import {authorize,vault,describeAction,useAccess} from './access'
import {Cover} from './AccessPanel'
import {pinShowing} from './PinPad'
import {useRef,useEffect,useState,useSyncExternalStore} from 'react'
import {seed,lookup,reduce,validate,type Spec} from './catalog'
import {MemoryTransport,type State,type Command,type Snapshot} from './transport'
import {HubCard, type CardProps} from './Card'
import {demoArt} from './demo-art'
const bus=new MemoryTransport(seed,reduce)
export type Log={id:string;when:string;kind:string;verifiedBy?:string;command?:Command;response:Snapshot}
let events:Log[]=[]
const subs=new Set<()=>void>()
const refresh=()=>subs.forEach(fn=>fn())
export const clear=()=>{events=[];refresh()}
export function useEvents(){
 return useSyncExternalStore(fn=>{subs.add(fn);return ()=>{subs.delete(fn)}},()=>events)
}
function add(id:string,kind:string,response:Snapshot,command?:Command,verifiedBy?:string){
 events=[{id,kind,response,command,verifiedBy,when:response.at},...events].slice(0,100)
 refresh()
}
export const peek=(id:string)=>bus.peek(id)
const push=(id:string,s:State,kind='Input')=>{
 bus.push(id,validate(lookup[id],s))
 add(id,kind,bus.peek(id))
}
export function reset(id?:string){
 if(id)push(id,seed[id],'Reset')
 else{for(const key of Object.keys(seed))bus.push(key,seed[key]); clear()}
}
export const applyInput=async(c:Spec,s:State)=>{
 validate(c,s)
 const who=vault.isSecure(c.id)?await authorize(c.id,'Replace simulator data',true):undefined
 if(who===null)return false
 push(c.id,s,'Input')
 return true
}
const paused=new Set<string>()
export const issue=async(c:Spec,action:string,args:State)=>{
 const before=bus.peek(c.id)
 const command={action,args,expectedRevision:before.revision,requestId:crypto.randomUUID?.()??'req-'+Date.now()+'-'+Math.random()}
 reduce(c.id,before.state,action,args)
 const secure=vault.isSecure(c.id)
 if(paused.has(c.id))return false
 if(secure)paused.add(c.id)
 try{
   const user=secure?await authorize(c.id,describeAction(c,args),false,c.label,
     c.id==='lock'?(args.locked?'lock':'unlock'):c.id==='alarm'?'shield':'lock'):undefined
   if(user===null||secure!==vault.isSecure(c.id))return false
   const response=await bus.send(c.id,command)
   add(c.id,'Command',response,command,user?.name)
   return true
 }finally{if(secure)paused.delete(c.id)}
}
export function useSnap(id:string){
 const [snap,update]=useState(()=>bus.peek(id))
 useEffect(()=>bus.subscribe(id,update),[id])
 return snap
}
const gradual=new Set(['seek','setVolume','setTarget','setPosition','setTemperature','setBrightness','setColor'])
export function DemoCard({spec,...props}:Omit<CardProps,'send'|'state'>){
 const {state}=useSnap(spec.id)
 const [error,setError]=useState('')
 const [draft,preview]=useState<State>()
 const timer=useRef<number|undefined>(undefined)
 const {secure,hidden}=useAccess(spec)
 const [feedback,show]=useState('')
 const flash=useRef<number|undefined>(undefined)
 useEffect(()=>{
   preview(undefined)
   return ()=>{clearTimeout(timer.current);clearTimeout(flash.current)}
 },[secure,hidden,spec.id])
 if(hidden)return <Cover c={spec} size={props.size}/>
 if(error)return <div className={'card '+props.size}><strong>{error}</strong><button className="btn" onClick={()=>setError('')}>Return to card</button></div>
 function send(action:string,args:State){
   clearTimeout(timer.current)
   async function commit(){
     if(secure!==vault.isSecure(spec.id)||pinShowing()){preview(undefined);return}
     try{
       const accepted=await issue(spec,action,args)
       if(accepted&&secure){
         show(' confirmed-change')
         window.clearTimeout(flash.current)
         flash.current=window.setTimeout(()=>show(''),740)
       }
     }catch(e){setError((e as Error).message)}
     finally{preview(undefined)}
   }
   if(secure&&gradual.has(action)){
     preview(reduce(spec.id,state,action,args))
     timer.current=window.setTimeout(commit,270)
   }else void commit()
 }
 return <div className={'demo-surface'+feedback}>
   <HubCard artwork={demoArt} {...props} spec={spec} state={draft??state} pinGuarded={secure} send={send}/>
 </div>
}
let transferred=0
setInterval(()=>{
 const p=bus.peek('player').state
 if(p.playing&&!paused.has('player')){
  const t=Number(p.elapsed)+1
  bus.push('player',{...p,elapsed:t,playing:t<228})
 }
 for(const id of ['download','backup']){
   if(paused.has(id))continue
   const job=bus.peek(id).state
   // Give the download a 30× simulated clock. One percent is the smallest visible step.
   if(id==='download'){
     if(!job.running)transferred=0
     else transferred+=Number(job.rate)*30/(10*Number(job.total))
   }
   if(job.running&&(id==='backup'||transferred>=1)){
     const progress=Math.min(100,Number(job.progress)+(id==='backup'?4:Math.floor(transferred)))
     if(id==='download')transferred%=1
     bus.push(id,{...job,progress,running:progress<100})
   }
 }
},1000)

