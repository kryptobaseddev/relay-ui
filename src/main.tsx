import {useEffect,useState,useRef,type CSSProperties} from 'react'
import {AccessPanel,SecureToggle} from './AccessPanel'
import {authorize,useVault,lockViews} from './access'
import {PinHost,pinShowing} from './PinPad'
import {createRoot} from 'react-dom/client'
import {Icon} from './Icon'
import {groups,lookup,commands,cards,type Category,sizes,type Size} from './catalog'
import {Inspector,Copy,Modal,Tool,ViewToggle,Sizes,Docs,Events,exportManifest,save} from './Studio'
import {reset,DemoCard,useEvents} from './simulator'
const labels:Record<string,string>={all:'All cards',favorites:'Favorites',...Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v[0]]))}
const p=new URLSearchParams(location.hash.slice(1)||document.querySelector('meta[name="relay-view"]')?.getAttribute('content')||'')
const stored=(k:string,backup:string)=>{try{return localStorage.getItem('relay-'+k)||backup}catch{return backup}}
const is=(obj:object,k:string|null)=>!!k&&Object.hasOwn(obj,k)
const initialGroup=p.get('group'),initialCard=p.get('id'),initialSize=p.get('size') as Size
const nav=[['Card library','grid'],['Documentation','book'],['Event log','terminal']]
function Logo(){
 return <div className="brand row"><svg width="34" height="35" viewBox="0 0 36 36" fill="none" aria-hidden="true">
  <path d="M1 23.5 18 32l17-8.5v4L18 36 1 27.5z" fill="#8468ec"/><path d="m1 15.7 17 8.5 17-8.5v4.5l-17 8.5-17-8.5z" fill="#ac91fb"/>
  <path d="m1 11.6 17-9 17 9-17 8.7z" fill="#cab6ff"/><path d="m10 11.6 8-4.3 8 4.3-8 4z" fill="#7657df"/>
 </svg>Relay</div>
}
function Studio(){
 const [page,view]=useState([1,3].includes(Number(p.get('page')))?Number(p.get('page')):0)
 const [section,choose]=useState(is(labels,initialGroup)?initialGroup!:'all')
 const [filter,search]=useState(p.get('q')||'')
 const [wire,toggle]=useState(p.get('wire')==='1')
 const [size,resize]=useState<Size>(sizes.includes(initialSize)?initialSize:'Medium')
 const [fav,saveFav]=useState(stored('fav','').split(',').filter(k=>is(lookup,k)))
 const [selected,select]=useState(is(lookup,initialCard)?initialCard!:'')
 const [contract,setMode]=useState(p.get('api')==='1')
 const [panel,show]=useState('')
 const [mobile,menu]=useState(false)
 const [theme,switchTheme]=useState(p.get('theme')==='light'||(!p.has('theme')&&stored('theme','dark')==='light')?'light':'dark')
 const [epoch,bump]=useState(0)
 const input=useRef<HTMLInputElement>(null)
 const events=useEvents()
 const v=useVault()
 const protectedCount=cards.filter(c=>v.isSecure(c.id)).length
 useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('relay-theme',theme);localStorage.setItem('relay-fav',fav.join(','))}catch{}},[theme,fav])
 function go(i:number){view(i);menu(false);window.scrollTo(0,0)}
 function pick(k:string){choose(k);search('');go(0)}
 function inspect(id:string,api=false){select(id);setMode(api)}
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if(pinShowing())return
   if(e.key==='Escape')menu(false)
   if(!selected&&!panel&&(e.key==='/'||((e.metaKey||e.ctrlKey)&&e.key==='k'))&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName||'')){
    e.preventDefault();go(0);setTimeout(()=>input.current?.focus())
   }
  }
  document.addEventListener('keydown',key);return ()=>document.removeEventListener('keydown',key)
 },[selected,panel])
 const params=new URLSearchParams({group:section,size,theme})
 if(page===1||page===3)params.set('page',String(page))
 if(selected){params.set('id',selected);params.set('api',contract?'1':'0')}
 if(filter)params.set('q',filter)
 if(wire)params.set('wire','1')
 const hash=params.toString()
 useEffect(()=>{try{history.replaceState(null,'','#'+hash)}catch{}},[hash])
 const matches=cards.filter(c=>(section==='all'||c.category===section||section==='favorites'&&fav.includes(c.id))&&filter.trim().toLowerCase().split(/\s+/).every(t=>[c.id,c.title,c.label,c.description,labels[c.category],...Object.keys(c.fields),...commands(c).map(([,f])=>f.write)].join(' ').toLowerCase().includes(t)))
 const item=(k:string,icon:string,count:number)=><button key={k} className={'side-link '+(!page&&section===k?'current':'')} onClick={()=>pick(k)}><Icon name={icon} size={18}/><span>{labels[k]}</span><small>{count}</small></button>
 const tabs=nav.map(([name,icon],i)=><button key={name} aria-current={i===page?'page':undefined} onClick={()=>go(i)}><Icon name={icon} size={17}/>{name}{i===2&&events.length>0&&<small>{events.length}</small>}</button>)
 function download(){
  const doc=document.documentElement.cloneNode(true) as HTMLElement
  doc.querySelector('#root')!.replaceChildren()
  doc.querySelectorAll('link[rel="preload"]').forEach(el=>el.remove())
  doc.querySelector('body')!.removeAttribute('style')
  const shared=new URLSearchParams(hash)
  if(section==='favorites')shared.set('group','all')
  doc.querySelector('meta[name="relay-view"]')!.setAttribute('content',shared.toString())
  save('Relay-Card-Library.html','<!DOCTYPE html>\n'+doc.outerHTML,'text/html')
 }
 return <>
 <div className="top">
  <button className="ib mobile" aria-label="Open menu" onClick={()=>menu(!mobile)}><Icon name="menu"/></button>
  <Logo/><nav className="nav">{tabs}</nav>
  <div className="rightBar row">
   <div className="searchbox row"><Icon name="search" size={17}/><input ref={input} aria-label="Search cards" placeholder="Search cards..." value={filter} onFocus={()=>view(0)} onChange={e=>{search(e.target.value);go(0)}} onKeyDown={e=>{if(e.key==='Escape'){search('');input.current?.blur()}}}/>{filter?<Tool icon="close" label="Clear search" act={()=>search('')}/>:<kbd>/</kbd>}</div>
   <Tool icon={theme==='dark'?'sun':'moon'} label="Toggle color theme" act={()=>switchTheme(theme==='dark'?'light':'dark')}/>
   <button className="btn share" onClick={()=>show('share')} aria-label="Share"><Icon name="link" size={17}/><span>Share</span></button>
  </div>
 </div>
 {mobile&&<div className="shade" onClick={()=>menu(false)}/>}
 <aside className={mobile?'open':''}>
  <div className="links">
  <nav className="drawer-nav">{tabs}</nav>
  <h4>Library</h4>
  {item('all','grid',cards.length)}
  {item('favorites','star',fav.length)}
  <button className={'side-link '+(page===3?'current':'')} onClick={()=>go(3)} aria-label="Access control"><Icon name="shield" size={18}/><span>Access control</span><small>{protectedCount}</small></button>
  <div className="rule"/>
  <h4>Categories</h4>
  {Object.entries(groups).map(([k,[,icon]])=>item(k,icon,cards.filter(c=>c.category===k).length))}
  </div>
  <div className="status spread"><div><div className="row"><i className="dot"/>Simulator</div><small>Local mock data</small></div><Tool icon="refresh" label="Reset simulator" act={()=>{show('reset');menu(false)}}/></div>
 </aside>
 <main>
  {page===3?<AccessPanel/>:page===1?<Docs open={k=>inspect(k,true)}/>:page===2?<Events go={()=>pick('all')}/>:<>
  <div className="toolbar spread">
   <div className="row title"><h1>{labels[section]}</h1><span>{matches.length}</span></div>
   <div className="row tools"><ViewToggle wire={wire} toggle={toggle}/><div className="divider"/><Sizes size={size} set={resize}/></div>
  </div>
  {matches.length?<div key={epoch} className={'catalog grid-'+size}>
   {matches.map(c=><div className="sample" key={c.id}>
    <DemoCard spec={c} size={size} wire={wire} inspect={()=>inspect(c.id)}/>
    <div className="caption spread">
     <button onClick={()=>inspect(c.id)} className="open-card" title={'Compare '+c.title+' sizes'}><span className="truncate">{c.title}</span><Icon name="expand" size={14}/></button>
     <div className="row"><SecureToggle c={c} compact/><Tool icon="star" label={(fav.includes(c.id)?'Unfavorite ':'Favorite ')+c.title} active={fav.includes(c.id)} act={()=>saveFav(fav.includes(c.id)?fav.filter(k=>k!==c.id):[...fav,c.id])}/><Tool icon="code" label={c.title+' I/O contract'} act={()=>inspect(c.id,true)}/></div>
    </div>
   </div>)}
  </div>:<div className="empty"><Icon name={filter?'search':'star'} size={32}/><h2>{filter?'No matches':'No favorites yet'}</h2><p>{filter?'Try another name, field or action.':'Use the star under any card to save it here.'}</p><button className="btn" onClick={()=>pick('all')}>View all cards</button></div>}
  </>}
 </main>
 {selected&&<Inspector c={lookup[selected]} initial={size} wire={wire} api={contract} close={()=>select('')}/>}
 {panel==='share'&&<Modal title="Share library" close={()=>show('')}>
  <div className="modal-scroll sharing"><p>Send the standalone HTML to anyone. It includes the interactive library, four sizes and all contracts. It opens offline with fresh mock data. PINs, users, access settings and activity stay out of the export.</p>
   <button className="btn primary" onClick={download}><Icon name="download" size={18}/>Download interactive HTML</button>
   <h3>Developer handoff</h3><p>Export the card specifications with layout rules, sample inputs, endpoints and command names.</p>
   <button className="btn" onClick={()=>exportManifest()}><Icon name="code" size={18}/>Download JSON catalog</button>
   {location.protocol!=='file:'&&<><h3>Link to this view</h3><p>Links keep the view settings. Access follows the site’s privacy settings. Favorites stay on each browser.</p><Copy text={location.href} title="Copy view link"/></>}
  </div></Modal>}
 {panel==='reset'&&<Modal title="Reset simulator?" close={()=>show('')}><div className="modal-scroll"><p>Restore every sample and clear the session log. PIN users, access settings, activity and favorites will stay.</p><div className="row"><button className="btn" onClick={()=>show('')}>Cancel</button><button className="btn primary" onClick={async()=>{if(v.users.length&&!await authorize('access','Reset simulator',true))return;lockViews();reset();bump(epoch+1);show('')}}>Reset simulator</button></div></div></Modal>}
 </>
}
createRoot(document.getElementById('root')!).render(<><Studio/><PinHost/></>)

