const pairs=[
['מה הכי טעים על פיצה?','מה הכי טעים בתוך טוסט?'],
['איזו חיה היית רוצה לגדל?','איזו חיה היית רוצה להיות?'],
['מה לוקחים לטיול במדבר?','מה לוקחים לחוף הים?'],
['מה עושים כשאין אינטרנט?','מה עושים כשאין חשמל?'],
['איזו מתנה היית רוצה לקבל?','איזו מתנה היית נותן לחבר?'],
['איזה כוח על יעזור בבית הספר?','איזה כוח על יעזור בטיול?'],
['מה הדבר הראשון שעושים בבוקר?','מה הדבר האחרון שעושים בערב?'],
['איזה אוכל הכי כיף להכין?','איזה אוכל הכי כיף להזמין?'],
['לאן היית טס לחופשה?','באיזו מדינה היית רוצה לגור?'],
['איזה משחק הכי כיף לנצח בו?','איזה משחק הכי מבאס להפסיד בו?'],
['מה תמיד יש בתיק שלך?','מה תמיד שוכחים לשים בתיק?'],
['מה אוכלים בסרט?','מה אוכלים במסיבה?'],
['איזה מקצוע הכי קל ללמד?','איזה מקצוע הכי קל ללמוד?'],
['מה היית ממציא כדי לחסוך זמן?','מה היית ממציא כדי לחסוך כסף?'],
['מה הכי כיף לעשות כשגשום?','מה הכי כיף לעשות כשחם?'],
['איזה ריח מזכיר לך קיץ?','איזה ריח מזכיר לך חופש?']
];
async function mystery(request,env,user){
 const B=env.BUCKET,uuid=()=>crypto.randomUUID(),pick=n=>Math.floor(Math.random()*n),err=e=>json({e});
 const rawBody=await readSmallBody(request,700000);
 if(rawBody===null)return err('הבקשה גדולה מדי');
 let b;try{b=JSON.parse(rawBody)}catch{return err('רעננו את הדף')}
 if(!b||typeof b!=='object')return err('רעננו את הדף');
 const {a,t}=b;
 if(!/^[a-f0-9-]{36}$/.test(t))return err('רעננו את הדף');
 let g=b.g??null
 if(g!==null&&(!Number.isInteger(g)||!catalog[g]))return err('בחרו משחק')
 let code=a==='create'?uuid().slice(0,8):b.code;
 if(!/^[0-9a-f]{8}$/.test(code))return err('בדקו את קוד החדר');
 if(a==='create'){
  const createLimit=await rateLimit(B,'mystery-create',user.id,10,60*60*1000);
  if(!createLimit.allowed)return new Response(JSON.stringify({e:'יותר מדי ניסיונות. נסו שוב בעוד רגע.'}),
   {status:429,headers:{...headers,'Content-Type':'application/json','Retry-After':String(Math.max(1,createLimit.retryAfterSeconds))}});
 }
 const prefix='mystery/'+code+'/',key=prefix+'state';
 for(let tries=0;tries<20;tries++){
 let o=await B.get(key),s=o?await o.json():null;
 if(a==='create'&&!s)s={g,p:[],phase:0,r:0,bag:[],exp:Date.now()+14400000,open:b.open===true};
 else if(!s||(s.g??null)!==g||s.exp<Date.now()||a==='create')return err('החדר סגור או שהקוד שגוי');
 let expiry=s.exp,prior=s.r,priorPhase=s.phase;let P=s.p,m=P.find(p=>p.t===t),host=m&&m===P[0],write=true;
 if(m&&m.uid!==user.id)return err('החלפתם חשבון. פתחו חדר חדש')
 if(!m&&P.some(p=>p.uid===user.id))return err('החשבון כבר בחדר. חזרו ללשונית המקורית')
 if(m&&b.epoch&&m.epoch&&m.epoch!==b.epoch&&a!=='join')return err('החדר נפתח בלשונית אחרת')
 if(!m){
 if(!['join','create'].includes(a)||P.length>=10||![0,3].includes(s.phase))return err('אפשר להצטרף בין סבבים, עד 10 שחקנים');
 let name=String(b.name||'').trim().slice(0,18);
 if(!name||P.some(p=>p.name===name))return err('בחרו כינוי אחר');
 if(g!==null&&s.phase===3){s.phase=0;s.r++}
 P.push(m={name,t,uid:user.id,epoch:b.epoch,id:uuid(),score:0});
 }else if(a==='join'){m.epoch=b.epoch
 }else if(a==='signal'){
 if(!P.some(p=>p.id===b.to)||!['offer','answer'].includes(b.d?.type)||String(b.d.sdp).length>40000)return err('שגיאת חיבור');
 await B.put(prefix+b.to+'/'+m.id+'/'+uuid(),JSON.stringify({from:m.id,source:m.epoch,target:b.target,d:b.d}));return json({});
 }else if(a==='reset'||a==='leave'||a==='kick'){
 if(a!=='leave'&&!host)return err('רק מנהל החדר יכול לעשות את זה');
 if(a!=='reset'){
 let target=a==='leave'?m:P.find(p=>p.id===b.to&&p!==m);
 if(!target)return err('השחקן כבר יצא');
 P.splice(P.indexOf(target),1);
 }
 s.phase=0;s.r++;if(!P.length)s.exp=0;
  }else if(g!==null){
 write=false
 if(a==='file'&&s.phase&&typeof b.file==='string'&&JSON.stringify(view(s,m)).includes(b.file)&&/^[a-f0-9-]{36}$/.test(b.file)){
 let f=await B.get('clip/'+s.exp+'/'+code+'/'+s.r+'/'+b.file);return json({data:f?await f.text():null})
 }
 if(b.r===s.r&&a==='start'&&host&&P.length>=catalog[g][1]&&[0,3].includes(s.phase)){begin(s);write=true}
 else if(s.phase===1&&(a==='poll'||b.r===s.r&&a==='move')){
 let raw=b.v?.data,action=b
 if(raw){
 let audio=[8,12].includes(g)
 if(![3,6,8,12,22].includes(g)||typeof raw!=='string'||raw.length>600000||!(audio?/^data:audio\/(webm|ogg|mp4);base64,/:/^data:image\/jpeg;base64,/).test(raw))return err('הקובץ גדול מדי או לא נתמך')
 action={...b,v:{file:uuid(),text:String(b.v.text||'').slice(0,140)}}
 }else if(b.v?.file)return err('קובץ חסר')
 write=move(s,m,action)
 if(write&&raw)await B.put('clip/'+s.exp+'/'+code+'/'+s.r+'/'+action.v.file,raw)
 }
 }else if(b.r===s.r&&a==='start'&&host&&P.length>=3&&[0,3].includes(s.phase)){
 if(!s.bag.length)s.bag=pairs.map((_,i)=>i);
 let pair=pairs[s.bag.splice(pick(s.bag.length),1)[0]],side=pick(2);
 s.odd=P[pick(P.length)].id;s.phase=1;s.r++;
 for(let p of P){p.q=pair[p.id===s.odd?1-side:side];p.ans=p.vote='';}
 }else if(b.r===s.r&&a==='answer'&&s.phase===1&&!m.ans){
 m.ans=String(b.ans||'').trim().slice(0,140);
 if(P.every(p=>p.ans))s.phase=2;
 }else if(b.r===s.r&&a==='vote'&&s.phase===2&&!m.vote&&P.some(p=>p.id===b.to)){
 m.vote=b.to;if(P.every(p=>p.vote)){s.phase=3;for(let p of P)if(p.vote===s.odd)p.score++}
 }else write=false;
 if(write&&!await B.put(key,JSON.stringify(s),{onlyIf:o?{etagMatches:o.etag}:{etagDoesNotMatch:'*'}}))continue;
 if(write&&[1,2].includes(priorPhase)&&s.phase===3)await creditRound(s,code,B)
 if(g!==null&&write&&(prior!==s.r||a==='create')){
 try{
 let files=(await B.list({prefix:a==='create'?'clip/':'clip/'+expiry+'/'+code+'/'+prior+'/',limit:100})).objects
 let keys=files.filter(f=>a!=='create'||Number(f.key.split('/')[1])<Date.now()).map(f=>f.key)
 if(keys.length)await B.delete(keys)
 }catch{}
 }
 if(a==='leave')return json({});
 let signals=[];
 if(a==='poll'&&!b.quiet&&P.length>1){
 await Promise.all((await B.list({prefix:prefix+m.id+'/',limit:20})).objects.map(async f=>{
 let msg=await B.get(f.key);if(msg){signals.push(await msg.json());await B.delete(f.key)}
 }))}
 return json({open:!!s.open,z:g===null?null:view(s,m),now:Date.now(),rounds:s.rounds,signals,code,id:m.id,r:s.r,phase:s.phase,odd:s.phase===3?s.odd:null,p:P.map(p=>({id:p.id,epoch:p.epoch,name:p.name,score:p.score,q:s.phase&&(p===m||s.phase===3)?p.q:null,ans:s.phase>=2?p.ans:!!p.ans,vote:s.phase===3?p.vote:!!p.vote}))});
 }
 return err('נסו שוב');
}
