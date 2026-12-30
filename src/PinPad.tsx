import {useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react'
import {Icon} from './Icon'
import {InsideRelay,RelayRoot} from './RelayRoot'
import type {GatewayAsk} from './GatewayAccess'
import type {Command} from './transport'

export type PinDigits = 4 | 6 | 8
export type Profile = {
  id:string; name:string; length:PinDigits; lockedUntil?:number; failures?:number
}
export type CheckResult = {
  ok:boolean; message:string; remaining:number; lockedUntil:number
}
type VerifyOptions = {
  title:string; subject:string; icon?:string; profiles:Profile[]
  verify:(id:string,pin:string)=>Promise<CheckResult>
  attempts?:number; ownerOnly?:boolean; signal?:AbortSignal
}
type SetupOptions = {
  title:string; subject:string; name?:string; length?:PinDigits
  /** One line of advice under the PIN length. */
  note?:string
  create:(name:string,first:string,repeat:string)=>Promise<string>
}
type Options = VerifyOptions | SetupOptions
type Prompt = {options:Options; key:number; finish:(id:string|null|Promise<string|null>)=>void}

const listeners = new Set<()=>void>()
let active:Prompt|null=null
let count=0
const emit=()=>listeners.forEach(fn=>fn())
const subscribe=(fn:()=>void)=>{ listeners.add(fn);return ()=>{listeners.delete(fn)} }

let warned=false
/** One modal per app. A concurrent or cancelled request never authorizes another action. */
function present(options:Options):Promise<string|null> {
  const signal='signal' in options ? options.signal : undefined
  if(!listeners.size)console.error('Relay: no PinHost is mounted, so this request was refused.')
  if(active||!listeners.size||signal?.aborted||('profiles' in options&&!options.profiles.length))return Promise.resolve(null)
  if(globalThis.isSecureContext===false&&!warned){
    warned=true
    console.warn('Relay: this page is not on HTTPS, so others on the network can read a PIN that is typed here. Relay 2.0 will refuse it.')
  }
  return new Promise(resolve=>{
    const key=++count
    const abort=()=>finish(null)
    function finish(id:string|null|Promise<string|null>){
      if(active?.key!==key)return
      signal?.removeEventListener('abort',abort)
      active=null
      emit()
      resolve(id)
    }
    active={options,key,finish}
    signal?.addEventListener('abort',abort,{once:true})
    emit()
  })
}
export const requestPin=(options:VerifyOptions)=>present(options)
export const enrollPin=(options:SetupOptions)=>present(options)
export const pinShowing=()=>active!==null

/** Bind the keypad to the HTTP adapter. The gateway owns verification and authorization. */
export function gatewayPrompt(
  listProfiles:()=>Profile[], describe:(entityId:string,command:Command)=>string
):GatewayAsk {
  return async ({entityId,command,verify,signal})=>{
    return (await requestPin({title:describe(entityId,command),subject:entityId,profiles:listProfiles(),verify,signal})) !== null
  }
}
/** Mount one per app. Set the theme when it stands outside RelayRoot. */
export function PinHost({theme}:{theme?:'dark'|'light'}={}){
  const prompt=useSyncExternalStore(subscribe,()=>active,()=>null)
  useEffect(()=>()=>{active?.finish(null)},[])
  const inside=useContext(InsideRelay)
  if(!prompt)return null
  const pad=<Pad key={prompt.key} prompt={prompt}/>
  return inside?pad:<RelayRoot theme={theme}>{pad}</RelayRoot>
}
export function timeLeft(seconds:number){
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}

function Pad({prompt}:{prompt:Prompt}){
  const {options:opts,finish}=prompt
  const setup='create' in opts?opts:null
  const challenge='verify' in opts?opts:null
  const [stage,step]=useState<'profile'|'create'|'repeat'|'check'>(setup?'profile':'check')
  const [name,rename]=useState(setup?.name??'')
  const [digits,length]=useState<PinDigits>(setup?.length??4)
  const [users,updateUsers]=useState(challenge?.profiles??[])
  const [index,choose]=useState(0)
  const [value,setValue]=useState('')
  const [busy,pending]=useState(false)
  const [ok,accepted]=useState(false)
  const [error,fail]=useState('')
  const [pulse,shake]=useState(0)
  const [now,tick]=useState(Date.now)
  const prior=useRef('')
  const ref=useRef<HTMLDialogElement>(null)
  const sending=useRef(false)
  // A new PIN that is already on its way cannot be called back, so closing still reports it.
  const creating=useRef<Promise<string|null>|null>(null)
  const leave=()=>finish(creating.current)
  const user=users[index]
  const size=user?.length??digits
  const until=user?.lockedUntil??0
  const seconds=Math.max(0,Math.ceil((until-now)/1000))
  const locked=seconds>0
  const title=stage==='create'?'Create PIN':stage==='repeat'?'Confirm PIN':opts.title
  const icon=locked?'timer':ok?'check':setup?'shield':challenge?.icon??'lock'
  const profile=stage==='profile'
  const blocked=busy||locked||ok

  // A layout effect, so the browser can hand focus back before the dialog leaves the page.
  useLayoutEffect(()=>{
    const el=ref.current!, old=document.body.style.overflow
    el.showModal()
    document.body.style.overflow='hidden'
    if(setup&&!setup.name)el.querySelector('input')?.focus()
    else el.focus()
    return ()=>{prior.current='';el.close();document.body.style.overflow=old}
  },[])
  useEffect(()=>{
    if(!locked)return
    const interval=setInterval(()=>{const d=Date.now();tick(d);if(d>=until)fail('')},250)
    return ()=>clearInterval(interval)
  },[locked,until])
  function reset(){
    if(busy)return
    setValue('');fail('')
  }
  function reject(message:string){
    setValue('');fail(message);shake(k=>k+1)
  }
  function digit(val:string){
    if(blocked||value.length>=size)return
    ref.current?.focus()
    fail('');setValue(old=>(old+val).slice(0,size))
  }
  function erase(){
    if(blocked)return
    setValue(old=>old.slice(0,-1));fail('')
  }
  function begin(){
    if(!name.trim())return fail('Enter a name to continue.')
    reset();step('create');ref.current?.focus()
  }
  async function submit(){
    if(blocked||sending.current||value.length!==size)return
    if(stage==='create'){
      prior.current=value;reset();step('repeat');ref.current?.focus()
      return
    }
    if(setup&&value!==prior.current){
      prior.current='';step('create');reject('PINs didn’t match. Start again.')
      return
    }
    sending.current=true;pending(true);fail('')
    try{
      let id:string
      if(challenge){
        const response=await challenge.verify(user.id,value)
        if(!response.ok){
          tick(Date.now())
          updateUsers(old=>old.map((u,i)=>i===index?{...u,lockedUntil:response.lockedUntil,
            failures:challenge.attempts===undefined?undefined:challenge.attempts-response.remaining}:u))
          const n=response.remaining
          reject(response.lockedUntil>Date.now()?'Too many attempts.':
            'PIN not accepted.'+(n>=0?' '+n+' '+(n===1?'try':'tries')+' left.':''))
          return
        }
        id=user.id
      }else{
        const saving=setup!.create(name.trim(),prior.current,value)
        creating.current=saving.catch(()=>null)
        id=await saving
        prior.current=''
      }
      accepted(true);setValue('')
      window.setTimeout(()=>finish(id),310)
    }catch(e){
      creating.current=null
      if(setup){
        prior.current='';step('profile');reject(e instanceof Error?e.message:'Could not save this profile.')
      }else reject('Unable to verify. Check the connection.')
    }finally{
      pending(false);sending.current=false
    }
  }

  const available=challenge?.attempts==null?null:challenge.attempts-(until&&until<=now?0:user.failures??0)
  const initialHelp=available==null?'Enter your '+size+'-digit PIN'
    :available+(available===1?' attempt available':' attempts available')
  return <dialog ref={ref} aria-label={title} className={'pin-dialog '+(profile?'is-profile':'')+(locked?' is-locked':'')+(ok?' is-good':'')}
    onCancel={e=>{e.preventDefault();leave()}}
    // A browser may close the dialog by itself. That always means no.
    onClose={()=>{if(!ref.current?.open)leave()}}
    onKeyDown={e=>{
      e.stopPropagation()
      if(profile||e.ctrlKey||e.metaKey||e.altKey)return
      if(/^[0-9]$/.test(e.key)){e.preventDefault();if(!e.repeat)digit(e.key)}
      if(e.key==='Backspace'){e.preventDefault();erase()}
      if(e.key==='Delete'){e.preventDefault();reset()}
      // Enter on a focused digit types it until the PIN is complete.
      if(e.key==='Enter'&&(!(e.target instanceof HTMLButtonElement)||(e.target.classList.contains('digit')&&value.length===size))&&!(e.target instanceof HTMLSelectElement)){
        e.preventDefault();if(!e.repeat)void submit()
      }
    }}>
   <div className="pin-pane">
    <button type="button" className="ib pin-close" onClick={leave} aria-label="Cancel PIN entry"><Icon name="close" size={18}/></button>
    <div className="pin-intro">
     <div className="pin-symbol"><Icon name={icon} size={24}/></div>
     <h2>{title}</h2>
     <p>{opts.subject}</p>
     {!profile&&<>
      {challenge&&users.length>1?<label className="pin-select">
       <span className="pin-avatar">{user.name[0].toUpperCase()}</span>
       <select value={index} aria-label="PIN user" disabled={busy||ok} onChange={e=>{reset();tick(Date.now());choose(+e.target.value);ref.current?.focus()}}>
        {users.map((u,i)=><option key={u.id} value={i}>{u.name}</option>)}
       </select><Icon name="chevron" size={16}/>
      </label>:<span className="pin-identity"><span className="pin-avatar">{(user?.name??name)[0].toUpperCase()}</span>
       <span className="truncate">{user?.name??name}</span>{challenge?.ownerOnly&&<small>Owner</small>}</span>}
      <div className={'pin-dots'+(error?' failed':'')} key={pulse} role="img" aria-label={value.length+' of '+size+' digits entered'}>
       {Array.from({length:size},(_,i)=><span key={i} className={i<value.length||ok?'filled':''}/>)}
       <button type="button" className="ib" aria-label="Delete last digit" title="Backspace" onClick={erase} disabled={!value||blocked}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 5h12q2 0 2 2v10q0 2-2 2H8l-6-7zM11 9l6 6m0-6-6 6"/></svg>
       </button>
      </div>
      <div role="status" className={'pin-hint '+(error||locked?'pin-error':'')}>
       {ok?(setup?'PIN saved':'Verified'):busy?'Checking…':locked?'Try again in '+timeLeft(seconds):error||
        (stage==='create'?'Enter a new '+size+'-digit PIN':stage==='repeat'?'Re-enter the same PIN':initialHelp)}
      </div>
     </>}
    </div>
    {profile?<form className="pin-setup" onSubmit={e=>{e.preventDefault();begin()}}>
     <label>Profile name<input placeholder="Name" autoComplete="off" aria-label="Profile name" readOnly={!!setup?.name} value={name} maxLength={48} onChange={e=>rename(e.target.value)}/></label>
     <label>PIN length</label><div className="segment">{([4,6,8] as const).map(d=><button type="button" key={d} aria-pressed={digits===d} onClick={()=>length(d)}>{d} digits</button>)}</div>
     {setup?.note&&<p>{setup.note}</p>}
     {error&&<div role="alert" className="pin-error">{error}</div>}
     <button type="submit" className="btn primary" disabled={!name.trim()}>Continue</button>
    </form>:<div className="pin-grid">
      {['1','2','3','4','5','6','7','8','9','reset','0','check'].map(k=>
        k==='reset'?<button type="button" key={k} className="pin-reset" disabled={blocked} onClick={reset} aria-label="Reset"><Icon name="refresh" size={17}/>Reset</button>:
        k==='check'?<button type="button" key={k} className="pin-check" disabled={blocked||value.length!==size} onClick={submit} aria-label="Check PIN" title="Check PIN"><Icon name="check" size={26} strokeWidth={2.5}/></button>:
        <button type="button" className="digit" key={k} disabled={blocked} onClick={()=>digit(k)}>{k}</button>)}
     </div>}
   </div>
  </dialog>
}
