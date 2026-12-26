(()=>{
if(window.parent!==window && document.referrer.includes('/manage'))return
 function situation(){
 if(typeof state!=='undefined'&&state?.phase===1){
 if([1,2,8,12].includes(G))return 'silent'
 return 'challenge'}
 if(typeof phase!=='undefined'&&phase==='playing'||location.pathname.startsWith('/room')&&typeof room!=='undefined'&&room?.started&&!room.winner)return 'challenge'
 return 'songs'
 }
const route=/^\/(?:object|play|different|games\/\d+|room(?:\/[a-z0-9]+)?)?$/
const frame=document.getElementById('game-view')
let view=window,mode=situation,skip
if(window.parent!==window){
 try{if(parent.attachMusic){
 parent.attachMusic(window,situation)
 return
 }}catch{}
}
function attach(w,getMode){
 view=w;mode=getMode
 const doc=w.document
 if(frame){
 const mirror=()=>{
 history.replaceState(null,'',w.location.href)
 document.title=doc.title
 }
 mirror()
 w.addEventListener('hashchange',mirror)
 w.addEventListener('popstate',mirror)
 w.addEventListener('pagehide',()=>{mode=()=> 'songs';boxRef=null})
 doc.addEventListener('click',e=>{
 const a=e.target.closest('a[href]')
 if(!a||a.target||a.origin!==location.origin||route.test(a.pathname))return
 a.target='_top'
 },true)
 for(const k of ['click','keydown','change'])doc.addEventListener(k,sync)
 }
 mute=doc.querySelector('#mute-music')
 const bar=doc.createElement('div')
 bar.style.cssText='position:relative;align-self:stretch;width:100%;height:46px;flex:none;text-align:left;direction:ltr'
 skip=doc.createElement('button')
 skip.type='button';skip.textContent='להעביר לשיר הבא'
 skip.style.cssText='all:unset!important;display:inline-block!important;cursor:pointer!important;margin:5px 10px!important;padding:8px 15px!important;border-radius:22px!important;background:#181938!important;color:#fff!important;border:1px solid #aaaaff!important;font:bold 15px Arial!important;-webkit-text-stroke:0!important'
 skip.onfocus=()=>skip.style.setProperty('outline','3px solid #61ecff','important')
 skip.onblur=()=>skip.style.removeProperty('outline')
 skip.onclick=()=>{if(files.length){failures=0;play(i+1)}else w.alert('אין עדיין שירים ברשימה')}
 bar.append(skip);doc.body.prepend(bar)
 doc.body.append(credit)
 w.addEventListener('scroll',bottom,{passive:true})
 w.addEventListener('resize',bottom)
 if(w.ResizeObserver){
 const observer=new w.ResizeObserver(bottom)
 observer.observe(doc.body)
 w.addEventListener('pagehide',()=>observer.disconnect(),{once:true})
 }
 boxRef=null;if(db)settings()
 sync()
}
let mute=document.querySelector('#mute-music'), audio=new Audio()
audio.volume=.35
let files=[],i=0,db,failures=0
let credit
const tags=new Map()
function readTags(buf){
 const b=new Uint8Array(buf),ascii=(a,n)=>String.fromCharCode(...b.slice(a,a+n)),out={}
 if(ascii(0,3)!=='ID3'||![3,4].includes(b[3]))return out
 const size=(p,base)=>b.slice(p,p+4).reduce((v,x)=>v*base+x,0)
 const base=b[3]===4?128:256
 let p=10
 if(b[5]&64)p+=size(p,base)+(base===256?4:0)
 while(p+10<b.length){
 const type=ascii(p,4),n=size(p+4,base)
 if(!n||p+n+10>b.length)break
 if((type==='TIT2'||type==='TPE1')&&!b[p+9]){
 const enc=['windows-1252',b[p+11]===254?'utf-16be':'utf-16le','utf-16be','utf-8'][b[p+10]]
 if(enc)out[type]=new TextDecoder(enc).decode(b.slice(p+11,p+10+n)).replace(/\0+$/,'').replace(/\0/g,', ').trim().slice(0,120)
 }
 p+=10+n
 }
 return out
}
function bottom(){
 const root=credit.ownerDocument?.scrollingElement
 credit.style.visibility=root&&root.scrollHeight-root.clientHeight-root.scrollTop<=2?'visible':'hidden'
}
function renderCredit(){
 if(!credit)return
 const song=files[i]
 credit.hidden=!song||audio.paused||!!audio.error
 if(credit.hidden)return
 const key=song.id||song
 if(!tags.has(key)&&!(song.title&&song.artist)){
 tags.set(key,{})
 const data=song.id?fetch('/api/playlist?id='+song.id,{headers:{Range:'bytes=0-262143'}}).then(r=>r.arrayBuffer()):song.slice(0,262144).arrayBuffer()
 data.then(b=>{tags.set(key,readTags(b));renderCredit()}).catch(()=>{})
 }
 const tag=tags.get(key)||{}
 const parts=(song.label||song.name||'').replace(/\.[a-z0-9]{2,4}$/i,'').replace(/_/g,' ').split(/\s+[-–—]\s+/)
 const artist=parts.length>1?parts.shift():''
 const title=song.title||tag.TIT2||parts.join(' - ')||'שיר '+(i+1)
 const singer=song.artist||tag.TPE1||artist||'אמן לא ידוע'
 credit.textContent='\u2068'+title+'\u2069 · \u2068'+singer+'\u2069\nהאתר לא טוען לבעלות על השיר'
 bottom()
}
credit=document.createElement('div')
credit.hidden=true
credit.setAttribute('role','status')
credit.style.cssText="visibility:hidden;position:relative;order:999;grid-column:1/-1;justify-self:left;width:fit-content;margin:8px auto max(6px,env(safe-area-inset-bottom)) 6px;pointer-events:none;max-width:min(340px,78vw);white-space:pre-line;overflow-wrap:anywhere;text-align:left;direction:ltr;padding:3px 7px;border-radius:7px;background:#101326d9;color:white!important;font:300 12px/1.35 system-ui,Arial!important;-webkit-text-stroke:0!important;text-shadow:none!important"

audio.onpause=audio.onemptied=renderCredit
function sync(){
 renderCredit()
 if(document.hidden||localStorage.getItem('tavi-mute-music')==='true'||mode()==='silent')audio.pause()
 else if(files.length&&audio.paused&&!audio.error)audio.play().catch(()=>{})
}
function play(n,time=0){
 audio.pause()
 if(audio.src)URL.revokeObjectURL(audio.src)
 if(!files.length){audio.removeAttribute('src');audio.load();return}
 i=n%files.length
 audio.src=files[i].id?'/api/playlist?id='+files[i].id:URL.createObjectURL(files[i])
 if(time)audio.currentTime=time
 sync()
}
audio.onended=()=>play(i+1)
audio.onplaying=()=>{failures=0;renderCredit()}
audio.onerror=()=>{renderCredit();if(files.length&&++failures<files.length)play(i+1)
 else if(files.length&&!files[0].id)alert('לא הצלחנו לנגן את הקבצים. נסו קובץ MP3.')}
addEventListener('pagehide',()=>{
 if(files.length)sessionStorage[files[0].id?"sharedTune":"localTune"]=JSON.stringify([i,audio.currentTime,files[i]?.id]);audio.pause()
})
function restore(){
 const req=db.transaction('music').objectStore('music').get(1)
 req.onsuccess=()=>{personal=req.result||[];if(shared.length)return;files=personal;failures=0;play(...JSON.parse(sessionStorage.localTune||'[0]'))}
}
addEventListener('pageshow',e=>{if(e.persisted&&db)restore()})
for(const event of ['click','keydown','change','visibilitychange'])document.addEventListener(event,sync)
let previous
setInterval(()=>{const now=mode();if(now!==previous){previous=now;sync()}},300)
let personal=[],shared=[],busy=false,boxRef
async function refresh(){
 if(busy||document.hidden)return
 busy=true
 try{
 const res=await fetch('/api/playlist')
 if(!res.ok)return
 const list=await res.json()
 if(!Array.isArray(list)||JSON.stringify(shared)===JSON.stringify(list))return
 const current=files[i]?.id,first=!shared.length
 shared=list;files=list.length?list:personal;failures=0
 if(boxRef)hidePersonal()
 const pos=list.findIndex(t=>t.id===current)
 if(pos>=0){i=pos;sync();return}
 const [,time,id]=JSON.parse(sessionStorage.sharedTune||'[]')
 const resume=first?list.findIndex(t=>t.id===id):-1
 play(Math.max(0,resume),resume>=0?time:0)
 }catch{}finally{busy=false}
}
function hidePersonal(){
 for(const el of [...boxRef.children].slice(1,4))el.hidden=!!shared.length
 boxRef.hidden=!!shared.length&&!!mute
}
refresh()
setInterval(refresh,10000)
if(frame)window.attachMusic=attach;else attach(window,situation)
const open=indexedDB.open('lavi-local-tracks',1)
open.onupgradeneeded=()=>open.result.createObjectStore('music')
open.onsuccess=()=>{
 db=open.result;restore();if(!frame||view!==window)settings()
}
function settings(){
 const document=view.document,location=view.location
 const host=mute?.closest('label')?.parentElement|| (location.pathname==='/'&&document.querySelector('footer'))
 if(!host)return
 const box=document.createElement('details')
 box.innerHTML='<summary style="cursor:pointer">הגדרות מוזיקה</summary><label>בחירת שירים מהמכשיר <input type="file" multiple accept="audio/*" style="max-width:100%"></label><p>השירים נשמרים רק בדפדפן הזה. בחירה חדשה מחליפה את הרשימה.</p><button type="button">הסרת השירים</button>'
 if(!mute){
 const l=document.createElement('label');l.innerHTML='<input type="checkbox"> השתק מוזיקה'
 const c=l.firstChild;c.checked=localStorage.getItem('tavi-mute-music')==='true'
 c.onchange=()=>{localStorage.setItem('tavi-mute-music',c.checked);sync()}
 box.append(l)
 }
 boxRef=box;hidePersonal();host.append(box)
 const picker=box.querySelector('input')
 function replace(list){
 if(shared.length)return;personal=files=list;failures=0;delete sessionStorage.localTune;play(0)
 const tx=db.transaction('music','readwrite')
 tx.objectStore('music').put(files,1)
 tx.onabort=()=>alert('השינוי לא נשמר בדפדפן. נסו שוב עם פחות קבצים.')
 }
 picker.onchange=()=>{if(picker.files.length)replace([...picker.files])}
 box.querySelector('button').onclick=()=>{picker.value='';replace([])}
}
})()
