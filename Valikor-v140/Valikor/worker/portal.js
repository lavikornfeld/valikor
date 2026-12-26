const shell=document.getElementById('portal'),isHome=location.pathname==='/',params=new URLSearchParams(location.search)
function dialogBox(title){
 let d=add(document.body,'dialog');d.className='panel';add(d,'button','סגירה ×',()=>d.close()).className='close';add(d,'h2',title);return d
}
if(isHome&&!shell.dataset.user){
 let d=dialogBox('חשבון אחד לכל המשחקים'),form=add(d,'form');form.method='post';form.action='/?mode=login'
 let name=add(form,'input');name.name='name';name.placeholder='שם משתמש';name.autocomplete='username';name.required=true;name.maxLength=32
 let pass=add(form,'input');pass.name='password';pass.placeholder='סיסמה';pass.type='password';pass.autocomplete='current-password';pass.required=true;pass.maxLength=128
 let submit=add(form,'button','כניסה לחשבון'),create=false
 let mode=add(d,'button','יצירת חשבון',()=>{create=!create;form.action='/?mode='+(create?'create':'login');submit.textContent=create?'יצירת חשבון':'כניסה לחשבון';mode.textContent=create?'יש לי חשבון':'יצירת חשבון';pass.autocomplete=create?'new-password':'current-password';pass.minLength=create?8:1;pass.placeholder=create?'סיסמה של 8 תווים לפחות':'סיסמה'})
 add(d,'p',params.get('error')||'כדי לשחק צריך להתחבר. בחרו כינוי בלי פרטים אישיים.')
 add(d,'a','כניסה עם חשבון בעל האתר').href='/signin-with-chatgpt?return_to=%2F'
 loginOpen.onclick=()=>d.showModal()
 if(params.has('next'))sessionStorage.destination=params.get('next')+location.hash
 if(params.has('next')||params.has('error')||params.has('login'))d.showModal()
 d.onclose=()=>{delete sessionStorage.destination;history.replaceState(null,'','/')}
 hub.querySelector('nav').onclick=e=>{let a=e.target.closest('a');if(!a)return;e.preventDefault();sessionStorage.destination=a.pathname;d.showModal()}
}else if(isHome&&sessionStorage.destination){
 let url=sessionStorage.destination;delete sessionStorage.destination
 if(/^\/(object|play|different|games\/\d{1,2}|room(?:\/[a-f0-9]{20})?)(#[a-f0-9]{8})?$/.test(url))location.replace(url)
}
async function refreshBalance(){if(shell?.dataset.user)await walletCall()}
let shopDialog,shopBody,shopMsg,wallet
async function walletCall(action,fields={}){
 try{
 let res=await fetch('/api/wallet',action?{method:'POST',body:new URLSearchParams({action,...fields})}:{cache:'no-store'})
 if(res.status===401){location.replace('/?login');return}
 let data=await res.json()
 if(!res.ok)throw Error(data.error||'הפעולה נכשלה')
 wallet=data.wallet
 coins.textContent=shell.dataset.owner?'∞':BigInt(wallet.balance).toLocaleString('en-US')
 if(shopDialog?.open)paintShop()
 if(action)shopMsg.textContent=data.changed?(action==='redeem'?'נוספו 100,000 נקודות!':'הכוח הופעל!'):'הקוד כבר מומש, הכוח כבר פעיל או שאין מספיק נקודות'
 }catch(e){if(shopMsg)shopMsg.textContent=e.message}
}
function paintShop(){
 shopBody.replaceChildren();add(shopBody,'strong',coins.textContent+' נקודות')
 if(!isHome){
 let g=G??28;add(shopBody,'p','כוחות קבועים למשחק הזה. הבונוסים נכנסים לארנק בסיום הסיבוב. דירוג החדר נשאר הוגן.')
 for(let [key,label,price] of [['double','כפל נקודות סיבוב',30],['goal',shell.dataset.goal+' · בונוס 5 נקודות',20]]){
 let owned=wallet.arc?.[g]?.[key]
 let b=add(shopBody,'button',label+' — '+(owned?'פעיל ✓':price+' נקודות'),()=>walletCall('arc-buy',{g,power:key}));b.disabled=!!owned
 }
 if(wallet.lastArc?.key===code+'-'+state?.r)add(shopBody,'p','בסיבוב האחרון קיבלת '+wallet.lastArc.base+' ועוד '+wallet.lastArc.bonus+' בונוס')
 }
 if(wallet.redeemed)add(shopBody,'p','קוד המתנה כבר מומש בחשבון')
 else{
 add(shopBody,'p','קוד מתנה ל־100,000 נקודות · פעם אחת לחשבון')
 let key=add(shopBody,'input');key.placeholder='קוד מתנה';key.dir='ltr'
 add(shopBody,'button','מימוש קוד',()=>walletCall('redeem',{code:key.value}))
 }}
if(shell.dataset.user){
 shopDialog=dialogBox(isHome?'הארנק שלי':'חנות · '+info[0]);shopBody=add(shopDialog,'div');shopMsg=add(shopDialog,'p');shopMsg.role='status'
 shopOpen.onclick=()=>{shopMsg.textContent='';shopDialog.showModal();refreshBalance()}
 refreshBalance()
}
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
if(isHome){
 let control=add(document.querySelector('footer'),'button','בדיקת ביצועים ושמע',async()=>{
 let d=dialogBox('בדיקה מקומית'),out=add(d,'p','בודק תצוגה ושליחת צליל בין שני חיבורים בדפדפן…')
 add(d,'p','ללא מיקרופון. הבדיקה אינה מודדת השהיה בין חברים באינטרנט.')
 d.showModal();control.disabled=true
 let pcs=[],ac,osc,stream,frames=[],last=performance.now(),start=last
 let fps=new Promise(resolve=>{function tick(t){frames.push(t-last);last=t;if(t-start<8000)requestAnimationFrame(tick);else resolve(Math.round(frames.length*1000/(t-start))+' FPS · הפסקות מעל 50 מ״ש: '+frames.filter(v=>v>50).length)}requestAnimationFrame(tick)})
 let result='לא נוצר חיבור שמע מקומי'
 try{
 ac=new AudioContext();await ac.resume();let dest=ac.createMediaStreamDestination();stream=dest.stream;osc=ac.createOscillator();osc.connect(dest);osc.start()
 let a=new RTCPeerConnection(),b=new RTCPeerConnection();pcs=[a,b]
 let audio=add(d,'audio');audio.volume=0;audio.autoplay=true;b.ontrack=e=>{audio.srcObject=new MediaStream([e.track]);audio.play().catch(()=>{})}
 a.addTrack(stream.getAudioTracks()[0],stream)
 async function connect(from,to,desc){
 await from.setLocalDescription(desc)
 for(let i=0;i<40&&from.iceGatheringState!=='complete';i++)await new Promise(r=>setTimeout(r,50))
 await to.setRemoteDescription(from.localDescription)}
 await connect(a,b,await a.createOffer());await connect(b,a,await b.createAnswer())
 await fps
 ;(await b.getStats()).forEach(x=>{if(x.type==='inbound-rtp'&&x.kind==='audio'&&x.packetsReceived)result='חבילות שמע שהתקבלו: '+x.packetsReceived+' · אבדו: '+x.packetsLost+(x.jitterBufferEmittedCount?' · המתנה ממוצעת במאגר השמע: '+Math.round(x.jitterBufferDelay*1000/x.jitterBufferEmittedCount)+' מ״ש':'')})
 }catch{}finally{pcs.forEach(p=>p.close());stream?.getTracks().forEach(t=>t.stop());ac?.close();out.textContent=await fps+' · '+result;control.disabled=false;if(!d.open)d.remove();else d.onclose=()=>d.remove()}
 })
}
