from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader
from pathlib import Path
import json,os
os.chdir(Path(__file__).resolve().parent)
for name,source in [('R','Arial'),('B','Arial Bold'),('M','Courier New'),('MB','Courier New Bold')]:
 candidates=[Path('/System/Library/Fonts/Supplemental')/(source+'.ttf'),
  Path('/usr/share/fonts/truetype/liberation2')/('Liberation'+('Mono' if name.startswith('M') else 'Sans')+'-'+('Bold' if name.endswith('B') else 'Regular')+'.ttf')]
 font=next((f for f in candidates if f.exists()),None)
 if not font:raise RuntimeError('Install Arial and Courier New, or Liberation fonts.')
 fm.registerFont(TTFont(name,str(font)))
W,H=680,905
x=38
r=W-x
w=r-x
ink='#171827'; sub='#56596C'; purple='#6842BF'; line='#DEDFEB'; ice='#F3F2FA'
c=Canvas('Relay-Card-Guide.pdf',pagesize=(W,H),pageCompression=1)
c.setTitle('Relay | Home hub card guide')
c.setSubject('42 card designs, four size presets, wireframes and device contracts')
c.setAuthor('Relay');c.setCreator('Relay Card Library')
def text(x,y,s,font='R',size=11,col=ink,right=False):
 c.setFillColor(HexColor(col));c.setFont(font,size)
 (c.drawRightString if right else c.drawString)(x,H-y,str(s))
def rect(x,y,w,h,bg,radius=0):
 c.setFillColor(HexColor(bg));c.roundRect(x,H-y-h,w,h,radius,stroke=0,fill=1)
def rule(y):rect(x,y,w,.7,line)
def wrap(t,width,font='R',size=11):
 out=[];s=''
 for a in t.split():
  v=(s+' '+a).strip()
  if fm.stringWidth(v,font,size)>width and s:out.append(s);s=a
  else:s=v
 if s:out.append(s)
 return out
def lines(x,y,t,width,font='R',size=11,col=ink,height=15):
 for s in wrap(t,width,font,size):
  text(x,y,s,font,size,col);y+=height
 return y
def image(name,y,width):
 img=ImageReader('tiles/'+name+'.png');iw,ih=img.getSize();height=ih/iw*width
 c.drawImage(img,(W-width)/2,H-y-height,width,height)
 return y+height
def link(name,x,y,ww,hh):
 c.linkRect('',name,(x,H-y-hh,x+ww,H-y),relative=0,thickness=0)
def head(page,label):
 for j,color in [(2,'#7852D5'),(1,'#A789ED'),(0,'#C4B1F5')]:
  p=c.beginPath();p.moveTo(x,H-27-j*5);p.lineTo(x+11,H-21-j*5);p.lineTo(x+22,H-27-j*5);p.lineTo(x+11,H-33-j*5);p.close();c.setFillColor(HexColor(color));c.drawPath(p,fill=1,stroke=0)
 text(x+30,37,'Relay','B',17)
 text(r,36,label,'B',10,purple,True)
 rule(53);rule(860)
 text(x,882,'HOME HUB    /    CARD LIBRARY','B',8.6,sub)
 if page>1:
  text(r-66,882,'Index','B',10,purple,True);link('index',r-110,865,53,25)
 text(r,882,str(page).zfill(2)+' / 48','MB',10,sub,True)
m=json.load(open('../reference/Relay-catalog.json'))
groups={'climate':'Climate','lighting':'Lighting','energy':'Energy','storage':'Storage & NAS','network':'Network','security':'Security','media':'Media','workflow':'Requests & tasks','controls':'Basic controls','diagnostics':'Diagnostics'}
grouped={k:[e for e in m['cards'] if e['category']==k] for k in groups}
c.bookmarkPage('index');c.addOutlineEntry('Library index','index')
head(1,'DESIGN REFERENCE     /     1.1.0')
text(x,110,'Home hub card library','B',37)
text(x,141,'42 card types    /    10 categories    /    4 sizes    /    Shared PIN access','R',16,sub)
image('intro',169,w+6)
text(x,358,'Find a component','B',20)
text(r,357,'Select a category to open its first card.','R',10.5,sub,True)
y=381;page=3
for key,label in groups.items():
 cards=grouped[key];rule(y)
 text(x,y+23,label,'B',11.5,purple)
 text(x+121,y+23,'  ·  '.join(cc['title'] for cc in cards),'R',min(10.3,10.3*408/fm.stringWidth('  ·  '.join(cc['title'] for cc in cards),'R',10.3)))
 text(r,y+23,str(page).zfill(2)+'–'+str(page+len(cards)-1).zfill(2),'MB',10,sub,True)
 link(cards[0]['id'],x,y,w,37)
 page+=len(cards);y+=38
rect(x,778,246,58,ice,8);rect(x+256,778,w-256,58,ice,8)
text(x+14,801,'Reading the specification','B',12);text(x+14,819,'Layouts and commands','R',10,sub)
text(x+230,811,'02','MB',10,purple,True);link('guide',x,778,246,58)
text(x+270,801,'PIN access and releases','B',12);text(x+270,819,'People, keypad, activity and GitHub','R',10,sub)
text(r-14,811,'45–48','MB',10,purple,True);link('pin-access',x+256,778,w-256,58)
c.showPage()
c.bookmarkPage('guide');c.addOutlineEntry('Reading the specification','guide');head(2,'USING THE LIBRARY')
text(x,103,'Reading the specification','B',29)
lines(x,131,'Each card uses one entity snapshot. The four layouts change how much of that state is visible. Controls in the interactive catalog update every preview of the same entity.',w,'R',12,sub,17)
text(x,192,'Choose a layout','B',17)
y=211
for sz in m['scale']:
 rule(y);text(x,y+20,sz['name'],'B',11.5)
 text(x+84,y+20,str(sz['width'])+' × '+str(sz['height'])+' px','MB',10,sub)
 lines(x+202,y+20,sz['purpose'],w-202,'R',10.8,ink,13)
 y+=42
lines(x,398,'The dimensions are reference sizes. The grid stretches each track to fit. A wireframe uses the same controls and outline boxes to show the header, body and optional detail row.',w,'R',11.3,sub,16)
text(x,464,'Trace a command','B',17)
lines(x,490,'The included HTTP adapter reads from /api/entities/{id}. The gateway returns a complete state, a revision number and a UTC timestamp. Write a command to the same path with /commands appended.',w,'R',11.5,ink,16)
rect(x,538,w,92,'#1C1C29',9)
for i,st in enumerate(['POST /api/entities/thermostat/commands','{ "action": "setTarget", "args": { "target": 73 },','  "expectedRevision": 7, "requestId": "review-003" }']):
 text(x+16,563+i*22,st,'MB' if i==0 else 'M',11,'#C9B3FF' if not i else '#F3F3FA')
for i,(label,desc) in enumerate([
('Read','Check names, types, ranges and units before rendering. Each write changes the field named in its args. Use a new request ID per intent.'),
('Reconcile','Replace local values with the accepted snapshot. Reject older revisions. On a 409 conflict, reload the current state before another command.'),
('Connect','The demo is local. The camera uses a still and the player is silent. Live devices require a gateway, authorization and adapter tests.')]):
 v=673+i*65;text(x,v,label,'B',12,purple);lines(x+106,v,desc,w-106,'R',11.4,ink,16)
c.showPage()
page=3
for key,label in groups.items():
 for i,e in enumerate(grouped[key]):
  cid=e['id'];c.bookmarkPage(cid)
  if not i:c.addOutlineEntry(label,cid,level=0,closed=True)
  c.addOutlineEntry(e['title'],cid,level=1)
  head(page,label.upper()+'    /    '+cid)
  text(x,91,e['title'],'B',27)
  assert lines(x,114,e['description'],w,'R',11.3,sub,15)<=150
  bottom=image(cid,145,w)
  assert bottom<587,(cid,bottom)
  text(x,604,'Entity contract','B',16)
  text(r,604,'Read and write' if e['commands'] else 'Read only','B',10,purple,True)
  text(x,627,'GET  '+e['read'],'MB',10.4,ink)
  if e['commands']:text(r,627,'POST  '+e['commands'],'MB',10,purple,True)
  rect(x,640,w,24,ice,4)
  for dx,name in [(8,'Input'),(94,'Type'),(164,'Meaning'),(359,'Limits or units'),(489,'Action')]:text(x+dx,656,name,'B',9.7,sub)
  yy=664
  for name,f in e['fields'].items():
   a=wrap(f['help'],187,'R',9.5);b=wrap(f['constraint'],122,'R',9.5)
   row=max(25,12*max(len(a),len(b))+10)
   text(x+8,yy+16,name,'MB',9.2)
   text(x+94,yy+16,f['type'],'R',9.5,sub)
   for j,cell in enumerate(a):text(x+164,yy+16+j*12,cell,'R',9.5)
   for j,cell in enumerate(b):text(x+359,yy+16+j*12,cell,'R',9.5)
   text(x+489,yy+16,f.get('write','—'),'MB',9.2,purple if f.get('write') else sub)
   yy+=row;rule(yy)
  assert yy<=826,(yy,cid)
  cfg=e['security']
  guard='Camera view and changes' if cid=='camera' else '60-second view' if cfg['protectView'] else 'Each command'
  text(x,844,'SECURE   /   '+('ON' if cfg['defaultSecure'] else 'OFF')+' BY DEFAULT','B',9,purple)
  text(r,844,'When enabled     ·     '+guard+'     /     PIN guide 45–48','R',10,sub,True)
  link('pin-access',x,827,w,28)
  c.showPage()
  page+=1


def tile(name,left,y,width):
 img=ImageReader('tiles/'+name+'.png');iw,ih=img.getSize();height=ih/iw*width
 c.drawImage(img,left,H-y-height,width,height)
 return y+height
def intro(n,dest,title,deck):
 c.bookmarkPage(dest);c.addOutlineEntry(title,dest,level=0);head(n,'ACCESS CONTROL     /     1.1.0')
 text(x,97,title,'B',27)
 assert lines(x,125,deck,w,'R',11.8,sub,16)<166
def note(left,y,heading,body,width):
 text(left,y,heading,'B',13,purple)
 return lines(left,y+21,body,width,'R',11.2,ink,15)
intro(45,'pin-access','Set up card access','Open Access control in the library sidebar. Set up the owner first, then add members, choose a retry rule and decide which cards need a PIN.')
image('dashboard',164,w)
note(x,538,'Owner and members','The owner adds, disables and removes members, changes PINs and manages retry rules. Members can confirm actions on any protected demo card.',280)
note(x+313,538,'Turn protection on or off','Use Card access, the shield under a card or the Secure switch in its inspector. A purple lock marks protected cards. Changes require the owner’s PIN.',290)
rule(636)
note(x,666,'Confirm each change','The door lock and alarm start protected. Select Lock, Unlock, Home, Away or Disarmed. Check the action and target, choose the user and verify. Cancelling leaves the card unchanged.',280)
note(x+313,666,'Unlock a view','Protected sensors and cameras hide their content. A PIN opens the view for 60 seconds. Use Hide now in the inspector to close it early. Camera controls need a separate check.',290)
rect(x,780,w,57,ice,8)
text(x+14,802,'Simulator only','B',11.5,purple)
text(x+14,820,'Use sample PINs. A reload clears the profiles, retry state, activity and access changes in this tab.','R',10.8,ink)
c.showPage()
intro(46,'pin-keypad','One keypad for every card','Select a profile before checking its PIN. The same overlay handles setup, confirmation, ordinary actions and owner-only changes. Digits stay masked.')
tile('setup',x,171,247)
tile('confirm',x+265,171,184)
text(x+466,196,'Choose a length','B',12,purple)
lines(x+466,217,'Choose 4, 6 or 8 digits. Leading zeros count. A profile name must be unique.',138,'R',11,ink,15)
text(x+466,315,'Confirm twice','B',12,purple)
lines(x+466,336,'Enter the new PIN and press the check mark. Repeat it. A mismatch clears both entries and restarts setup.',138,'R',11,ink,15)
rule(487)
text(x,520,'Phone and tablet layout','B',17)
lines(x,546,'The keypad stacks in portrait and places the controls beside the prompt on short landscape screens. The dot count adjusts to the selected user.',w,'R',11.5,sub,16)
tile('landscape',x,596,374)
text(x+393,616,'Keypad controls','B',12,purple)
lines(x+393,638,'Reset clears the digits. Backspace removes one digit. The check mark or Enter submits the completed PIN. Close or Escape cancels the prompt.',206,'R',11.2,ink,16)
rect(x,780,w,57,ice,8)
text(x+14,802,'Feedback','B',11.5,purple)
text(x+14,820,'Errors shake the PIN indicators. A check mark confirms success. Reduced motion keeps the text cues.','R',10.6,ink)
c.showPage()
intro(47,'pin-activity','Retry limits and activity','The default is three failed attempts and a 30-second timeout. Set 1–10 attempts and 1–3,600 seconds in Users & rules. The owner approves changes.')
for j,(name,caption) in enumerate([('unlock','Choose a user'),('failure','Check remaining tries'),('timeout','Wait for the timer')]):
 left=x+j*208
 text(left,177,caption,'B',11.6,purple)
 tile(name,left,188,187)
lines(x,514,'Closing the prompt or switching cards does not clear a user’s cooldown. Other enabled users can still verify. A successful check clears that user’s failures.',w,'R',11.3,sub,15)
rule(554)
text(x,584,'Review the session','B',17)
for i,(caption,copy) in enumerate([
 ('Activity','Filter by user to review the most recent 200 PIN and administration events. Each event records a user ID, name, card, action, time and outcome.'),
 ('Event log','Check whether the device command was accepted. Approval and command completion are separate events. The simulator hides secured payloads.'),
 ('Privacy','The log contains no PINs. The standalone export starts with fresh sample data.')]):
 left=x+310
 text(left,610+i*85,caption,'B',11.6,purple)
 lines(left,627+i*85,copy,293,'R',10.7,ink,14)
tile('audit',x,602,287)
c.showPage()
intro(48,'pin-gateway','Connect and version Relay','The kit separates the in-memory simulator from the connected React client. Production access requires your own authenticated gateway and device integration.')
text(x,183,'Protect a connected card','B',17)
rect(x,201,w,117,'#1C1C29',9)
for i,st in enumerate(['<PinHost />','<ConnectedCard spec={lookup.lock} entityId="entry.front"','  size="Medium" transport={transport} secure access={access} />']):
 text(x+18,228+i*22,st,'MB',11,'#F3F3FA' if i else '#C9B3FF')
text(x+18,301,'Use a shared HttpGatewayAccess adapter. See TRANSPORT.md.','R',10.3,'#C9B3FF')
y=351
for label,copy in [
 ('Verify','POST /api/entities/{id}/grants with the selected user, PIN and exact intent over HTTPS. The server checks identity, permissions and retry limits.'),
 ('Use once','Send the returned grant in X-Relay-Grant on the matching request. Validate scope, expiry and revision on the server. Reject unapproved requests.'),
 ('Protect reads','Authorize sensitive snapshots separately. Enforce access at the source for camera media and streams. Never put credentials in the event log.')]:
 text(x,y,label,'B',11.7,purple)
 lines(x+123,y,copy,w-123,'R',11.3,ink,15);y+=60
rule(525)
text(x,564,'Release workflow','B',17)
y=598
for label,copy in [
 ('Local history','The main branch includes the original kit at v1.0.0 and this release at v1.1.0. Keep the hidden .git and .github directories when extracting the ZIP.'),
 ('GitHub setup','Follow VERSIONING.md to connect your own empty repository and push main and both tags. The checks workflow runs tests, builds the library and verifies the reference.'),
 ('Publishing','Use the manual Pages workflow to publish the standalone demo when ready. Review repository and site visibility first. The live gateway is a separate deployment.')]:
 text(x,y,label,'B',11.7,purple)
 lines(x+123,y,copy,w-123,'R',11.3,ink,15);y+=60
rect(x,785,w,49,ice,8)
text(x+15,815,'Kit references     /     ACCESS.md     ·     TRANSPORT.md     ·     VERSIONING.md     ·     CHANGELOG.md','B',10,purple)
c.showPage()
c.save()
