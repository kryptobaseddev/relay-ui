import {cards,commands,scale,seed,sizes,rule,type Field,type Spec} from './catalog.ts'

export const fieldType=(f:Field)=>Array.isArray(f.initial)?'number[]':typeof f.initial

// These payloads illustrate independent actions against the original sample.
export function sampleValue(field:Field) {
  const v=field.initial
  if(field.options)return field.options.find(o=>o!==v)!
  if(typeof v==='boolean')return !v
  if(typeof v==='number')return v===field.max?field.min!:v+field.step!
  return '#95a7ff'
}

export function manifest(selection:Spec[]=cards){
  return {
    version:1,release:'1.2.0',
    access:{
      pinLengths:[4,6,8], pinFormat:'digit string',setup:'enter twice',roles:['Owner','Member'],
      attempts:{default:3,min:1,max:10},retrySeconds:{default:30,min:1,max:3600},
      readWindowSeconds:60,grantPath:'/api/entities/{id}/grants',
      credentials:'Verify at the gateway. Never include PINs in entity state or action arguments.'
    },
    endpoint:'/api/entities/{id}',
    protocol:{
      read:'GET a full snapshot',
      write:'POST one command to the entity /commands path. The reply is a full snapshot.',
      events:'subscribe() polls for a newer revision every five seconds by default.',
      concurrency:'Use the last accepted revision. Replace each example request ID with a fresh value.',
    },
    scale:sizes.map((name,i)=>({name,width:scale[i][0],height:scale[i][1],purpose:scale[i][3]})),
    cards:selection.map(c=>{
      const path='/api/entities/'+c.id
      const writable=commands(c)
      const fields=Object.fromEntries(Object.entries(c.fields).map(([key,f])=>[key,{
        ...f,type:fieldType(f),constraint:rule(f),access:f.write?'read-write':'read',
        ...(Array.isArray(f.initial)?{length:f.initial.length}:{})
      }]))
      return {
        ...c,fields,security:{
          configurable:true,defaultSecure:c.id==='lock'||c.id==='alarm',
          protectView:!writable.length||c.id==='camera',protectWrites:writable.length>0
        },read:path,commands:writable.length?path+'/commands':null,example:seed[c.id],
        snapshot:{revision:0,at:'2026-01-01T12:00:00.000Z',state:seed[c.id]},
        commandExamples:writable.map(([key,f])=>({
          action:f.write!,args:{[key]:sampleValue(f)},expectedRevision:0,requestId:'example-'+c.id+'-'+key
        }))
      }
    })
  }
}
