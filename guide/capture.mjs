import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdirSync} from 'node:fs'

async function capture(browser,base,tiles){
 const page=await browser.newPage({viewport:{width:1100,height:788},deviceScaleFactor:2,reducedMotion:'reduce'})
 const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:2500})
 const shot=async(selector,name)=>{
   const a=page.locator(selector).first()
   await a.screenshot({path:tiles+'/'+name+'.png',animations:'disabled',timeout:4000})
 }
 const pin=async(code,delay=720)=>{await page.keyboard.type(code);await page.keyboard.press('Enter');await page.waitForTimeout(delay)}
 try{
   await page.goto(base+'/guide/print.html')
   await page.evaluate(()=>Promise.all(Array.from(document.images,i=>i.decode())))
   const blocks=await page.locator("section").all()
   for(const card of blocks)await shot('section[id="'+await card.getAttribute('id')+'"]',await card.getAttribute('id'))
   await page.setViewportSize({width:1190,height:940})
   await page.goto(base+'/dist/index.html#page=3&theme=dark')
   await click('Set up owner')
   await page.getByLabel('Profile name').fill('Jordan')
   await shot('.pin-dialog','setup')
   await click('Continue')
   await pin('0076',120)
   await page.keyboard.type('00')
   await shot('.pin-dialog','confirm')
   await pin('76')
   await click('Add user');await pin('0076')
   await page.getByLabel('Profile name').fill('Sage')
   await click('6 digits');await click('Continue');await pin('806921',100);await pin('806921')
   await shot('.access-page','dashboard')
   await page.locator('.side-link:has-text("Security")').click()
   await click('Unlock door')
   await page.locator('[aria-label="PIN user"]').selectOption({label:'Sage'})
   await page.keyboard.type('80')
   await shot('.pin-dialog','unlock')
   await pin('0000',420)
   await shot('.pin-dialog','failure')
   await pin('000000',420);await pin('000000',420)
   await shot('.pin-dialog','timeout')
   await page.locator('[aria-label="PIN user"]').selectOption({label:'Jordan'})
   await pin('0076')
   await click('Disarmed')
   await page.setViewportSize({width:700,height:400})
   await page.keyboard.type('00')
   await shot('.pin-dialog','landscape')
   await pin('76')
   await page.setViewportSize({width:1190,height:940})
   await click('Access control');await click('Activity')
   await shot('.activity-list','audit')
   return blocks.length
 }finally{await page.close()}
}

mkdirSync('guide/tiles',{recursive:true})
const browser=await chromium.launch()
try{await capture(browser,pathToFileURL(process.cwd()).href,resolve('guide/tiles'))}
finally{await browser.close()}
