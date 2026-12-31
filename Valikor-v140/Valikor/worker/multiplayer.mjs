const roomLifetime = 3 * 60 * 60 * 1000;
const memberLifetime = 75 * 1000;
const friendLimit = 11;
const roomCodePattern = /^[0-9a-f]{20}$/;
const baseRoomObjects = [
  ['בקבוק','bottle'],['כוס','cup','wine glass'],['כף','spoon'],['מזלג','fork'],
  ['מברשת שיניים','toothbrush'],['שלט','remote'],['ספר','book'],['תפוח','apple'],['בננה','banana'],
  ['מספריים','scissors'],['גלשן','surfboard'],['מגלשיים','skis'],['סנובורד','snowboard'],
  ['כפפת בייסבול','baseball glove'],['מחבט בייסבול','baseball bat']
];
function chooseRoomObject(previous) {
  // Preserve multiplayer-only targets while sharing every solo target.
  const objects = [...gameObjects,...baseRoomObjects
    .filter(([label])=>!gameObjects.some(item=>item.label===label))
    .map(([label,...classes])=>({label,classes}))];
  const candidates = objects.filter(item=>item.label !== previous);
  return candidates[Math.floor(Math.random()*candidates.length)];
}

function recordRoomWin(room,member,troll=false) {
  room.results.push({id:member.id,name:member.name});
  room.winner = {id:member.id,name:member.name,troll};
}
function publicRoom(room) {
  return {open:room.open===true,host:room.members[0]?.id,round:room.round,target:room.started ? room.target : null,winner:room.winner,started:room.started,results:room.results,
    members:room.members.map(({id,name,ready})=>({id,name,ready:Boolean(ready)}))};
}

async function changeRoom(bucket,key,change) {
  for (let attempt=0; attempt<9; attempt++) {
    const entry = await bucket.get(key);
    const room = entry && await entry.json();
    if (!room || room.expiresAt <= Date.now()) return fail('החדר כבר לא זמין.',404);
    room.members = room.members.filter(item=>Date.now()-item.seenAt < memberLifetime);
    room.results ??= [];
    room.started ??= true;
    const result = change(room);
    if (result instanceof Response) return result;
    if (!result.dirty) return json(result.data);
    if (await bucket.put(key,JSON.stringify(room),{onlyIf:{etagMatches:entry.etag}})) return json(result.data);
  }
  return fail('החדר עסוק. אפשר לנסות שוב.',409);
}

async function roomApi(request,env,url,code) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin ||
      !request.headers.get('Content-Type')?.startsWith('application/json')) return fail('הבקשה לא נתמכת.',403);
  const owner = isOwner(request,env);
  if (!owner) {
    const status = await currentMaintenance(env);
    if (status.active) return fail(status.stage === 'testing' ? 'היוצר בודק את העדכון האחרון...' : 'המשחק בעדכונים.',503);
  }
  if (!env.BUCKET) return fail('חדרי המשחק אינם זמינים כרגע.',503);
  const raw = await readSmallBody(request,22000);
  if (raw === null) return fail('הבקשה גדולה מדי.',413);
  let input;
  try { input = JSON.parse(raw); } catch { return fail('הבקשה לא תקינה.',400); }
  if (!input || typeof input !== 'object') return fail('הבקשה לא תקינה.',400);
  const bucket = env.BUCKET;
  if (input.action === 'troll-win' && !owner) {
    const player = await localPlayer(request,env);
    if (!player || !(await readAccountWallet(bucket,player.id)).owned.includes('multiplayer-troll')) return fail('צריך לרכוש ניצחון טרול בחנות.',403);
  }
  const makeMember = () => ({
    id:crypto.randomUUID(),
    secret:crypto.randomUUID(),
    seenAt:Date.now(),
    name:typeof input.name === 'string' ? input.name.trim().slice(0,24) || 'שחקן' : 'שחקן'
  });
  if (!code) {
    if (input.action !== 'create') return fail('הבקשה לא תקינה.',400);
    const createLimit = await rateLimit(bucket,'room-create',clientIp(request),10,60*60*1000);
    if (!createLimit.allowed) return tooMany(createLimit.retryAfterSeconds);
    const id = crypto.randomUUID().replaceAll('-','').slice(0,20);
    const member = makeMember();
    const room = {expiresAt:Date.now()+roomLifetime,members:[member],round:1,target:chooseRoomObject(),winner:null,started:false,results:[],open:input.open===true};
    if (!await bucket.put('room/'+id,JSON.stringify(room),{onlyIf:{etagDoesNotMatch:'*'}})) return fail('נסה לפתוח חדר שוב.',409);
    return json({code:id,member:{id:member.id,secret:member.secret},room:publicRoom(room)},201);
  }
  if (!roomCodePattern.test(code)) return fail('החדר לא נמצא.',404);
  const key = 'room/'+code;
  const result = await changeRoom(bucket,key,room=>{
    const existing = room.members.find(item=>item.id === input.id && item.secret === input.secret);
    if (input.action === 'join') {
      if (existing) return {dirty:false,data:{member:{id:existing.id,secret:existing.secret},room:publicRoom(room)}};
      if (!room.members.length) return fail('החדר כבר נסגר.',404);
      if (room.members.length >= friendLimit) return fail('החדר מלא.',409);
      const member = makeMember();
      room.members.push(member);
      return {dirty:true,data:{member:{id:member.id,secret:member.secret},room:publicRoom(room)}};
    }
    if (!existing) return fail('צריך להצטרף מחדש לחדר.',401);
    if (input.action === 'leave') {
      room.members = room.members.filter(item=>item !== existing);
      return {dirty:true,data:{ok:true}};
    }
    if (input.action === 'ready') {
      if (room.started) return {dirty:false,data:{room:publicRoom(room)}};
      existing.ready = true;
      if (room.members.length >= 2 && room.members.every(item=>item.ready)) room.started = true;
      return {dirty:true,data:{room:publicRoom(room)}};
    }
    if (input.action === 'troll-win') {
      if (input.round !== room.round || !room.started || room.results.length>=5) return {dirty:false,data:{room:publicRoom(room)}};
      if (room.winner) {
        room.round += 1;
        room.target = chooseRoomObject(room.target.label);
      }
      recordRoomWin(room,existing,true);
      return {dirty:true,data:{room:publicRoom(room)}};
    }
    if (input.action === 'win') {
      if (input.round !== room.round || !room.started || room.winner) return {dirty:false,data:{room:publicRoom(room)}};
      recordRoomWin(room,existing);
      return {dirty:true,data:{room:publicRoom(room)}};
    }
    if (input.action === 'next' || input.action === 'skip') {
      const next = input.action === 'next';
      if (next && room.members[0] !== existing) return fail('רק המארח יכול להתחיל סיבוב חדש.',403);
      if (input.round !== room.round || next !== Boolean(room.winner)) return {dirty:false,data:{room:publicRoom(room)}};
      room.round += 1;
      room.target = chooseRoomObject(room.target.label);
      room.winner = null;
      if (next && room.results.length >= 5) {
        room.results = [];
        room.started = false;
        for (const player of room.members) player.ready = false;
      }
      return {dirty:true,data:{room:publicRoom(room)}};
    }
    if (input.action === 'signal') {
      if (input.to === existing.id || !room.members.some(person=>person.id===input.to) ||
          !['offer','answer'].includes(input.type) || typeof input.sdp!=='string' || input.sdp.length>16000) {
        return fail('לא ניתן לחבר את המצלמות.',400);
      }
      return {dirty:false,data:{ok:true}};
    }
    if (input.action !== 'sync') return fail('הבקשה לא תקינה.',400);
    const heartbeat = Date.now()-existing.seenAt >= 12000;
    if (heartbeat) existing.seenAt = Date.now();
    return {dirty:heartbeat,data:{room:publicRoom(room)}};
  });
  if (!result.ok) return result;
  if (input.action === 'signal') {
    const signalKey = key+'/signal/'+input.to+'/'+input.id+'/'+input.type;
    await bucket.put(signalKey,JSON.stringify({from:input.id,type:input.type,sdp:input.sdp,at:Date.now()}));
  }
  if (input.action !== 'sync') return result;
  const state = await result.json();
  const prefix = key+'/signal/'+input.id+'/';
  const {objects} = await bucket.list({prefix,limit:25});
  const known = new Map(Array.isArray(input.known) ? input.known.slice(0,25).filter(pair=>
    Array.isArray(pair) && pair.length===2 && pair.every(value=>typeof value==='string')) : []);
  const signals = await Promise.all(objects.filter(item=>known.get(item.key)!==item.etag).map(async item=>{
    const entry=await bucket.get(item.key);
    return entry ? {...await entry.json(),key:item.key,etag:entry.etag} : null;
  }));
  return json({...state,signals:signals.filter(Boolean)});
}
