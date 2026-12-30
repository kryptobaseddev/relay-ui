// Drives the built library in real browsers. Run after "npm run build:lib".
import {build} from 'esbuild'
import {expected} from './changed-since-1.3.0.mjs'
import {createRequire} from 'node:module'
import {readFileSync as read,writeFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const pw=createRequire(import.meta.url)(process.env.PLAYWRIGHT??'playwright')
const out='dist/browser-test';mkdirSync(out,{recursive:true})
const app=await build({entryPoints:['tests/host.tsx'],bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
const own=':root{--accent:red;--card:lime;--border:blue;--muted:red;--text:red;--bg:red}body{margin:0;font:16px Georgia;color:#eee;background:#111}h1{font-size:30px;margin:10px;letter-spacing:3px}button{padding:3px 9px;border:2px solid red}small{font-size:11px}#root{padding:16px}#grid{display:grid;gap:12px;margin-top:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}'
for(const [name,css] of [['host',''],['both',read('dist/lib/styles.css','utf8')]])
  writeFileSync(out+'/'+name+'.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><style>@layer host{'+own+'}</style><div id="root"></div><script>'+app.outputFiles[0].text.replace(/<\/script/g,'<\\/script')+'</script>')
const page=(name,query='')=>pathToFileURL(out+'/'+name+'.html').href+query
let good=0,bad=0
const ok=(name,pass,extra='')=>{if(pass)good++;else{bad++;console.log('FAIL',name,extra)}}
for(const engine of (process.env.BROWSERS??'chromium,webkit').split(',')){
  const browser=await pw[engine].launch()
  const look=async name=>{const p=await browser.newPage();await p.goto(page(name));await p.waitForSelector('#host-h1');const r=await p.evaluate(()=>['#host-h1','#host-button','#host-small','body','html'].map(s=>{const c=getComputedStyle(document.querySelector(s));return [...c].filter(k=>!k.startsWith('--')&&!/size|width|height|origin|inset/.test(k)).map(k=>c.getPropertyValue(k)).join()+c.fontSize}).join());await p.close();return r}
  ok(engine+' host page looks the same',await look('host')===await look('both'))
  for(const [width,height,size,touch,theme] of [[320,700,'Medium',true,'dark'],[402,874,'Compact',true,'light'],[402,874,'Medium',true,'dark'],[820,1100,'Medium',true,'light'],[1440,960,'Large',false,'dark'],[1440,960,'Small',false,'dark']]){
    const name=[engine,width,size].join(' ')
    const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch})
    const p=await context.newPage();p.setDefaultTimeout(6000)
    const errors=[];p.on('pageerror',e=>errors.push(String(e)))
    const press=l=>touch?l.tap():l.click(),keypad=p.locator('dialog.pin-dialog'),gone=()=>keypad.waitFor({state:'detached'})
    const pin=async code=>{for(const n of code)await press(keypad.getByRole('button',{name:n,exact:true}));await press(keypad.getByRole('button',{name:'Check PIN'}))}
    const focus=()=>p.evaluate(()=>document.activeElement?.getAttribute('aria-label')??document.activeElement?.tagName)
    // A server the test can hold still.
    let answer,commands=0,checks=0,lost=false
    await p.route('https://hub.test/**',async r=>{
      const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
      if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:cors})
      if(r.request().url().endsWith('/commands')){commands++;if(lost)return r.fulfill({status:504,headers:cors,json:{code:'OUTCOME_UNKNOWN'}});return r.fulfill({headers:cors,json:{revision:99,at:new Date().toISOString(),state:{...await p.evaluate(()=>window.lockSeed),locked:false}}})}
      checks++;await new Promise(f=>{answer=f});await r.fulfill({headers:cors,json:{grant:'G1'}}).catch(()=>{})
    })
    try{
      await p.goto(page('both','?size='+size+'&theme='+theme));await p.waitForSelector('[data-card=big-nas]')
      ok(name+' no sideways scroll',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      const cut=await p.evaluate(()=>[...document.querySelectorAll('.relay .card')].filter(e=>e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2).map(e=>e.dataset.card));ok(name+' nothing cut off',!cut.length,cut)
      ok(name+' no card failed',await p.locator('[data-error]:not([data-error=""])').count()===0)
      // A drawn camera shows and loads nothing before the PIN.
      ok(name+' own camera stays hidden',!(await p.locator('[data-door=porch]').innerText()).includes('SECRET')&&!(await p.evaluate(()=>window.log)).includes('subscribe porch'))
      if(size!=='Small'){
        await press(p.locator('[data-door=porch]').getByRole('button',{name:'Unlock view, Porch'}));await pin('2580');await gone()
        await p.locator('[data-door=porch]').getByText('SECRET').waitFor();ok(name+' own camera opens',true)
        const front=p.locator('[data-door=front]'),unlock=front.getByRole('button',{name:'Unlock door, Front door',exact:true})
        ok(name+' doors have their own names',await p.getByRole('button',{name:'Unlock door, Back door',exact:true}).count()===1)
        await unlock.focus();await press(unlock);await keypad.waitFor()
        const box=await keypad.boundingBox(),x=await keypad.getByRole('button',{name:'Cancel PIN entry'}).boundingBox()
        ok(name+' keypad fits',box.x>=0&&box.y>=0&&box.x+box.width<=width&&box.y+box.height<=height)
        ok(name+' close is top right',x.x>box.x+box.width*.7&&x.y<box.y+70)
        ok(name+' keys fit a finger',Math.min(...await keypad.locator('button.digit').evaluateAll(l=>l.map(e=>Math.min(e.getBoundingClientRect().width,e.getBoundingClientRect().height))))>=44)
        await pin('1111');await keypad.getByText('PIN not accepted. 2 tries left.').waitFor();ok(name+' wrong PIN changes nothing',!(await p.evaluate(()=>window.sent)).length)
        // Enter types the focused digit.
        await keypad.getByRole('button',{name:'7',exact:true}).focus();await p.keyboard.press('Enter');ok(name+' Enter types a digit',await keypad.getByRole('img',{name:'1 of 4 digits entered'}).count()===1)
        await press(keypad.getByRole('button',{name:'Reset'}));await pin('2580');await gone()
        const lock=front.getByRole('button',{name:'Lock door, Front door',exact:true});await lock.waitFor();await p.waitForTimeout(80)
        ok(name+' right PIN unlocks once',JSON.stringify(await p.evaluate(()=>window.sent))==='[["front",{"locked":false}]]')
        ok(name+' focus returns to the door',await focus()==='Lock door, Front door',await focus())
        // Closing during the check always means no, whatever the server answers later.
        for(const way of ['escape','button','browser']){
          const before=checks,slow=p.locator('[data-door=slow]').getByRole('button',{name:'Unlock door, Slow door',exact:true})
          await press(slow);await keypad.waitFor();await pin('2580');for(let i=0;i<40&&checks===before;i++)await p.waitForTimeout(25)
          ok(name+' check is running '+way,checks===before+1)
          if(way==='escape')for(let i=0;i<4;i++)await p.keyboard.press('Escape')
          else if(way==='button')await press(keypad.getByRole('button',{name:'Cancel PIN entry'}))
          else await p.evaluate(()=>document.querySelector('dialog').close())
          await gone();answer();await p.waitForTimeout(500)
          ok(name+' no command after closing by '+way,commands===0)
          ok(name+' door still locked '+way,await slow.count()===1)
        }
        { // The same door does open when nobody closes the keypad.
          const before=checks;await press(p.locator('[data-door=slow]').getByRole('button',{name:'Unlock door, Slow door',exact:true}));await keypad.waitFor();await pin('2580')
          for(let i=0;i<40&&checks===before;i++)await p.waitForTimeout(25)
          answer();await p.locator('[data-door=slow]').getByRole('button',{name:'Lock door, Slow door',exact:true}).waitFor();ok(name+' the right PIN sends one command',commands===1,commands+' commands')
          // Nobody knows what the door did, so the card says so and sends nothing again.
          const again=checks;lost=true;await press(p.locator('[data-door=slow]').getByRole('button',{name:'Lock door, Slow door',exact:true}));await keypad.waitFor();await pin('2580')
          for(let i=0;i<40&&checks===again;i++)await p.waitForTimeout(25)
          answer();await p.locator('[data-door=slow]').getByText('Look at the device before you try again.').waitFor();ok(name+' an unknown outcome is said',commands===2,commands+' commands')
        }
        // A confirmation says what it does, and ends when the door changes.
        const plain=p.locator('[data-cell=lock]');await press(plain.getByRole('button',{name:'Unlock door, Front door',exact:true}));await plain.getByText('Unlock door?').waitFor()
        await p.evaluate(()=>window.setLock(false));await plain.getByRole('button',{name:'Lock door, Front door',exact:true}).waitFor();ok(name+' confirmation ends when the door changes',await plain.getByText('door?').count()===0)
        await press(plain.getByRole('button',{name:'Lock door, Front door',exact:true}));await plain.getByText('Lock door?').waitFor();await press(plain.getByRole('button',{name:'Confirm'}));await plain.getByText('Locked',{exact:true}).waitFor();ok(name+' confirmation does what it says',true)
        // A new PIN that is already being saved is still reported after closing.
        await p.evaluate(()=>{window.result=window.enrollPin({title:'New PIN',subject:'Home',name:'Al',length:4,create:()=>new Promise(r=>{window.saved=()=>r('al')})})})
        await press(keypad.getByRole('button',{name:'Continue'}));await pin('2580');await pin('2580');await p.waitForFunction(()=>window.saved);await p.keyboard.press('Escape');await gone()
        ok(name+' saved PIN is reported',await p.evaluate(()=>{window.saved();return window.result})==='al')
        await p.evaluate(()=>{window.result=window.enrollPin({title:'New PIN',subject:'Home',name:'Bo',length:4,create:async()=>'bo'})})
        await press(keypad.getByRole('button',{name:'Continue'}));await pin('2580');await pin('2580');await p.locator('dialog.is-good').waitFor();await p.keyboard.press('Escape');await gone()
        ok(name+' saved PIN is reported during the success message',await p.evaluate(()=>window.result)==='bo')
        // A keypad opened by the host gives focus back to the host.
        await p.locator('#host-button').focus();await p.evaluate(()=>{window.requestPin({title:'Host',subject:'Host',profiles:[{id:'1',name:'Sam',length:4}],verify:async()=>({ok:true})})});await keypad.waitFor();await p.keyboard.press('Escape');await gone()
        ok(name+' focus returns to the host',await p.evaluate(()=>document.activeElement?.id)==='host-button',await focus())
        // A lamp that reports 0 while off can be switched on.
        await p.evaluate(()=>{window.sent.length=0});const lampCard=p.locator('[data-door=lamp]');await press(lampCard.getByRole('switch'));await lampCard.locator('[role=switch][aria-checked=true]').waitFor();ok(name+' lamp at 0 switches on',true)
        // The built-in slider: one drag, one value, and the keyboard keeps its place.
        for(const [id,extra] of [['lamp',false],['safe',true]]){
          const s=p.locator('[data-door='+id+'] input[type=range]');await s.scrollIntoViewIfNeeded();await p.evaluate(()=>{window.sent.length=0});await s.focus()
          for(let i=0;i<3;i++)await p.keyboard.press('ArrowRight')
          if(extra){await keypad.waitFor();await pin('2580');await gone()}
          const top=await p.evaluate(()=>scrollY);await p.waitForTimeout(600)
          ok(name+' '+id+' slider sends once',(await p.evaluate(()=>window.sent.length))===1,JSON.stringify(await p.evaluate(()=>window.sent)))
          ok(name+' '+id+' slider keeps focus',await p.evaluate(id=>document.activeElement?.closest('[data-door]')?.dataset.door===id&&document.activeElement.type==='range',id),await focus())
          ok(name+' '+id+' page does not jump',Math.abs(await p.evaluate(()=>scrollY)-top)<2)
        }
        if(!touch){
          const s=p.locator('[data-door=lamp] input[type=range]');await p.evaluate(()=>{window.sent.length=0});const b=await s.boundingBox()
          await p.mouse.move(b.x+b.width*.3,b.y+b.height/2);await p.mouse.down();for(const f of [.4,.5,.6,.7])await p.mouse.move(b.x+b.width*f,b.y+b.height/2);await p.mouse.up();await p.waitForTimeout(500)
          ok(name+' one drag sends once',(await p.evaluate(()=>window.sent.length))===1)
        }
        await press(p.locator('[data-door=back]').getByRole('button',{name:'Unlock door, Back door',exact:true}));await keypad.waitFor();ok(name+' next request opens',true);await p.keyboard.press('Escape');await gone()
        // One drag, one value.
        await p.evaluate(()=>{window.sent.length=0})
        const range=p.locator('[data-door=level] input');for(const v of ['62','47','29','12'])await range.fill(v)
        await p.waitForTimeout(500);ok(name+' own slider sends once',JSON.stringify(await p.evaluate(()=>window.sent))==='[["level",{"value":12}]]',JSON.stringify(await p.evaluate(()=>window.sent)))
        if(touch){
          const sw=p.locator('[data-cell=toggle] [role=switch]'),was=await sw.getAttribute('aria-checked');await sw.scrollIntoViewIfNeeded()
          const b=await sw.boundingBox();await p.touchscreen.tap(b.x+b.width/2,b.y-7);ok(name+' a near touch still counts',await sw.getAttribute('aria-checked')!==was)
          // No control may take a touch meant for its neighbour.
          const wrong=await p.evaluate(()=>[...document.querySelectorAll('.relay .card button:not(:disabled)')].flatMap(e=>{
            e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),hit=[]
            for(const [i,j] of [[.08,.5],[.92,.5],[.5,.12],[.5,.88]]){const t=document.elementFromPoint(r.left+r.width*i,r.top+r.height*j)?.closest('button');if(t&&t!==e)hit.push((e.ariaLabel||e.textContent)+' > '+(t.ariaLabel||t.textContent))}return hit}))
          ok(name+' touch areas do not overlap',!wrong.length,[...new Set(wrong)].slice(0,8).join('; '))
        }
      }
      if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+name.replace(/ /g,'-')+'.png',fullPage:true})
    }catch(e){ok(name+' run',false,String(e).slice(0,600))}
    ok(name+' no page errors',!errors.length,errors.join().slice(0,300));await context.close()
  }
  for(const size of ['Small','Compact','Medium','Large'])for(const width of [320,402]){ // Every card on a phone.
    const name=[engine,width,size,'touch'].join(' '),context=await browser.newContext({viewport:{width,height:874},hasTouch:true,isMobile:true}),p=await context.newPage()
    for(const more of ['','&foot']){
      await p.goto(page('both','?board&size='+size+more))
      // Each control owns the whole 44 px square around its middle, so no two areas can overlap there.
      const small=await p.evaluate(()=>[...document.querySelectorAll('.card :is(button,select,input,[role=slider]):not(:disabled,.ports *,[type=checkbox],[type=number])')].flatMap(e=>{
        if(!e.checkVisibility())return []
        e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
        const lost=[-21,-10,0,10,21].flatMap(i=>[-21,-10,0,10,21].map(j=>[i,j])).filter(([i,j])=>{const hit=document.elementFromPoint(x+i,y+j);return !hit||!(e.contains(hit)||hit.closest('label')?.contains(e))})
        return lost.length?[e.closest('.card').dataset.card+' '+(e.ariaLabel||e.textContent)+' '+Math.round(r.width)+'x'+Math.round(r.height)+' at '+lost[0]]:[]}))
      ok(name+more+' every control gets 44 px of its own',!small.length,small.length+': '+small.join('; '))
      if(!more&&size==='Medium')ok(name+' the bar keeps round ends',await p.evaluate(()=>getComputedStyle(document.querySelector('[data-card=slider] .range')).borderRadius)==='3.5px / 22px')
      if(more){await p.locator('[data-card=memory]').getByRole('button',{name:'Details, Memory usage'}).tap();ok(name+' Details opens',await p.evaluate(()=>window.opened.join())==='memory')}
      ok(name+more+' nothing cut off',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.card')].every(e=>e.scrollHeight<=e.clientHeight+2&&e.scrollWidth<=e.clientWidth+2)))
    }
    await context.close()
  }
  { // Connected cards: gaps, read only, a lost line and a tall container.
    const name=engine+' connected',context=await browser.newContext({viewport:{width:820,height:900}}),p=await context.newPage();p.setDefaultTimeout(6000)
    const door=id=>p.locator('[data-door='+id+']'),sent=()=>p.evaluate(()=>JSON.stringify(window.sent)),height=id=>door(id).locator('.card').evaluate(e=>e.getBoundingClientRect().height)
    try{
      await p.goto(page('both','?wired&size=Large'))
      await door('gap').getByText('Brightness Unknown').waitFor();ok(name+' a gap is Unknown, not an error',true)
      await door('gap').getByRole('switch').click();await door('gap').locator('[aria-checked=false]').waitFor();ok(name+' the rest still works',await sent()==='[["gap",{"on":false}]]',await sent())
      await p.evaluate(()=>{window.sent.length=0});await door('pushy').getByRole('button',{name:'Read only'}).click()
      await door('draft').getByRole('slider').fill('30');await p.evaluate(()=>window.freeze());await p.waitForTimeout(500)
      ok(name+' read only sends nothing, a waiting value included',await sent()==='[]',await sent());ok(name+' read only has no controls',await door('draft').locator('button,input,select,[tabindex]').count()===0)
      await door('lost').getByText('The line went dead.').waitFor();ok(name+' a lost line ends the claim that a reading is current',/Unconfirmed · just now/.test(await door('lost').innerText())&&!/Checked/.test(await door('lost').innerText()))
      await door('lost').getByRole('button',{name:'Details, Lost'}).click();ok(name+' Details still opens',await p.evaluate(()=>window.opened.join())==='lost')
      ok(name+' the controls of a lost card rest',await door('lost').getByRole('slider').evaluate(e=>!!e.closest('[inert]')))
      ok(name+' fill',Math.abs(await height('tall')-480)<1&&Math.abs(await height('plain')-480)<1&&await height('low')===300,[await height('tall'),await height('plain'),await height('low')].join())
      ok(name+' a set kept from before sends nothing once read only',await p.evaluate(()=>{window.sent.length=0;window.keep('on',true);return window.sent.length})===0)
      ok(name+' a dial without a target cannot be moved',await door('dial').locator('[role=slider],[tabindex]').count()===0)
      ok(name+' no Details while the view is hidden',await door('vault').getByRole('button',{name:'Details, Front porch'}).count()===0)
      await door('vault').getByRole('button',{name:/^Unlock view/}).click();await door('vault').getByRole('button',{name:'Details, Front porch'}).click();ok(name+' Details on an open protected view',await p.evaluate(()=>window.opened.at(-1))==='vault')
    }catch(e){ok(name+' run',false,String(e).slice(0,600))}
    await context.close()
  }
  { // A connected card that reuses a layout without one of its fields draws what 1.3.0 drew, except for the listed changes.
    const p=await browser.newPage(),drawn=expected(JSON.parse(read('tests/drawn-by-1.3.0.json','utf8')))
    await p.goto(page('both','?fewer&size=Medium'));await p.waitForSelector('[data-fewer] .card')
    const now=await p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('[data-fewer]')].map(e=>[e.dataset.fewer,e.innerHTML.replace(/<select.*?<\/select>/gs,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()])))
    const wrong=Object.entries(drawn).filter(([name])=>name.endsWith(' Medium')).filter(([name,text])=>now[name.replace(' Medium','')]!==text).map(([name])=>name+': '+now[name.replace(' Medium','')])
    ok(engine+' connected cards with fewer fields',!wrong.length&&Object.keys(now).length>150,wrong.length+': '+wrong.slice(0,6).join('; '));await p.close()
  }
  { // The buttons under a card are for fingers too.
    const name=engine+' 320 touch',context=await browser.newContext({viewport:{width:320,height:874},hasTouch:true,isMobile:true}),p=await context.newPage();p.setDefaultTimeout(6000)
    try{
      await p.goto(page('both','?wired&size=Medium'));await p.locator('[data-door=vault]').getByRole('button',{name:/^Unlock view/}).tap()
      for(const button of ['Hide now','Reconnect']){const {width,height}=await p.getByRole('button',{name:button}).boundingBox();ok(name+' '+button+' is 44 px high',width>=44&&height>=44,width+'x'+height)}
    }catch(e){ok(name+' run',false,String(e).slice(0,600))}
    await context.close()
  }
  for(const random of [true,false]){ // Plain HTTP on a home address: the browser itself leaves crypto.randomUUID out.
    const name=engine+(random?' plain HTTP':' no random numbers'),context=await browser.newContext(),p=await context.newPage();p.setDefaultTimeout(6000)
    try{
      await p.route('http://hub.home.test/**',r=>r.fulfill({contentType:'text/html',body:read(out+'/both.html','utf8')}))
      if(!random)await p.addInitScript(()=>Object.defineProperty(window,'crypto',{value:undefined}))
      await p.goto('http://hub.home.test/');const lampCard=p.locator('[data-door=lamp]');await lampCard.getByRole('switch').click()
      ok(name+' has no randomUUID',await p.evaluate(()=>!isSecureContext&&!window.crypto?.randomUUID))
      if(random){
        // No keypad and no request to the gateway, also with the app's own access. Nobody can trust what an HTTP page shows.
        const asked=[];p.on('request',r=>{if(r.url().includes('hub.test/'))asked.push(r.url())})
        for(const [id,control] of [['front','Unlock door, Front door'],['slow','Unlock door, Slow door'],['porch','Unlock view, Porch']]){
          await p.locator('[data-door='+id+']').getByRole('button',{name:control}).click();await p.locator('[data-door='+id+']').getByText('PINs need HTTPS').waitFor()}
        await p.locator('[data-door=safe] input[type=range]').fill('30');await p.locator('[data-door=safe]').getByText('PINs need HTTPS').waitFor()
        ok(name+' never asks for a PIN',!asked.length&&await p.locator('dialog').count()===0&&await p.evaluate(()=>window.sent.every(([id])=>id==='lamp')),asked.join())
      }
      if(random){ // An app that opens the keypad itself keeps working, with one warning that names nobody.
        const said=[];p.on('console',m=>{if(m.type()==='warning')said.push(m.text())})
        for(let i=0;i<2;i++){
          await p.evaluate(()=>{window.result=window.requestPin({title:'Host title 77',subject:'Attic',profiles:[{id:'1',name:'Robin',length:4}],verify:async()=>({ok:true,message:'',remaining:3,lockedUntil:0})})})
          await p.locator('dialog.pin-dialog').waitFor();for(const n of '2580')await p.keyboard.press(n);await p.keyboard.press('Enter')
          ok(name+' an own keypad still works',await p.evaluate(()=>window.result)==='1');await p.locator('dialog').waitFor({state:'detached'})}
        await p.evaluate(()=>{window.enrollPin({title:'New',subject:'Attic',name:'Robin',length:4,create:async()=>'1'})});await p.locator('dialog.pin-dialog').waitFor();await p.keyboard.press('Escape')
        ok(name+' one warning, no secret',said.length===1&&/HTTPS/.test(said[0])&&/2\.0/.test(said[0])&&!/2580|Robin|Attic|77/.test(said[0]),JSON.stringify(said))
      }
      if(random){await lampCard.locator('[role=switch][aria-checked=true]').waitFor();ok(name+' sends the command',await p.evaluate(()=>window.sent.length)===1)}
      else{await lampCard.getByText('no safe random numbers').waitFor();ok(name+' sends nothing and says why',await p.evaluate(()=>window.sent.length)===0)}
    }catch(e){ok(name+' run',false,String(e).slice(0,600))}
    await context.close()
  }
  await browser.close()
}
console.log('Browser checks: '+good+' passed, '+bad+' failed.')
process.exitCode=bad?1:0
