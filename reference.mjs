import {groups} from './src/catalog.ts'
import {manifest} from './src/manifest.ts'
import {writeFileSync,mkdirSync} from 'node:fs'
const m=manifest()
const types=m.cards.filter(c=>c.commands).length
const wrap=value=>'\u0060'+value+'\u0060'
const table=(rows)=>rows.map(row=>'| '+row.join(' | ')+' |').join('\n')
const doc=['# Relay card reference',
'The '+m.cards.length+' components below use four size presets. '+types+' card types can issue device commands. The remaining '+(m.cards.length-types)+' consume data and support inspection. The same component renders the wireframe and the finished preview.',
'## Size conventions',
table([['Layout','Reference box','Priority'],['---','---','---'],...m.scale.map(s=>[s.name,s.width+' × '+s.height+' px',s.purpose])]),
'Reference dimensions exclude the caption. Grid cells can stretch or shrink. Compact and Small may hide secondary actions. Open a card name to compare it at every size.',
'## Reading a contract',
'The API below is a proposed adapter boundary. Every read returns a full snapshot. Every accepted command returns a newer snapshot. Actions take the new value of one field in an args object. A dash under Action denotes a read-only field. Each sample command starts from revision 0. Create a fresh request ID and use the latest revision before a real write.',
'Check the transport guide for reconnection, error handling and device authorization. The JSON export contains the full set of example envelopes.',
'## PIN protection',
'Every card accepts a secure flag. Door lock and Alarm panel start protected. The owner controls these flags and retry policy. PINs are personal 4, 6 or 8 digit strings. Three unsuccessful checks cause a 30-second cooldown by default. Use the access guide for user management, event tracking, connection rules and options.',
'## Index',
table([['Category','Components'],['---','---'],...Object.entries(groups).map(([k,[label]])=>[label,m.cards.filter(c=>c.category===k).map(c=>c.title).join(', ')])])]
for(const [key,[name]] of Object.entries(groups)){
 doc.push('## '+name)
 for(const c of m.cards.filter(c=>c.category===key)){
  doc.push('### '+c.title+' · '+wrap(c.id),c.description,
   '**Secure** '+(c.security.defaultSecure?'On':'Off')+' by default. When enabled, '+(c.security.protectView?'a PIN unlocks the view for 60 seconds'+(c.security.protectWrites?' and each change needs another PIN check':''):'a PIN confirms each change')+'.',
   table([['Small','Compact','Medium','Large'],['---','---','---','---'],c.anatomy]),
   wrap('GET '+c.read)+(c.commands?' and '+wrap('POST '+c.commands):' · read only'),
   table([['Field','Type','Meaning','Limits or units','Action'],['---','---','---','---','---'],...Object.entries(c.fields).map(([k,f])=>[wrap(k),wrap(f.type),f.help,f.constraint,f.write?wrap(f.write):'—'])]),
   '**Snapshot**','\u0060\u0060\u0060json\n'+JSON.stringify(c.snapshot,null,2).replace(/\[\s+([\d.,\s]+)\s+\]/g,(_,a)=>'['+a.replace(/\s+/g,' ').trim()+']')+'\n\u0060\u0060\u0060')
  if(c.commands)doc.push('**Independent command examples**','\u0060\u0060\u0060json\n[\n'+c.commandExamples.map(e=>'  '+JSON.stringify(e)).join(',\n')+'\n]\n\u0060\u0060\u0060')
 }
}
mkdirSync('reference',{recursive:true})
writeFileSync('reference/Card-reference.md',doc.join('\n\n')+'\n')
writeFileSync('reference/Relay-catalog.json',JSON.stringify(m,null,2)+'\n')

