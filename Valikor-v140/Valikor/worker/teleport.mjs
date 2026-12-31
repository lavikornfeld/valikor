// Random-room teleport: find the fullest room whose host chose to let
// other players teleport in ("לאפשר שיכנסו לי למשחק"). Rooms are private
// by default; only rooms created with open:true are ever returned here, so
// a room code shared with friends stays private unless the host opened it.
async function teleport(request,env,user){
 const err=e=>json({e});
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('הבקשה נדחתה',403);
 if(!env.BUCKET)return err('ההשתגרות לא זמינה כרגע');
 const raw=await readSmallBody(request,1024);
 if(raw===null)return err('הבקשה גדולה מדי');
 let b;try{b=JSON.parse(raw)}catch{return err('רעננו את הדף')}
 if(!b||typeof b!=='object')return err('רעננו את הדף');
 const g=b.g??null;
 if(g!=='object'&&g!==null&&(!Number.isInteger(g)||!catalog[g]))return err('בחרו משחק');
 const exclude=typeof b.exclude==='string'?b.exclude:'';
 const limit=await rateLimit(env.BUCKET,'teleport',user.id+'/'+clientIp(request),30,10*60*1000);
 if(!limit.allowed)return err('יותר מדי השתגרויות. נסו שוב בעוד רגע.');
 const now=Date.now(),candidates=[];
 const scan=async(prefix,pattern,read)=>{
  let cursor;
  for(let page=0;page<3;page++){
   const list=await env.BUCKET.list({prefix,limit:1000,cursor});
   const keys=list.objects.map(o=>o.key).filter(k=>pattern.test(k)).slice(0,200);
   const states=await Promise.all(keys.map(async k=>{
    const obj=await env.BUCKET.get(k).catch(()=>null);
    if(!obj)return null;
    try{return {key:k,state:await obj.json()}}catch{return null}
   }));
   for(const item of states)if(item)read(item.key,item.state);
   if(!list.truncated)break;
   cursor=list.cursor;
  }
 };
 if(g==='object'){
  await scan('room/',/^room\/[0-9a-f]{20}$/,(key,room)=>{
   const code=key.slice(5);
   if(!room||room.open!==true||code===exclude||!(room.expiresAt>now))return;
   const active=(room.members||[]).filter(m=>now-m.seenAt<memberLifetime).length;
   if(active>=1&&active<friendLimit)candidates.push({code,players:active});
  });
 }else{
  await scan('mystery/',/^mystery\/[0-9a-f]{8}\/state$/,(key,s)=>{
   const code=key.split('/')[1];
   if(!s||s.open!==true||code===exclude||(s.g??null)!==g||!(s.exp>now))return;
   if(![0,3].includes(s.phase))return;
   const players=(s.p||[]).length;
   if(players<1||players>=10)return;
   if(s.p.some(p=>p.uid===user.id))return;
   candidates.push({code,players});
  });
 }
 if(!candidates.length)return err('אין כרגע חדר פתוח במשחק הזה. אפשר לפתוח חדר ולאפשר שיכנסו אליו!');
 const most=Math.max(...candidates.map(c=>c.players));
 const best=candidates.filter(c=>c.players===most);
 const pick=best[Math.floor(Math.random()*best.length)];
 return json({code:pick.code,players:pick.players});
}
