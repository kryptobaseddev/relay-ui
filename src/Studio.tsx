import {authorize,useAccess,useVault,protectsView} from './access'
import {Cover,SecureToggle} from './AccessPanel'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import {cards,lookup,scale,seed,commands,groups,rule,sizes,type Spec,type Size} from './catalog'
import {DemoCard,peek,applyInput,reset,useEvents,useSnap,issue,clear,type Log} from './simulator'
import {Icon} from './Icon'
import type {State} from './transport'
import {manifest} from './manifest'
export const fmt=(obj:unknown)=>JSON.stringify(obj,null,2)
export function save(name:string,data:string,mime='application/json'){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([data],{type:mime}))
 link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500)
}
export function exportManifest(c?:Spec){
 const specs=c?[c]:cards
 save(c?'relay-'+c.id+'.json':'relay-catalog.json',fmt(manifest(specs)))
}
export function Tool({icon,label,act,active=false}:{icon:string;label:string;act:()=>void;active?:boolean}){
 return <button title={label} className={'ib '+(active?'active':'')} aria-label={label} onClick={act}><Icon name={icon} size={18}/></button>
}
export function Copy({text,title='Copy'}:{text:string;title?:string}){
 const [msg,change]=useState('')
 return <button className="btn" onClick={async()=>{
  try{await navigator.clipboard.writeText(text);change('Copied')}catch{
   const input=document.createElement('textarea');input.value=text;(document.querySelector('dialog[open]')??document.body).append(input);input.select();change(document.execCommand('copy')?'Copied':'Select text');input.remove()
  }setTimeout(()=>change(''),1800)
 }}><Icon name={msg?'check':'copy'} size={16}/>{msg||title}</button>
}
export function Modal({title,close,children,wide=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const el=ref.current!
  el.showModal();document.body.style.overflow='hidden'
  return ()=>{el.close();document.body.style.overflow=''}
 },[])
 return <dialog ref={ref} aria-label={title} className={wide?'wide':''} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.currentTarget===e.target)close()}}>
  <div className="modal-inner"><div className="modal-head spread"><h2>{title}</h2><Tool icon="close" label="Close" act={close}/></div>{children}</div></dialog>
}
export function ViewToggle({wire,toggle}:{wire:boolean;toggle:(b:boolean)=>void}){
 return <div className="segment views">{['Preview','Wireframe'].map((t,i)=><button key={t} onClick={()=>toggle(!!i)} aria-pressed={!!i===wire}><Icon name={i?'wireframe':'eye'} size={17}/>{t}</button>)}</div>
}
export function Sizes({size,set}:{size:Size;set:(s:Size)=>void}){
 return <div className="segment sizes">{sizes.map(t=><button key={t} onClick={()=>set(t)} title={t} aria-label={t} aria-pressed={size===t}><span>{t}</span><b>{t[0]}</b></button>)}</div>
}
function Example({name,text}:{name:string;text:string}){
 return <div className="example"><div className="spread"><strong>{name}</strong><Copy text={text}/></div><pre>{text}</pre></div>
}
function Editor({c}:{c:Spec}){
 const [draft,set]=useState(()=>fmt(peek(c.id).state))
 const [status,setStatus]=useState('')
 return <section><h3>Simulate incoming data</h3><p>Edit the complete state. Apply it to every preview of this card, including read-only sensors.</p>
 <textarea aria-label="Input state JSON" rows={8} spellCheck={false} value={draft} onChange={e=>{set(e.target.value);setStatus('')}}/>
 <div className="row wrap"><button className="btn primary" onClick={async()=>{try{setStatus(await applyInput(c,JSON.parse(draft))?'Applied':'Cancelled')}catch(err){setStatus((err as Error).message)}}}>Apply input</button>
 <button className="btn" onClick={()=>{set(fmt(peek(c.id).state));setStatus('Loaded current values')}}>Load current</button>
 <span role="status">{status}</span></div></section>
}
function IO({c}:{c:Spec}){
 const {secure}=useAccess(c)
 const snap=useSnap(c.id)
 const writes=commands(c),latest=useEvents().find(e=>e.id===c.id&&e.command)
 const path='/api/entities/'+c.id
 const [key,choose]=useState(writes[0]?.[0]||'')
 const f=c.fields[key],v=snap.state[key]
 const alt=key==='decision'?'Approved':f?.options?f.options[(f.options.indexOf(String(v))+1)%f.options.length]:typeof v==='boolean'?!v:typeof v==='number'?(v>=f.max!?f.min!:v+f.step!):'#80caff'
 const example={action:f?.write,args:{[key]:alt},expectedRevision:snap.revision,requestId:'example-'+c.id+'-'+snap.revision}
 const [err,error]=useState('')
 return <div className="io">
  <h3>Inputs · entity state</h3><p><code>GET {path}</code></p>
  <div className="tableBox"><table><thead><tr><th>Field</th><th>Type</th><th>Meaning and limits</th><th>Output action</th></tr></thead><tbody>
  {Object.entries(c.fields).map(([k,d])=><tr key={k}><td><code>{k}</code></td><td>{Array.isArray(d.initial)?'number[]':typeof d.initial}</td><td>{d.help}<small>{rule(d)}</small></td><td>{d.write||'Read only'}</td></tr>)}
  </tbody></table></div>
  <Example name="Current snapshot" text={fmt(snap)}/>
  <h3>Outputs · commands</h3>
  {writes.length?<><p><code>POST {path}/commands</code></p>
  <div className="row wrap">{writes.map(([k,d])=><button key={k} className={'btn '+(k===key?'chosen':'')} aria-pressed={key===k} onClick={()=>{choose(k);error('')}}>{d.write}</button>)}</div>
  <Example name="Example command" text={fmt(example)}/>
  <div className="row wrap"><button className="btn primary" onClick={()=>issue(c,f.write!,{[key]:alt}).then(done=>error(done?'Command accepted':'Cancelled')).catch(e=>error(e.message))}>Simulate {f.write}</button><span role="status">{err}</span></div>
  {latest?.command&&<Example name="Last command sent" text={fmt(latest.command)}/>}</>:<p>This is a read-only device. Chart ranges, port selections and inspection controls stay in the viewer.</p>}
  <Editor c={c}/>
  <Example name="React binding" text={'<ConnectedCard\n  transport={newGateway}\n  '+(secure?'secure access={gatewayAccess}\n  ':'')+'entityId="'+c.id+'"\n  spec={lookup["'+c.id+'"]}\n  size="Medium"\n/>'}/>
 </div>
}
export function Inspector({c,initial,wire,api,close}:{c:Spec;initial:Size;wire:boolean;api:boolean;close:()=>void}){
 const {secure,hidden}=useAccess(c)
 const [tab,setTab]=useState(api?1:0),[outline,toggle]=useState(wire),[epoch,bump]=useState(0)
 return <Modal title={c.title} close={close} wide>
  <div className="inspect-head spread wrap"><div className="segment">{['Sizes & anatomy','I/O contract'].map((v,i)=><button key={v} onClick={()=>setTab(i)} aria-pressed={i===tab}>{v}</button>)}</div><ViewToggle wire={outline} toggle={toggle}/></div>
  <div className="modal-scroll" key={tab+'-'+epoch}>
    <div className="spread wrap meta"><small>{groups[c.category][0]} / {c.id}</small><div className="row wrap"><SecureToggle c={c}/><button className="btn" onClick={async()=>{if(secure&&!await authorize(c.id,'Reset card',true))return;reset(c.id);bump(epoch+1)}}><Icon name="refresh" size={15}/>Reset card</button><button className="btn" onClick={()=>exportManifest(c)}><Icon name="download" size={16}/>JSON</button></div></div>
    <p>{c.description}</p>
    {secure&&<p className="access-notice"><Icon name="lock" size={15}/>{protectsView(c)?(c.id==='camera'?'PIN for a 60-second view and each change.':'PIN for a 60-second view.'):'Each change requires a PIN.'}</p>}
    {hidden?<div className="stage"><div style={{width:360,maxWidth:'100%'}}><Cover c={c} size="Medium"/></div></div>:!tab?<><div className="comparison">{sizes.map((v,i)=><div key={v}>
     <div className="spread"><strong>{v}</strong><small>{scale[i][0]} × {scale[i][1]} px</small></div>
     <div className="stage"><div style={{width:scale[i][0],maxWidth:'100%'}}><DemoCard spec={c} size={v} wire={outline}/></div></div>
     <p>{c.anatomy[i]}</p>
    </div>)}</div>
    <p>Reference widths shrink to fit. All four sizes share one entity. Use the I/O contract to change inputs and inspect commands.</p></>:<>
     <div className="stage single"><div style={{width:scale[Math.max(2,sizes.indexOf(initial))][0],maxWidth:'100%'}}><DemoCard spec={c} size={initial==='Large'?'Large':'Medium'} wire={outline}/></div></div>
     <IO c={c}/>
    </>}
  </div>
 </Modal>
}
function LogEntry({entry:e}:{entry:Log}){
 const secure=useVault().isSecure(e.id)
 return <details className="entry"><summary><Icon name="chevron" size={16}/><strong>{lookup[e.id].title}</strong><code>{e.command?.action||e.kind}</code>{e.verifiedBy&&<small>Verified by {e.verifiedBy}</small>}<small>{new Date(e.when).toLocaleTimeString()}</small></summary>
 {secure?<p>Payload hidden while this card is secured.</p>:<>{e.command&&<Example name={'POST /api/entities/'+e.id+'/commands'} text={fmt(e.command)}/>}
 <Example name="Accepted snapshot" text={fmt(e.response)}/></>}</details>
}
export function Events({go}:{go:()=>void}){
 const log=useEvents(),v=useVault()
 return <div className="document"><div className="spread"><h1>Event log</h1><button className="btn" disabled={!log.length} onClick={clear}><Icon name="trash" size={17}/>Clear log</button></div>
 <p>Inspect the latest 100 commands, input tests and card resets in this session. Automatic clock updates are omitted.</p>
 {log.length?<><button className="btn" onClick={()=>save('relay-events.json',fmt(log.map(e=>v.isSecure(e.id)?{id:e.id,when:e.when,kind:e.kind,action:e.command?.action,redacted:true}:e)))}><Icon name="download" size={16}/>Export log</button><div className="entries">{log.map((e,i)=><LogEntry key={e.id+'-'+e.response.revision} entry={e}/>)}</div></>:<div className="empty"><Icon name="terminal" size={32}/><h2>No events yet</h2><p>Change a card control to record a command and its response.</p><button className="btn" onClick={go}>Browse cards</button></div>}
 </div>
}
export function Docs({open}:{open:(id:string)=>void}){
 return <div className="document"><div className="spread wrap"><h1>Documentation</h1><button className="btn" onClick={()=>exportManifest()}><Icon name="download" size={17}/>Export all specs</button></div>
 <p>Relay includes {cards.length} card types in {Object.keys(groups).length} categories. Each type has four responsive layouts. The library uses simulated entities and keeps changes in this browser session.</p>
 <h2>Explore a component</h2>
 <p>Choose a card name to compare sizes. Use the code icon for its fields, units, commands and JSON input editor. The star saves a favorite on this browser. The Event log pairs your commands with the accepted snapshots.</p>
 <div className="row wrap">{['thermostat','power','storage','request'].map(id=><button key={id} className="btn" onClick={()=>open(id)}>{lookup[id].title}</button>)}</div>
 <h2>PIN access</h2>
 <p>Open Access control to set up the owner, add members, review attempts and choose a retry timeout. Use a sample PIN with 4, 6 or 8 digits. Enter it twice during setup. The simulator forgets profiles when reloaded.</p>
 <p>Choose the shield under any card to turn protection on. The lock and alarm start protected. A secure action prompts for a PIN every time. Secure sensors and cameras ask for a PIN before opening a temporary view. The owner can change or remove card protection.</p>
 <p>Use the number pad or keyboard. Reset clears the digits. The check mark or Enter submits. The initial retry rule allows three failed checks per user before a 30-second cooldown. View the results under Access control → Activity.</p>
 <p>Live access requires gateway enforcement. Use the kit’s PinHost, gatewayPrompt and HttpGatewayAccess with a secure ConnectedCard. A gateway must also withhold protected readings until authorized.</p>
 <h2>Layout and anatomy</h2><p>The header identifies the entity and optional quick action. The body prioritizes one reading or control. Large layouts add secondary controls or telemetry below a divider. Wireframe mode outlines the same interactive regions and removes color and imagery.</p>
 <div className="tableBox"><table><thead><tr><th>Preset</th><th>Reference size</th><th>Visible content</th></tr></thead><tbody>{scale.map(([w,h,_,help],i)=><tr key={w}><td>{sizes[i]}</td><td>{w} × {h} px</td><td>{help}</td></tr>)}</tbody></table></div>
 <p>Choose the preset by available space and action priority. Grid tracks stretch and wrap. A single track can shrink on narrow screens. Labels may truncate, and supporting detail moves to the inspector.</p>
 <h2>Connect a gateway</h2>
 <p>Mount a controlled HubCard with state and a send handler, or use ConnectedCard to manage subscriptions. Pass one stable transport instance to the card. Map vendor fields to the exported specification in your gateway.</p>
 <Example name="React + TypeScript" text={'import { ConnectedCard } from "./src/ConnectedCard"\nimport { HttpTransport } from "./src/transport"\nimport { lookup } from "./src/catalog"\nimport "./src/base.css"\nimport "./src/card.css"\n\nconst newGateway = new HttpTransport("/api")\n\nexport function Kitchen() {\n  return <ConnectedCard transport={newGateway}\n    entityId="kitchen-light" spec={lookup.light}\n    size="Medium" />\n}'}/>
 <h3>Read and subscribe</h3><p><code>GET /api/entities/&#123;id&#125;</code> returns a full snapshot with a revision, ISO timestamp and state. The included HTTP transport polls every five seconds by default. Supply a Transport implementation for a push subscription.</p>
 <h3>Write and reconcile</h3><p><code>POST /api/entities/&#123;id&#125;/commands</code> takes the action, its arguments, the expected revision and a unique request ID. On success return the full updated snapshot. Replay an identical request ID only for a retry. Reject stale revisions with 409 and refresh before a new command.</p>
 <h3>Failure and permissions</h3><p>Show loading until the first valid response. Disable actions when state cannot be trusted and let the user reconnect. Enforce authorization, range checks, write permissions and confirmation requirements on the gateway. Keep device credentials out of the browser.</p>
 <h2>Simulator limits</h2><p>The camera displays a local still, and the media player is silent. The playhead advances once a second. Downloads run at 30× speed with the ETA expressed in transfer time. Backup progress advances four points per second. Other telemetry changes through the input editor. Chart history runs oldest to newest. Alarms and locks are demonstrations with no access to hardware.</p>
 <h2>Card reference</h2>
 {Object.entries(groups).map(([key,[group]])=><div key={key}><h3>{group}</h3><div className="row wrap">{cards.filter(c=>c.category===key).map(c=><button className="btn" key={c.id} onClick={()=>open(c.id)}>{c.title}</button>)}</div></div>)}
 </div>
}

