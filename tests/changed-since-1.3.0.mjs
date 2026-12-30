// tests/drawn-by-1.3.0.json is the untouched text that 1.3.0 drew for each layout without one of its fields,
// for every case where it did not crash and did not print "undefined" or "NaN".
// These are the only differences now: the field, what 1.3.0 said, what is said now, and why.
const claim='nobody read this value, so the card claims nothing',label='a label or dot with nothing after it',unit='a unit without a number'
export const changes=[
  ['lock locked',' Lock door','','a button that could only fail'],
  ['lock locked','Unlocked','Unknown',claim],
  ['contact open','Closed','Unknown',claim],
  ['motion detected','Clear','Unknown',claim],
  ['router online','Offline','Unknown',claim],
  ['camera motion','No motion','Motion Unknown',claim],
  ['wifi isolated','Shared','Isolation Unknown',claim],
  ['request by',' Requested by','',label],
  ['battery status',' · 2.2',' 2.2',label],
  ['contact since',' Last change','',label],
  ['motion last',' Last movement ·','',label],
  ['thermal limit',' Limit °','',unit],
  ['outlet load','outlet W','outlet On',unit],
  ['battery level','%','Unknown',unit],
  ['download progress','%','Unknown',unit],
  ['backup progress','%','Unknown',unit]
]
/** Cards whose main value is not there. They look neutral. */
export const neutral=['lock locked','contact open','motion detected','router online','battery level','download progress','backup progress']
export function expected(drawn){
  const now={...drawn}
  for(const [field,was,is,why] of changes){
    const names=Object.keys(now).filter(name=>name.startsWith(field+' ')&&now[name].includes(was))
    if(!names.length)throw Error('No longer an exception: '+field+' ('+why+')')
    for(const name of names)now[name]=now[name].replace(was,()=>is)
  }
  return now
}
