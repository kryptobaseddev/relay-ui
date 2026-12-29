import {useSyncExternalStore} from 'react'
import {enrollPin,requestPin} from './PinPad'
import {PinVault,type PinUser} from './PinVault'
import {lookup,protectsView,type Spec} from './catalog'
export {protectsView}
import type {State} from './transport'

/** Demo only. No browser-side decision from this file is sent to a gateway. */
export const vault=new PinVault({attempts:3,retrySeconds:30})
const subscribe=(f:()=>void)=>vault.subscribe(f)
const version=()=>vault.version
export function useVault(){
  useSyncExternalStore(subscribe,version,version)
  return vault
}
export function setup(existing?:PinUser){
  const first=!vault.users.length
  return enrollPin({
    title:existing?'Change PIN':first?'Set up owner':'Add member',
    subject:existing?'Choose a new PIN length.':first?'The owner manages people and card access.':'Members can use protected cards.',
    name:existing?.name, length:existing?.length,
    note:'Use a sample PIN. Profiles and codes clear when you reload this demo.',
    async create(name,pin,repeat){
      if(existing){
        await vault.changePin(existing.id,pin,repeat)
        lockViews()
        return existing.id
      }
      await vault.addUser(name,pin,repeat)
      return vault.users.at(-1)!.id
    }
  })
}
export async function authorize(cardId:string,action:string,ownerOnly=false,subject?:string,icon?:string){
  if(!vault.users.length&&!(await setup()))return null
  const profiles=vault.users.filter(u=>u.enabled&&(!ownerOnly||u.role==='Owner'))
  const id=await requestPin({
    profiles,title:action,subject:subject??lookup[cardId]?.label??'Access control',
    attempts:vault.policy.attempts,ownerOnly,icon:icon??(ownerOnly?'shield':'lock'),
    verify:(userId,pin)=>vault.verify(userId,pin,cardId,action,ownerOnly)
  })
  return vault.users.find(u=>u.id===id&&u.enabled)??null
}
export function describeAction(c:Spec,args:State){
  const key=Object.keys(args)[0],v=args[key],f=c.fields[key]
  if(c.id==='alarm')return v==='Disarmed'?'Disarm alarm':'Arm '+String(v).toLowerCase()
  if(c.id==='lock')return v?'Lock door':'Unlock door'
  if(key==='decision')return v==='Approved'?'Approve request':'Deny request'
  if(key==='on')return v?'Turn on':'Turn off'
  if(key==='running')return v?'Start job':'Pause job'
  if(key==='playing')return v?'Play track':'Pause playback'
  if(key==='privacy')return v?'Hide camera':'Show camera'
  if(key==='muted')return v?'Mute speaker':'Unmute speaker'
  if(typeof v==='boolean')return (v?'Check · ':'Uncheck · ')+f.help
  return f.help+' · '+String(v)+(f.unit?' '+f.unit:'')
}
export async function toggleSecure(c:Spec){
  const on=!vault.isSecure(c.id)
  if(!await authorize(c.id,on?'Secure card':'Turn off security',true,c.title))return
  lockViews(c.id)
  vault.setSecure(c.id,on)
}

// All four layouts share a short, read-only viewing window. No write consumes this window.
const views=new Map<string, {id:string;until:number;timer:number}>()
const observers=new Set<()=>void>()
let generation=0
function notify(){generation++;observers.forEach(f=>f())}
function watch(fn:()=>void){observers.add(fn);return ()=>{observers.delete(fn)}}
export function lockViews(cardId?:string){
  for(const [id,view] of views)if(!cardId||cardId===id){
    window.clearTimeout(view.timer)
    views.delete(id)
  }
  notify()
}
export async function reveal(c:Spec){
  const user=await authorize(c.id,'Unlock view',false,c.label+' · 60 seconds','eye')
  if(!user||!vault.isSecure(c.id))return
  lockViews(c.id)
  views.set(c.id,{id:user.id,until:Date.now()+60000,timer:window.setTimeout(()=>lockViews(c.id),60000)})
  notify()
}
export function useAccess(c:Spec){
  const v=useVault()
  useSyncExternalStore(watch,()=>generation,()=>0)
  const secure=v.isSecure(c.id)
  const view=views.get(c.id)
  const open=!!view&&view.until>Date.now()&&v.users.some(u=>u.enabled&&u.id===view.id)
  return {secure,hidden:secure&&protectsView(c)&&!open,open}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)lockViews()})
