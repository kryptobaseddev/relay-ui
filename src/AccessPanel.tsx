import {useEffect,useState} from 'react'
import {Icon} from './Icon'
import {cards,groups,lookup,type Spec,type Size} from './catalog'
import {authorize,lockViews,protectsView,reveal,setup,toggleSecure,useAccess,useVault,vault} from './access'
import type {PinUser} from './PinVault'
import {timeLeft} from './PinPad'

export function SecureToggle({c,compact=false}:{c:Spec;compact?:boolean}){
  const {secure,open}=useAccess(c)
  const title=(secure?'Turn off security for ':'Secure ')+c.title
  if(compact)return <button className={'ib shield-control'+(secure?' protected':'')} aria-label={title}
    title={title} aria-pressed={secure} onClick={()=>void toggleSecure(c)}>
    <Icon name={secure?'lock':'shield'} size={17}/>
  </button>
  return <div className="row wrap">
    {open&&<button className="btn" onClick={()=>lockViews(c.id)}><Icon name="lock" size={15}/>Hide now</button>}
    <button role="switch" aria-label={'Secure '+c.title} aria-checked={secure} className="access-switch" title={title} onClick={()=>void toggleSecure(c)}>
      <span>Secure</span><i/>
    </button>
  </div>
}
export function Cover({c,size}:{c:Spec;size:Size}){
  return <article className={'card sealed '+size} aria-label={c.title+' protected'} data-card={c.id}>
    <div className="row"><Icon name="lock" size={17}/><strong>{c.label}</strong></div>
    <button className="btn chosen" onClick={()=>void reveal(c)}><Icon name="eye" size={17}/>Unlock view</button>
    {size!=='Small'&&<small>PIN required · 60-second view</small>}
  </article>
}
function useClock(enabled:boolean){
  const [now,tick]=useState(Date.now())
  useEffect(()=>{
    if(!enabled)return
    tick(Date.now())
    const timer=window.setInterval(()=>tick(Date.now()),500)
    return ()=>window.clearInterval(timer)
  },[enabled])
  return now
}
const local=(value:number)=>new Date(value).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})
function Person({person:u}:{person:PinUser}){
  const now=useClock(!!u.lockedUntil)
  const rest=Math.max(0,Math.ceil((u.lockedUntil-now)/1000))
  const member=u.role==='Member'
  async function manage(action:'Change PIN'|'Disable user'|'Enable user'|'Remove user'){
    if(!await authorize('access',action,true,u.name+' · '+u.role))return
    if(action==='Change PIN')await setup(u)
    else {
      lockViews()
      if(action==='Remove user')vault.removeUser(u.id)
      else vault.setEnabled(u.id,!u.enabled)
    }
  }
  return <div className="user-row">
    <div className="row">
      <div className="person-avatar">{u.name[0].toUpperCase()}</div>
      <div className="person-main"><div className="row"><strong className="truncate">{u.name}</strong><small className="user-role">{u.role}</small></div>
        <small>{u.length} digits · {u.lastUsed?'Last verified '+local(u.lastUsed):'No verifications yet'}</small>
      </div>
    </div>
    <div className="spread wrap">
      <span className={'person-state '+(rest||!u.enabled?'held':'')}><i/>{!u.enabled?'Disabled':rest?'Retry in '+timeLeft(rest):'Active'}</span>
      <div className="row">
        <button className="text-act" onClick={()=>void manage('Change PIN')}>Change PIN</button>
        {member&&<><button className="text-act" onClick={()=>void manage(u.enabled?'Disable user':'Enable user')}>{u.enabled?'Disable':'Enable'}</button>
        <button className="ib" onClick={()=>void manage('Remove user')} title={'Remove '+u.name} aria-label={'Remove '+u.name}><Icon name="trash" size={16}/></button></>}
      </div>
    </div>
  </div>
}
function Policy(){
  const policy=useVault().policy
  const [tries,setTries]=useState(String(policy.attempts))
  const [delay,setDelay]=useState(String(policy.retrySeconds))
  const [result,status]=useState('')
  const changed=Number(tries)!==policy.attempts||Number(delay)!==policy.retrySeconds
  async function save(){
    if(!await authorize('access','Save retry rules',true,tries+' attempts · '+delay+' seconds'))return
    vault.setPolicy({attempts:Number(tries),retrySeconds:Number(delay)})
    status('Rules saved')
  }
  return <form className="access-box rules-box" onSubmit={e=>{e.preventDefault();void save()}}>
    <h2 className="row"><Icon name="timer"/>Retry rules</h2>
    <p>Failed attempts follow each user across every protected card.</p>
    <label>Attempt limit<div className="bound"><input aria-label="Attempt limit" type="number" required min={1} max={10} value={tries} onChange={e=>{setTries(e.target.value);status('')}}/><span>1–10</span></div></label>
    <label>Retry timeout<div className="bound"><input aria-label="Retry timeout" type="number" required min={1} max={3600} value={delay} onChange={e=>{setDelay(e.target.value);status('')}}/><span>seconds</span></div></label>
    <div className="row wrap"><button className="btn" disabled={!changed}>Save rules</button><small role="status">{result}</small></div>
  </form>
}
function People(){
  const v=useVault()
  async function add(){
    if(v.users.length&&!await authorize('access','Add member',true))return
    await setup()
  }
  return <div className="members-layout">
    <section className="access-box">
      <div className="spread"><h2 className="row"><Icon name="people"/>PIN users</h2>
        {!!v.users.length&&<button className="btn primary" onClick={add}><Icon name="plus" size={16}/>Add user</button>}</div>
      {v.users.length?v.users.map(u=><Person key={u.id} person={u}/>):<div className="new-owner">
       <div className="pin-symbol"><Icon name="shield" size={29}/></div>
       <h2>Create the first PIN</h2>
       <p>The owner manages users, retry rules and card security. Choose a 4, 6 or 8-digit PIN and enter it twice.</p>
       <button className="btn primary" onClick={add}><Icon name="plus" size={17}/>Set up owner</button>
      </div>}
    </section>
    <Policy/>
  </div>
}
function CardAccess(){
  const v=useVault()
  const [term,search]=useState('')
  const [only,filter]=useState(false)
  const result=cards.filter(c=>(!only||v.isSecure(c.id))&&[c.label,c.title,groups[c.category][0]].join(' ').toLowerCase().includes(term.toLowerCase()))
  return <section className="access-box">
    <div className="spread wrap">
      <div className="searchbox row"><Icon name="search" size={17}/><input aria-label="Filter card access" placeholder="Find a card" value={term} onChange={e=>search(e.target.value)}/></div>
      <label className="row filter-secure"><input type="checkbox" checked={only} onChange={()=>filter(!only)}/>Protected only</label>
    </div>
    <p>A secure control asks for a PIN before each change. Protected sensors and cameras hide their readings until someone unlocks a 60-second view.</p>
    <div className="access-cards">
      {result.map(c=><div key={c.id} className="spread access-card">
        <div className="row"><Icon name={c.icon} size={19}/><div><strong>{c.title}</strong>
        <small>{c.id==='camera'?'View and changes':protectsView(c)?'Unlock to view':'Confirm changes'}</small></div></div>
        <SecureToggle c={c}/>
      </div>)}
    </div>
    {!result.length&&<p>No cards match this filter.</p>}
  </section>
}
function Activity(){
  const v=useVault()
  const [user,choose]=useState('')
  const records=v.history.filter(e=>!user||e.userId===user)
  const people=new Map(v.users.map(u=>[u.id,u.name]))
  for(const e of v.history)if(!people.has(e.userId)&&e.userId)people.set(e.userId,e.name+' (removed)')
  return <section className="access-box">
    <div className="spread wrap"><h2 className="row"><Icon name="history"/>PIN activity</h2>
     <div className="access-picker"><select aria-label="Filter activity by user" value={user} onChange={e=>choose(e.target.value)}>
      <option value="">All users</option>
      {Array.from(people,([id,name])=><option key={id} value={id}>{name}</option>)}
     </select><Icon name="chevron" size={16}/></div>
    </div>
    <p>Up to 200 access and administration events for this session. An allowed PIN confirms identity. The event log shows which commands completed.</p>
    {records.length?<div className="activity-list">{records.map((e,i)=><div key={e.at+'-'+i}>
      <div className="row"><span className="pin-avatar">{e.name[0].toUpperCase()}</span><strong className="truncate">{e.name}</strong></div>
      <div className="activity-action">{e.action}<small>{lookup[e.cardId]?.title??'Access control'}</small></div>
      <span className={'result '+(['Incorrect PIN','Locked out','Disabled','Owner required'].includes(e.outcome)?'bad':'')}>{e.outcome}</span>
      <small>{local(e.at)}</small>
    </div>)}</div>:<div className="empty"><Icon name="history" size={30}/>No matching activity yet.</div>}
  </section>
}
export function AccessPanel(){
  const v=useVault()
  const [tab,select]=useState(0)
  const total=cards.filter(c=>v.isSecure(c.id)).length
  return <div className="access-page">
    <div className="spread wrap"><h1>Access control</h1><span className="access-summary"><Icon name="shield" size={17}/>{total} of {cards.length} cards secured</span></div>
    <div className="access-tabs segment">{['Users & rules','Card access','Activity'].map((n,i)=><button key={n} aria-pressed={i===tab} onClick={()=>select(i)}>{n}</button>)}</div>
    {tab===0?<People/>:tab===1?<CardAccess/>:<Activity/>}
    <div className="sandbox-info"><Icon name="info" size={18}/><span><strong>Local simulator.</strong> Use sample PINs only. Users, access changes, cooldowns and history clear on reload. No device receives these PINs.</span></div>
  </div>
}
