import type { ReactNode } from 'react'
import type { State } from './transport.ts'

export const groups = {
  controls: ['Basic controls','sliders'], climate:['Climate','thermostat'], lighting:['Lighting','bulb'],
  energy:['Energy','bolt'], storage:['Storage & NAS','drive'], network:['Network','wifi'],
  security:['Security','shield'], media:['Media','music'], workflow:['Requests & tasks','inbox'],
  diagnostics:['Diagnostics','activity']
} as const
export type Category = keyof typeof groups
export const sizes = ['Small','Compact','Medium','Large'] as const
export type Size = typeof sizes[number]
export const scale = [
  [206,112,'Glance','Identity, essential state and a shortcut to details.'],
  [262,168,'Quick action','Primary value with the most useful control or a condensed chart.'],
  [330,232,'Standard','Full control surface or visualization with context and units.'],
  [480,300,'Expanded','Full surface plus supporting telemetry, secondary controls or configuration.']
] as const
export type Field = {
  initial: State[string]; help:string; unit?:string; min?:number; max?:number; step?:number
  options?:string[]; write?:string
  /** Display names, in the order of the options or list items. */
  labels?:string[]
}
/**
 * What a custom layout receives. `set` sends the declared action of one writable field.
 * With `readOnly`, draw no controls; `set` then does nothing. A field missing from `state` is unknown.
 */
export type CardContext = { spec:Spec; size:Size; state:State; set:(field:string,value:State[string])=>void; readOnly?:boolean }
export type CardParts = { glance:ReactNode; main:ReactNode; top?:ReactNode; extra?:ReactNode }
export type Spec = {
  id:string; title:string; category:Category; label:string; icon:string; accent:string
  description:string; anatomy:string[]; fields:Record<string,Field>
  /** Reuse a built-in layout under your own id, for example `storage`. */
  layout?:string
  /** Draw the card yourself. The frame, sizes, PIN protection and connection stay shared. */
  render?:(context:CardContext)=>CardParts
  /** While secured, hide readings until a PIN opens the view. On by default for cameras, sensors and cards you draw yourself. */
  protectView?:boolean
  /** For a card with its own `render` in ConnectedCard: it can handle a state with missing fields. Built-in layouts always can. */
  partialState?:boolean
}
/** The built-in layout a card uses. */
export const layoutOf=(c:Spec)=>c.layout??c.id
const violet='#ad97ff', gold='#ffbf62', green='#50ddac', blue='#6eabff', coral='#ff897c', cyan='#5ed7e6', pink='#ef91d4'
const field=(initial:State[string],help:string,unit?:string):Field=>({initial,help,unit})
const num=(initial:number,help:string,unit:string,min:number,max:number,step=1,write?:string):Field=>({initial,help,unit,min,max,step,write})
const pct=(initial:number,help:string,write?:string)=>num(initial,help,'%',0,100,1,write)
const toggle=(initial:boolean,help:string,write='setPower'):Field=>({initial,help,write})
const pick=(initial:string,help:string,values:string,write?:string,labels?:string[]):Field=>({initial,help,options:values.split('|'),write,...(labels&&{labels})})
const samples=(initial:number[],help:string,unit:string,min:number|undefined=0):Field=>({...field(initial,help+' · oldest first, evenly spaced',unit),...(min!==undefined&&{min})})
function card(id:string,title:string,category:Category,label:string,icon:string,accent:string,description:string,anatomy:string,fields:Spec['fields']):Spec {
  return {id,title,category,label,icon,accent,description,anatomy:anatomy.split('|'),fields}
}
const on=()=>toggle(true,'Power state')
const quality=(v:number)=>v<51?'Good':v<101?'Moderate':'High'
export {quality}
export const cards:Spec[]=[
card('thermostat','Thermostat','climate','Living room','thermostat',violet,
 'Adjust a single HVAC setpoint in one-degree steps. The mode control switches between heating, cooling, automatic and idle operation.',
 'Target|Adjust target|Dial and mode|Indoor temperature and fan',{
 target:num(72,'Desired temperature','°F',60,86,1,'setTarget'), current:num(74,'Measured room temperature','°F',-40,150,0.1),
 mode:pick('Cool','HVAC mode','Cool|Heat|Auto|Off','setMode'),fan:pick('Auto','Fan behavior','Auto|On','setFan')}),
card('light','Dimmable light','lighting','Ceiling lights','bulb',gold,
 'Switch a light group on or off, dim it, or choose a color. The last nonzero brightness is restored when switching back on.',
 'Power|Brightness|Color swatches|Exact color and level',{
 on:on(),brightness:num(80,'Stored dimmer level','%',1,100,1,'setBrightness'),color:{...field('#ffbd60','Six-digit hex color'),write:'setColor'}}),
card('power','Power monitor','energy','Power usage','bolt',green,
 'Read instantaneous demand with a time-series area chart. Compare with the previous period. The time selector changes the visible window.',
 'Current load|Trend|History and range|Peak and average',{
 history:samples([0.7,0.75,0.63,0.9,1.25,1.03,1.31,1.15,1.8,1.66,1.92,2.5,2.12,2.28,1.58,1.72,1.41,1.55,1.34,1.67,1.89,1.67,2.24,2.15,2.64,3.15,2.95,3.5,3.31,2.56,2.91,2.39,2.2,2.17,1.85,2.35,2.19,2.51,2.27,2.58,2.48],'24-hour demand','kW'),change:num(-12.4,'Change vs. previous 24 hours','%',-100,1000,0.1)}),
card('camera','Camera feed','security','Front porch','camera',green,
 'Preview a camera with a privacy shutter. The simulator uses an original still image. Expand for inspection or switch privacy on to hide the frame.',
 'Feed state|Thumbnail|Full frame and privacy|Resolution and motion',{
 privacy:toggle(false,'Hide the camera feed','setPrivacy'),motion:field(false,'Latest motion flag'),resolution:field('1080p','Frame resolution'),frame:field('demo:porch','demo:porch or a site path ending in .png, .jpg or .webp')}),
card('storage','Storage capacity','storage','NAS storage','drive',violet,
 'Compare used and free space on a storage pool. Each colored section represents one workload, proportional to the total capacity.',
 'Used space|Allocation bar|Category legend|Free space and utilization',{
 capacity:num(12,'Usable pool capacity','TB',0.1,10000,0.1), media:num(4.2,'Movies, music and photos','TB',0,10000,0.1),
 backups:num(2.4,'Backup snapshots','TB',0,10000,0.1),other:num(1.8,'Other files','TB',0,10000,0.1)}),
card('player','Media player','media','Now playing','music',pink,
 'Control the selected speaker, seek within a track and step through a sample queue. Playback advances a simulated clock with no audio output.',
 'Track|Transport|Artwork and seek|Volume and zone',{
 track:pick('Afterglow','Selected item in the demo queue','Afterglow|Tidal Glass','selectTrack',['Lena North','Coastline']),playing:toggle(true,'Transport running','setPlaying'),
 elapsed:num(83,'Playhead','s',0,228,1,'seek'),volume:pct(54,'Output level','setVolume'),zone:field('Living room','Speaker group')}),
card('traffic','Network traffic','network','Network traffic','network',cyan,
 'Compare receive and transmit rates on a shared time axis. Both series use the same vertical scale.',
 'Downlink|Dual trace|Directional rates and range|Peak rates',{
 down:samples([36,42,32,68,57,82,60,39,48,39,86,92,75,82,56,58,90,75,105,117,98,67,74,123,116,92,100,82,94,86.4],'24-hour downlink','Mbps'),
 up:samples([11,17,12,28,34,24,20,17,12,18,31,26,21,16,27,29,16,33,40,31,29,25,18,15,22,29,17,21,13,18.2],'24-hour uplink','Mbps')}),
card('request','Request approval','workflow','Media request','inbox',gold,
 'Review a pending request and approve or deny it once. Reset the sample in the inspector to repeat the flow.',
 'Decision|Decision controls|Item and requester|Request ID and format',{
 item:field('Beyond Orion','Requested movie'),by:field('Alex Morgan','Requester'),decision:pick('Pending','Review status','Pending|Approved|Denied','decide'),ref:field('REQ-241','Request reference'),format:field('4K UHD','Requested quality')}),
card('download','Download progress','workflow','Downloads','download',blue,
 'Track a transfer, pause or resume it, and see the estimated time remaining. The simulator advances locally while running.',
 'Completion|Progress and pause|Transfer rate and ETA|Transferred and total',{
 file:field('Studio archive.zip','File name'),running:toggle(true,'Transfer active','setRunning'),progress:pct(64,'Transfer completion'),rate:num(18.5,'Running rate','MB/s',0.1,10000,0.1),total:num(128,'Total file size','GB',0.1,100000,0.1)}),
card('alarm','Alarm panel','security','Home alarm','shield',green,
 'Set home or away protection, or disarm the system. Use a PIN to confirm arming or disarming. Unsecured mode uses inline confirmation.',
 'Mode|Change mode|Protection status|Zone count and location',{
 mode:pick('Home','Protection mode','Home|Away|Disarmed','setMode'),zones:num(8,'Monitored zones','',1,100),area:field('Main house','Alarm partition')}),
card('cpu','CPU utilization','diagnostics','Processor','cpu',violet,
 'Inspect utilization across CPU cores. Bars compare individual cores, with the mean shown as the headline value.',
 'Average|Core bars|Core labels|Clock and temperature',{
 cores:samples([28,56,39,82,67,33,25,54],'Core utilization by index','%'),clock:num(3.6,'Clock speed','GHz',0,10,0.1),temp:num(58,'Package temperature','°C',-40,150)}),
card('switch','Switch ports','network','Office switch','switch',green,
 'Check an eight-port switch at a glance. Select a port to inspect its negotiated link speed and link state.',
 'Active links|Port map|Selected link|Power budget and model',{
 ports:field([1000,1000,0,100,1000,0,1000,2500],'Ports 1–8, zero indicates no link','Mbps'),watts:num(36,'PoE load','W',0,1000),model:field('Core 8 PoE','Device model')}),
card('fan','Fan speed','climate','Bedroom fan','fan',cyan,
 'Turn a ceiling fan on and select one of three speeds. Switching off keeps the speed preset.',
 'Power|Speed selector|Fan speed|Direction',{
 on:on(),speed:pick('Medium','Speed preset','Low|Medium|High','setSpeed'),direction:pick('Forward','Rotation','Forward|Reverse','setDirection')}),
card('humidity','Humidity gauge','climate','Greenhouse','droplet',blue,
 'Monitor relative humidity against a target band. Readings outside the band are flagged.',
 'Reading|Band marker|Target limits|Sensor and temperature',{
 value:pct(63,'Relative humidity'),low:pct(50,'Lower target'),high:pct(75,'Upper target'),temp:num(78,'Ambient temperature','°F',-50,150),sensor:field('Canopy','Sensor location')}),
card('air','Air quality','climate','Air quality','wind',green,
 'Compare a sensor index with three display bands. The demo groups values into good, moderate and high.',
 'Index|Band marker|Band labels|Particulate and CO₂ levels',{
 value:num(36,'Air quality index','AQI',0,500),dust:num(9,'PM2.5 concentration','µg/m³',0,10000),co2:num(458,'CO₂ concentration','ppm',0,50000)}),
card('warmth','Color temperature','lighting','Reading lamp','sun',gold,
 'Tune the lamp from warm amber to cool daylight. Switching off preserves the current temperature.',
 'Temperature|Warmth slider|Warm and cool limits|Power and location',{
 on:on(),value:num(3400,'Correlated color temperature','K',2200,6500,100,'setTemperature'),room:field('Study','Lamp location')}),
card('scenes','Scene selector','lighting','Light scenes','layers',pink,
 'Recall a named lighting preset for a group of fixtures. The selected preset remains highlighted.',
 'Scene|Preset picker|Icon grid|Group size and area',{
 scene:pick('Sunset','Active scene','Focus|Sunset|Movie|Night','recall'),count:num(6,'Lights in group','',1,100),area:field('Downstairs','Target area')}),
card('solar','Solar production','energy','Solar generation','solar',gold,
 'Compare hourly production totals in a column chart. Each bar is one interval of energy generation.',
 'Daily yield|Hourly bars|Time axis|Peak and panel count',{
 hourly:samples([0.1,0.5,1.2,2.3,2.9,4.2,4.6,4.3,3.8,3.2,2.1,1.6,0.9,0.4,0.1],'Hourly generation from 06:00','kWh'),panels:num(14,'Panel count','',1,1000)}),
card('battery','Battery level','energy','Home battery','battery',green,
 'Read remaining charge, power direction and available energy. Charge is divided into ten segments.',
 'Charge|Segmented meter|Direction and rate|Capacity and energy',{
 level:pct(78,'Available charge'),status:pick('Charging','Power direction','Charging|Idle|Discharging'),rate:num(2.2,'Power magnitude','kW',0,1000,0.1),capacity:num(13.5,'Usable capacity','kWh',0.1,10000,0.1)}),
card('outlet','Smart outlet','energy','Desk outlet','plug',gold,
 'Switch a metered outlet and compare active power with the energy already consumed today.',
 'Power state|Switch|Load and daily energy|Location and rating',{
 on:on(),load:num(138,'Demand when powered','W',0,5000),today:num(1.4,'Energy used today','kWh',0,1000,0.1),area:field('Office','Outlet location'),rating:field('15 A','Outlet rating')}),
card('raid','Drive health','storage','Disk array','server',green,
 'Spot a degraded disk in a four-bay pool. Select a bay for its health and temperature reading.',
 'Health|Bay strip|Drive telemetry|RAID and capacity',{
 temps:field([35,34,38,36],'Temperature for bays 1–4','°C'),health:field([99,98,96,98],'Health per bay, warning below 90','%'),raid:field('RAID 5','Array layout'),capacity:field('4 × 8 TB','Raw drives')}),
card('backup','Backup job','storage','Nightly backup','history',blue,
 'Run a backup immediately or pause and resume the current job. Progress completes in the simulator.',
 'Status|Run or pause|Destination and progress|Schedule and scope',{
 running:toggle(false,'Job executing','setRunning'),progress:pct(100,'Completion'),destination:field('Vault 02','Backup target'),schedule:field('02:00 daily','Next scheduled time'),scope:field('Home folder','Backup source')}),
card('volumes','Volume meters','storage','Storage volumes','database',violet,
 'Compare utilization across three logical volumes on the same percent scale.',
 'Highest usage|Bar comparison|Labeled volumes|Pool and redundancy',{
 usage:{...field([78,46,29],'Used space in Media, Archive and Shared','%'),labels:['Media','Archive','Shared']},pool:field('Pool A','Storage pool'),parity:field('Mirrored','Redundancy mode')}),
card('router','Router status','network','Gateway','router',blue,
 'Review uplink health, connected devices, network address and router uptime.',
 'Link state|Client count|Address and uptime|Provider and firmware',{
 online:field(true,'WAN reachability'),clients:num(24,'Client count','',0,10000),ip:field('192.168.1.1','LAN address'),uptime:field('18d 4h','Time since boot'),isp:field('Fiber','Access technology'),firmware:field('3.2.7','Software version')}),
card('wifi','Wi-Fi access','network','Guest network','wifi',cyan,
 'Toggle the guest network without revealing credentials. See the current radio and connected client count.',
 'Access|Enable switch|SSID and clients|Band and isolation',{
 on:on(),ssid:field('Relay Guest','Network name'),clients:num(3,'Clients while active','',0,1000),band:field('5 GHz','Radio band'),isolated:field(true,'Separate guest traffic')}),
card('latency','Latency chart','network','WAN latency','activity',gold,
 'Look for response-time spikes in recent measurements. The chart window can be narrowed without sending a device command.',
 'Last ping|Sparkline|History and range|Jitter and loss',{
 history:samples([13,12,15,9,16,13,12,17,15,22,18,15,11,12,18,42,14,13,11,10,15,18,15,13,12,13,16,12],'24-hour ping','ms'),loss:pct(0,'Packet loss'),jitter:num(2.3,'Observed jitter','ms',0,1000,0.1)}),

card('lock','Door lock','security','Front door','lock',green,
 'Check the bolt and confirm locking or unlocking with a PIN. When security is off, use inline confirmation.',
 'Bolt|Lock action|Verification|Battery and location',{
 locked:toggle(true,'Bolt engaged','setLocked'),battery:pct(89,'Lock battery'),area:field('Entry','Door location')}),
card('contact','Contact sensor','security','Garage door','door',blue,
 'Show the open or closed state of an entry contact and how long it has been in that state.',
 'Contact|State duration|Last transition|Signal and battery',{
 open:field(false,'Contact is open'),since:field('8:24 AM','Time of last transition'),duration:field('2h 18m','Current state duration'),signal:num(-58,'Radio level','dBm',-130,0),battery:pct(81,'Battery remaining')}),
card('motion','Motion timeline','security','Hallway motion','motion',gold,
 'Review movement across twelve five-minute intervals. Brighter blocks indicate more detections.',
 'Presence|Activity strip|Last detection|Battery and interval',{
 detected:field(false,'Motion now'),events:samples([0,2,3,1,0,0,5,2,1,0,0,0],'Detections in five-minute buckets','events'),last:field('18 min ago','Latest detection'),battery:pct(95,'Battery remaining')}),
card('volume','Volume control','media','Kitchen speaker','volume',pink,
 'Adjust volume or mute the output without changing its stored level.',
 'Volume|Level|Mute and range|Source and speaker group',{
 volume:pct(46,'Volume level','setVolume'),muted:toggle(false,'Silence output','setMuted'),source:field('Radio','Active source'),group:field('Kitchen','Speaker group')}),
card('source','Input selector','media','Family room TV','tv',blue,
 'Switch entertainment sources or power down the display. Inputs remain selectable when powered on.',
 'Source|Input picker|Display state|Resolution and sound',{
 on:on(),source:pick('HDMI 1','Input port','HDMI 1|HDMI 2|Apps','setSource'),resolution:field('3840 × 2160','Resolution'),audio:field('Soundbar','Audio output')}),
card('queue','Job queue','workflow','Processing queue','list',violet,
 'Pause or resume a group of jobs. The active job and two waiting items are listed in processing order.',
 'Run state|Active job|Ordered backlog|Throughput and workers',{
 running:toggle(true,'Worker queue enabled','setRunning'),first:field('Index library','First job'),second:field('Build previews','Second job'),third:field('Sync metadata','Third job'),workers:num(2,'Active workers when running','',1,64),rate:num(16,'Usual throughput','jobs/h',0,1000)}),
card('task','Checklist','workflow','Maintenance','check',green,
 'Complete individual steps of a routine. Progress is derived from the three checkboxes.',
 'Completed count|Progress|Interactive steps|Owner and due date',{
 disks:toggle(true,'Check disks','checkDisks'),firmware:toggle(false,'Review firmware','checkFirmware'),logs:toggle(false,'Export logs','checkLogs'),owner:field('Sam','Task owner'),due:field('Friday','Due date')}),
card('toggle','Binary switch','controls','Garden pump','power',green,
 'Switch a two-state relay. The command carries the desired state, so a repeated value is unambiguous.',
 'State|Switch|Relay status|Device and location',{
 on:toggle(false,'Relay enabled'),channel:field('Relay 03','Relay channel'),location:field('Garden','Location'),type:field('Dry contact','Output type')}),
card('slider','Range slider','controls','Window blinds','blinds',blue,
 'Move a cover to a percent-open position. Presets offer fully open, halfway and closed positions.',
 'Position|Range|Presets|Location and mechanism',{
 value:pct(65,'Opening','setPosition'),location:field('Bedroom','Window location'),kind:field('Roller','Blind style')}),
card('counter','Counter','controls','Guest count','plus',gold,
 'Increment or decrement the number of guests. Reset the count to zero when the room is empty.',
 'Count|Stepper|Reset|Limit and room',{
 value:num(6,'Current occupants','people',0,30,1,'setCount'),area:field('Studio','Monitored room')}),
card('number','Numeric input','controls','Watering time','timer',cyan,
 'Enter a whole number and commit with Apply or Enter. Invalid values stay local until corrected.',
 'Duration|Number entry|Validation range|Zone and frequency',{
 value:num(15,'Duration','min',1,120,1,'setDuration'),area:field('Front beds','Watering zone'),frequency:field('Daily','Run frequency')}),
card('tabs','Segmented tabs','controls','House mode','home',violet,
 'Choose exactly one occupancy preset. The panel explains which automation policy will apply.',
 'Mode|Segmented control|Policy|Scope and origin',{
 mode:pick('Home','Selected policy','Home|Away|Sleep','setMode'),area:field('Whole house','Area affected'),origin:field('Manual','Policy source')}),
card('memory','Memory ring','diagnostics','Memory usage','memory',cyan,
 'Compare allocated and available memory with a proportional ring and exact values.',
 'Percent|Used memory|Ring and legend|Capacity and swap',{
 used:num(10.4,'Allocated RAM','GB',0,10000,0.1),total:num(16,'Physical RAM','GB',0.1,10000,0.1),swap:num(0.4,'Swap usage','GB',0,10000,0.1)}),
card('thermal','Temperature history','diagnostics','Server rack','thermostat',coral,
 'Track thermal excursions using a line chart with an adjustable time window. A warning appears at the configured limit.',
 'Temperature|Sparkline|Alarm limit and history|Minimum and maximum',{
 history:samples([33,34,36,34,32,33,38,39,36,37,37,42,38,35,38,39,41,45,44,40,39,37,40,39],'24-hour telemetry','°C',-273),limit:num(48,'Alert threshold','°C',1,120)}),
card('health','Service status','diagnostics','Service health','activity',green,
 'Scan independent service checks. The summary counts passing checks and flags a degraded service.',
 'Passing count|Health summary|Service checks|Host and poll period',{
 api:{...field(true,'Hub API available'),labels:['Hub API']},index:{...field(true,'Indexer available'),labels:['Indexer']},sync:{...field(false,'Sync available'),labels:['Sync']},host:field('hub.local','Gateway host'),period:num(30,'Check interval','s',1,3600)}),
card('logs','Event list','diagnostics','System events','terminal',violet,
 'Inspect recent messages from a hub. The most recent item is listed first. The event log in the main navigation separately traces simulator commands.',
 'Last event|Recent messages|Event feed|Source and retention',{
 first:field('Backup completed','Newest entry'),second:field('Camera reconnected','Previous entry'),third:field('Client joined Wi-Fi','Oldest entry'),source:field('Hub 01','Log origin'),retention:field('7 days','Retention period')})
]
export const lookup=Object.fromEntries(cards.map(c=>[c.id,c])) as Record<string,Spec>
export const seed:Record<string,State>=Object.fromEntries(cards.map(c=>[c.id,Object.fromEntries(Object.entries(c.fields).map(([k,f])=>[k,f.initial]))]))
export const commands=(c:Spec)=>Object.entries(c.fields).filter(([,f])=>f.write)
export function rule(f:Field){
 if(f.options)return f.options.join(' / ')
 if(f.write==='setColor')return '#RRGGBB'
 if(!Array.isArray(f.initial)&&f.min!==undefined)return [f.min+'–'+f.max,f.unit,'· step '+f.step].filter(Boolean).join(' ')
 if(Array.isArray(f.initial))return f.initial.length+' samples'+(f.unit?' · '+f.unit:'')
 return typeof f.initial==='boolean'?'true / false':'1–128 characters'
}
/** Whether readings stay hidden while the card is protected. */
export const protectsView=(c:Spec)=>c.protectView??(!!c.render||layoutOf(c)==='camera'||!Object.hasOwn(lookup,layoutOf(c))||!commands(c).length)
/** Sliders, dials, steppers and colors send one value after the last movement. */
export function settles(c:Spec,action:string){
 const f=commands(c).find(([,f])=>f.write===action)?.[1]
 return !!f&&!f.options&&typeof f.initial!=='boolean'
}
const clean=(n:number)=>Number(n.toFixed(6))
/** The next allowed value above (1) or below (-1), also from a reading between two steps. */
export function nextStep(f:Field,value:number,direction:1|-1){
 const at=(value-(f.min??0))/(f.step||1)
 return stepAt(f,direction>0?Math.floor(at+1e-6)+1:Math.ceil(at-1e-6)-1)
}
/** The allowed value closest to a position, for a drag. */
export const nearestStep=(f:Pick<Field,'min'|'max'|'step'>,value:number)=>stepAt(f,Math.round((value-(f.min??0))/(f.step||1)))
function stepAt(f:Pick<Field,'min'|'max'|'step'>,count:number){
 const step=f.step||1,from=f.min??0
 // The highest step can lie below a maximum that is not a step itself.
 const last=f.max===undefined?Infinity:Math.floor((f.max-from)/step+1e-6)
 return clean(from+Math.min(last,f.min===undefined?count:Math.max(0,count))*step)
}
const onStep=(f:Field,v:number)=>!f.step||Math.abs((v-(f.min??0))/f.step-Math.round((v-(f.min??0))/f.step))<1e-6
/** Every field is required. With `partial`, a field may be left out: the card then says that it is unknown. */
export function validate(c:Spec,s:State,{partial=false}:{partial?:boolean}={}){
 const kind=layoutOf(c)
 const bad=(k:string):never=>{throw Error('Invalid '+k+' for '+c.title)}
 if(!s||typeof s!=='object'||Object.keys(s).some(k=>!Object.hasOwn(c.fields,k)))bad('fields')
 for(const [key,f] of Object.entries(c.fields)){
  const v=s[key]
  if(partial&&v===undefined)continue
  if(typeof v!==typeof f.initial)bad(key)
  if(typeof v==='string'&&(!v.trim()||v.length>128||(f.options&&!f.options.includes(v))))bad(key)
  // Devices report what they measure. Only a value someone sets must land on a step, see reduce.
  const off=kind==='light'&&key==='brightness'&&v===0&&s.on===false
  if(typeof v==='number'&&!off&&(!Number.isFinite(v)||v<(f.min??-Infinity)||v>(f.max??Infinity)))bad(key)
  if(Array.isArray(f.initial)&&(!Array.isArray(v)||!v.length||v.length>1000||!v.every(n=>Number.isFinite(n)&&n>=(f.min??-Infinity)&&n<=(f.max??Infinity)&&(f.unit!=='%'||n<=100))))bad(key)
 }
 if(kind==='traffic'&&s.down&&s.up&&(s.down as number[]).length!==(s.up as number[]).length)bad('sample count')
 if(kind==='raid'&&s.health&&s.temps&&(s.health as number[]).length!==(s.temps as number[]).length)bad('drive count')
 if(kind==='player'&&s.playing&&s.elapsed!==undefined&&s.elapsed===c.fields.elapsed.max)bad('playhead at end')
 if(kind==='storage'&&Number(s.media??0)+Number(s.backups??0)+Number(s.other??0)>Number(s.capacity)+1e-7)bad('allocation')
 if(kind==='memory'&&s.used>s.total)bad('used memory')
 if(kind==='humidity'&&s.low>=s.high)bad('target range')
 if(kind==='light'&&s.color!==undefined&&!/^#[0-9a-f]{6}$/i.test(String(s.color)))bad('color')
 if(kind==='camera'&&s.frame!==undefined&&s.frame!=='demo:porch'&&!/^\/[a-z0-9_/-]+\.(png|jpg|webp)$/i.test(String(s.frame)))bad('local frame path')
 if(kind==='camera'&&String(s.frame).startsWith('//'))bad('local frame path')
 if(['backup','download'].includes(kind)&&s.progress===100&&s.running)bad('finished job')
 return s
}
// What else has to be known before a field can change, because it limits the change or decides what it does.
const needs:Record<string,Record<string,string[]>>={
 player:{playing:['elapsed']},download:{running:['progress'],progress:['running']},backup:{running:['progress'],progress:['running']},
 humidity:{low:['high'],high:['low']},memory:{used:['total'],total:['used']},traffic:{down:['up'],up:['down']},raid:{health:['temps'],temps:['health']},
 storage:{media:['backups','other','capacity'],backups:['media','other','capacity'],other:['media','backups','capacity'],capacity:['media','backups','other']}
}
/** Whether enough is known to change a field. A choice from a list or a colour does not depend on the last one; a switch or a number does. */
export function canSet(c:Spec,s:State,key:string,wanted?:State[string]){
 const f=c.fields[key]
 if(!f||(s[key]==null&&typeof f.initial!=='string'))return false
 // What is known to be running can always be stopped.
 return wanted===false||(needs[layoutOf(c)]?.[key]??[]).every(k=>!Object.hasOwn(c.fields,k)||s[k]!=null)
}
/**
 * Pass the card itself for your own cards. A string looks up a built-in one.
 * Every field is required. With `partial`, fields may be missing and stay missing, and a change that depends on one is refused.
 */
export function reduce(card:string|Spec,state:State,action:string,args:State,{partial=false}:{partial?:boolean}={}){
 const c=typeof card!=='string'?card:Object.hasOwn(lookup,card)?lookup[card]:undefined
 if(!c)throw Error('Unknown card')
 const id=layoutOf(c),end=c.fields.elapsed?.max
 const key=commands(c).find(([,f])=>f.write===action)?.[0]
 if(!key||Object.keys(args).length!==1||!Object.hasOwn(args,key))throw Error('Unsupported action or arguments')
 const wanted=args[key]
 if(partial&&(wanted===undefined||!canSet(c,state,key,wanted)))throw Error('Not enough is known to change '+key+' for '+c.title)
 if(typeof wanted==='number'&&!onStep(c.fields[key],wanted))throw Error('Invalid '+key+' for '+c.title)
 const next={...state,...args}
 if(id==='request'&&(state.decision!=='Pending'||args.decision==='Pending'))throw Error('Choose Approve or Deny on a pending request')
 if(id==='player'&&key==='track')next.elapsed=0
 if(id==='player'&&key==='playing'&&next.playing&&next.elapsed!==undefined&&next.elapsed===end)next.elapsed=0
 if(id==='player'&&next.elapsed!==undefined&&next.elapsed===end)next.playing=false
 if(['download','backup'].includes(id)&&next.running&&state.progress===100)next.progress=0
 if(id==='light'&&key!=='on')next.on=true
 // Some lights report brightness 0 while off. On needs a visible level.
 if(id==='light'&&next.on&&next.brightness===0)next.brightness=c.fields.brightness.min||c.fields.brightness.step||1
 if(id==='volume'&&key==='volume')next.muted=false
 // The lines above can add a field that this card does not have, such as mute on a speaker without one.
 for(const k of ['elapsed','playing','progress','on','muted'])if(!Object.hasOwn(c.fields,k)&&!Object.hasOwn(state,k))delete next[k]
 return validate(c,next,{partial})
}

