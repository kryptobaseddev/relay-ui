import {useEffect,useState,useSyncExternalStore} from 'react'
import {seed,lookup,reduce,validate,type Spec} from './catalog'
import {MemoryTransport,type State,type Command,type Snapshot} from './transport'
import {HubCard, type CardProps} from './Card'
const bus=new MemoryTransport(seed,reduce)
export type Log={id:string;when:string;kind:string;command?:Command;response:Snapshot}
let events:Log[]=[]
const subs=new Set<()=>void>()
const refresh=()=>subs.forEach(fn=>fn())
export const clear=()=>{events=[];refresh()}
export function useEvents(){
 return useSyncExternalStore(fn=>{subs.add(fn);return ()=>{subs.delete(fn)}},()=>events)
}
function add(id:string,kind:string,response:Snapshot,command?:Command){
 events=[{id,kind,response,command,when:response.at},...events].slice(0,100)
 refresh()
}
export const peek=(id:string)=>bus.peek(id)
export const push=(id:string,s:State,kind='Input')=>{
 bus.push(id,validate(lookup[id],s))
 add(id,kind,bus.peek(id))
}
export function reset(id?:string){
 if(id)push(id,seed[id],'Reset')
 else{for(const key of Object.keys(seed))bus.push(key,seed[key]); clear()}
}
export const issue=async(c:Spec,action:string,args:State)=>{
 const command={action,args,expectedRevision:bus.peek(c.id).revision,requestId:crypto.randomUUID?.()??'req-'+Date.now()+'-'+Math.random()}
 const response=await bus.send(c.id,command)
 add(c.id,'Command',response,command)
}
export function useSnap(id:string){
 const [snap,update]=useState(()=>bus.peek(id))
 useEffect(()=>bus.subscribe(id,update),[id])
 return snap
}
export function DemoCard({spec,...props}:Omit<CardProps,'send'|'state'>){
 const {state}=useSnap(spec.id)
 const [error,setError]=useState('')
 return error?<div className="card"><strong>{error}</strong><button className="btn" onClick={()=>setError('')}>Return to card</button></div>:<HubCard {...props} spec={spec} state={state} send={(action,args)=>issue(spec,action,args).catch(err=>setError(err.message))}/>
}
let transferred=0
setInterval(()=>{
 const p=bus.peek('player').state
 if(p.playing){
  const t=Number(p.elapsed)+1
  bus.push('player',{...p,elapsed:t,playing:t<228})
 }
 for(const id of ['download','backup']){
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

