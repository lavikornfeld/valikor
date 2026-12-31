'use strict';
const $ = id => document.getElementById(id);
const pathCode = location.pathname.split('/')[2];
let code = /^[0-9a-f]{20}$/.test(pathCode || '') ? pathCode : '';
let member, room, stream, microphone, detectorTask, classifierTask, syncTimer;
let closed = false;
let cameraGeneration = 0;
let claimPending = false;
let cameraNote = '';
const peers = new Map();
const tiles = new Map();
const seen = new Map();
const roundCanvas = document.createElement('canvas');
roundCanvas.width = 320;
roundCanvas.height = 240;
const roundContext = roundCanvas.getContext('2d');

$('join').textContent = code ? 'הצטרף לחדר' : 'פתח חדר';
async function api(action, details = {}, keepalive = false) {
  const response = await fetch('/api/rooms'+(code ? '/'+code : ''),{
    method:'POST',headers:{'Content-Type':'application/json'},keepalive,
    body:JSON.stringify({action,...member,...details})
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error),{status:response.status});
  return data;
}
function tile(person) {
  if (tiles.has(person.id)) return tiles.get(person.id);
  const frame = document.createElement('figure');
  frame.className = person.id===member.id ? 'tile local' : 'tile';
  const video = document.createElement('video');
  video.autoplay = video.muted = video.playsInline = true;
  const label = document.createElement('figcaption');
  label.textContent = person.name+(person.id===member.id ? ' · אני' : '');
  const audio = document.createElement('audio');
  audio.autoplay = true;
  frame.append(video,audio,label);
  $('videos').append(frame);
  const entry = {frame,video,audio};
  tiles.set(person.id,entry);
  return entry;
}
function dropPeer(id) {
  peers.get(id)?.pc.close();
  peers.delete(id);
  tiles.get(id)?.frame.remove();
  tiles.delete(id);
}
function showRoom(state) {
  if (!state || closed) return;
  // An older poll can finish after a win or after the next round starts.
  if (room && (state.round < room.round || (state.round===room.round && room.winner && !state.winner))) return;
  room = state;
  $('lobby').hidden = true;
  $('match').hidden = false;
  $('participants').textContent = state.members.length+' מתוך 11 משתתפים';
  const ready = $('room-ready');
  ready.hidden = state.started;
  ready.disabled = Boolean(state.members.find(person=>person.id===member.id)?.ready);
  $('target').textContent = state.started ? 'צריך להביא '+state.target.label :
    'מוכנים '+state.members.filter(person=>person.ready).length+' מתוך '+state.members.length;
  const scores = new Map(state.members.map(person=>[person.id,{name:person.name,points:0}]));
  for (const result of state.results) {
    const points = (scores.get(result.id)?.points || 0)+1;
    scores.set(result.id,{name:result.name,points});
  }
  const ranked = [...scores.values()].sort((a,b)=>b.points-a.points);
  $('room-scores').replaceChildren(...ranked.map(({name,points})=>{
    const row=document.createElement('li');
    row.textContent=name+' · '+points;
    return row;
  }));
  $('room-scores-title').textContent = state.results.length===5 ?
    'סיום המשחק · '+ranked.filter(player=>player.points===ranked[0].points).map(player=>player.name).join(', ') :
    'לוח תוצאות · '+state.results.length+'/5';
  $('next').textContent = state.results.length===5 ? 'משחק חדש' : 'סיבוב חדש';
  $('winner').textContent = state.winner ? (state.winner.troll ? '😈 '+state.winner.name+' ניצח בטרול!' : '🏆 '+state.winner.name+' ניצח!') : '';
  $('skip-target').hidden = !state.started || Boolean(state.winner);
  $('next').hidden = !state.winner || state.host !== member.id;
  for (const id of tiles.keys()) if (!state.members.some(person=>person.id===id)) dropPeer(id);
  for (const person of state.members) tile(person);
  if (typeof RTCPeerConnection === 'function') ensurePeers();
}
function waitIce(pc) {
  if (pc.iceGatheringState==='complete') return Promise.resolve();
  return new Promise(resolve=>{
    const done=()=>{
      clearTimeout(timeout);
      pc.removeEventListener('icegatheringstatechange',change);
      resolve();
    };
    const change=()=>{if(pc.iceGatheringState==='complete') done();};
    const timeout=setTimeout(done,4200);
    pc.addEventListener('icegatheringstatechange',change);
  });
}
function peerFor(person) {
  if (peers.has(person.id)) return peers.get(person.id);
  const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  const media=tile(person);
  const entry={pc,videoSender:null,audioSender:null,started:false};
  peers.set(person.id,entry);
  if (member.id < person.id) {
    const camera = stream?.getVideoTracks()[0] || 'video';
    try {
      entry.videoSender=pc.addTransceiver(camera,{direction:'sendrecv',sendEncodings:[{maxBitrate:160000,maxFramerate:12}]}).sender;
    } catch {
      entry.videoSender=pc.addTransceiver(camera,{direction:'sendrecv'}).sender;
    }
    entry.audioSender=pc.addTransceiver(microphone || 'audio',{direction:'sendrecv'}).sender;
  }
  pc.ontrack=event=>{
    const audio = event.track.kind==='audio';
    const element = audio ? media.audio : media.video;
    // Use only this track so the muted video cannot consume the voice audio.
    element.srcObject=new MediaStream([event.track]);
    element.play().catch(()=>{
      if (audio) $('audio-play').hidden=false;
      else element.controls=true;
    });
  };
  pc.onconnectionstatechange=()=>{
    if (pc.connectionState==='failed' && !closed) {
      cameraNote='חלק מהמצלמות לא הצליחו להתחבר ברשת הזו.';
      $('status').textContent=cameraNote;
    }
  };
  return entry;
}
async function sendDescription(id,pc,type) {
  const description=type==='offer'?await pc.createOffer():await pc.createAnswer();
  await pc.setLocalDescription(description);
  await waitIce(pc);
  if (closed || pc.signalingState==='closed') return;
  await api('signal',{to:id,type,sdp:pc.localDescription.sdp});
}
function ensurePeers() {
  if (!room) return;
  for (const person of room.members) {
    if (person.id===member.id || member.id>person.id) continue;
    const entry=peerFor(person);
    if (entry.started || entry.pc.localDescription) continue;
    entry.started=true;
    sendDescription(person.id,entry.pc,'offer').catch(()=>{
      if (!closed) dropPeer(person.id);
    });
  }
}
async function receive(signal) {
  if (seen.get(signal.key)===signal.etag) return;
  const person=room.members.find(value=>value.id===signal.from);
  if (!person || Date.now()-signal.at>90000) {seen.set(signal.key,signal.etag);return;}
  const entry=peerFor(person);
  const {pc}=entry;
  if (signal.type==='offer' && member.id>person.id) {
    await pc.setRemoteDescription({type:'offer',sdp:signal.sdp});
    for (const transceiver of pc.getTransceivers()) {
      const kind=transceiver.receiver.track.kind;
      if (!['audio','video'].includes(kind)) continue;
      transceiver.direction='sendrecv';
      if (kind==='audio') {
        entry.audioSender=transceiver.sender;
        await entry.audioSender.replaceTrack(microphone || null);
      } else {
        entry.videoSender=transceiver.sender;
        await entry.videoSender.replaceTrack(stream?.getVideoTracks()[0] || null);
      }
    }
    await sendDescription(person.id,pc,'answer');
  } else if (signal.type==='answer' && pc.signalingState==='have-local-offer') {
    await pc.setRemoteDescription({type:'answer',sdp:signal.sdp});
  }
  seen.set(signal.key,signal.etag);
  if (seen.size>24) seen.delete(seen.keys().next().value);
}
async function sync() {
  if (closed) return;
  let delay=850;
  try {
    const data=await api('sync',{known:[...seen]});
    if (closed) return;
    showRoom(data.room);
    await Promise.allSettled(data.signals.map(signal=>receive(signal)));
  } catch(error) {
    if (closed) return;
    $('status').textContent=error.message;
    if (error.status===401 || error.status===404) {
      closeRoom();
      $('match').hidden=true;
      $('lobby').hidden=false;
      $('join').disabled=false;
      return;
    }
    delay=2200;
  }
  if (!closed) syncTimer=setTimeout(sync,delay);
}
async function join(name) {
  if ($('join').disabled) return;
  $('join').disabled=true;
  try {
    const data=await api(code?'join':'create',{name,open:!!window.__valikorOpen});
    code=data.code || code;
    member=data.member;
    closed=false;
    history.replaceState(null,'','/room/'+code);
    showRoom(data.room);
    $('status').textContent='אפשר להזמין חברים ולהפעיל מצלמה.';
    sync();
  } catch(error) {
    $('status').textContent=error.message;
  } finally {
    $('join').disabled=false;
  }
}
$('join-form').onsubmit=event=>{event.preventDefault();join($('player').value.trim());};
$('invite').onclick=async()=>{
  const url=new URL('/room/'+code,location.origin).href;
  try {
    await navigator.clipboard.writeText(url);
    $('status').textContent='קישור החדר הועתק.';
  } catch {
    $('invite-url').hidden=false;
    $('invite-url').value=url;
    $('invite-url').focus();$('invite-url').select();
  }
};
$('room-ready').onclick=async()=>{
  try {showRoom((await api('ready')).room);}
  catch(error){$('status').textContent=error.message;}
};
$('next').onclick=async()=>{
  try {showRoom((await api('next',{round:room.round})).room);}
  catch(error){$('status').textContent=error.message;}
};
$('troll-win')?.addEventListener('click',async event=>{
  const button=event.currentTarget;
  if (!room || button.disabled) return;
  button.disabled=true;
  try {showRoom((await api('troll-win',{round:room.round})).room);}
  catch(error){$('status').textContent=error.message;}
  finally {button.disabled=false;}
});
$('skip-target').onclick=async event=>{
  const button=event.currentTarget;
  if (!room || room.winner || button.disabled) return;
  button.disabled=true;
  try {showRoom((await api('skip',{round:room.round})).room);}
  catch(error){$('status').textContent=error.message;}
  finally {button.disabled=false;}
};

function loadScript(url) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=url;
    script.onload=resolve;
    script.onerror=reject;
    document.head.append(script);
  });
}
function detector() {
  detectorTask ??= (async()=>{
    const npm='https://cdn.jsdelivr.net/npm/';
    await loadScript(npm+'@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    // Select a backend before tf.ready() can initialize WebGL alongside video.
    try {
      const wasm=npm+'@tensorflow/tfjs-backend-wasm@4.22.0/dist/';
      await loadScript(wasm+'tf-backend-wasm.min.js');
      tf.wasm.setWasmPaths(wasm);
      if (!await tf.setBackend('wasm')) await tf.setBackend('cpu');
    } catch {await tf.setBackend('cpu');}
    await tf.ready();
    await loadScript(npm+'@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
    return cocoSsd.load({base:'lite_mobilenet_v2'});
  })().catch(error=>{detectorTask=null;throw error;});
  return detectorTask;
}
async function recognize(generation) {
  try {
    const model=await detector();
    let lastFrame=-1, hits=0, lastHit=0, lastRound=0, misses=0;
    while (stream && generation===cameraGeneration && !closed) {
      const video=tiles.get(member.id)?.video;
      if (!room?.started || room.winner || claimPending || !video?.videoWidth || !video.videoHeight ||
          video.readyState<2 || lastFrame===video.currentTime) {
        await new Promise(resolve=>setTimeout(resolve,75));
        continue;
      }
      if (lastRound!==room.round) {lastRound=room.round;hits=0;misses=0;}
      lastFrame=video.currentTime;
      const target=room.target;
      const round=room.round;
      const scale=(target.closeup ? [.82,.65,1] : [1,.78,.56])[misses%3];
      const w=video.videoWidth,h=video.videoHeight;
      const square=Math.min(w,h)*scale;
      if (target.closeup) {
        roundContext.drawImage(video,(w-square)/2,(h-square)/2,square,square,0,0,320,240);
      } else {
        roundContext.drawImage(video,(1-scale)*w/2,(1-scale)*h/2,scale*w,scale*h,0,0,320,240);
      }
      let found;
      if (target.closeup) {
        classifierTask ??= loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js')
          .then(()=>mobilenet.load({version:2,alpha:1})).catch(()=>null);
        const classifier=await classifierTask;
        if (closed || generation!==cameraGeneration || room.round!==round) continue;
        if (!classifier) {
          $('status').textContent='זיהוי התקריב לא זמין כרגע. אפשר להחליף חפץ עם ״אין לנו״.';
          await new Promise(resolve=>setTimeout(resolve,750));
          continue;
        }
        const predictions=await classifier.classify(roundCanvas,5);
        const [best,second]=predictions;
        if (best && best.probability>=.42 && best.probability-(second?.probability||0)>=.12 &&
            best.className.toLowerCase().split(',').some(name=>target.classes.includes(name.trim()))) {
          found={score:best.probability};
        }
      } else {
        const result=await model.detect(roundCanvas,12,.40);
        found=result.find(item=>target.classes.includes(item.class)&&item.score>=.52);
      }
      if (closed || generation!==cameraGeneration || room.round!==round || room.winner) continue;
      const now=performance.now();
      if (!found) {
        misses++;
        await new Promise(resolve=>setTimeout(resolve,100));
        continue;
      }
      hits=now-lastHit<1500?hits+1:1;
      lastHit=now;
      if (found.score>=.88 || hits>=2) {
        claimPending=true;
        try {showRoom((await api('win',{round})).room);}
        catch(error){$('status').textContent=error.message;}
        finally {claimPending=false;}
      }
      await new Promise(resolve=>setTimeout(resolve,40));
    }
  } catch {if (!closed && generation===cameraGeneration) $('status').textContent='הזיהוי לא נטען. כבה והפעל שוב את המצלמה.';}
}
function stopLocalCamera() {
  cameraGeneration++;
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;
  const local=member && tiles.get(member.id)?.video;
  if (local) local.srcObject=null;
  for (const {videoSender} of peers.values()) videoSender?.replaceTrack(null).catch(()=>{});
  $('camera-toggle').textContent='הפעל מצלמה';
}
async function openRoomCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(Error(),{name:'CameraUnavailable'});
  try {
    return await navigator.mediaDevices.getUserMedia({audio:false,video:{
      width:{ideal:480},height:{ideal:360},frameRate:{ideal:12}
    }});
  } catch (error) {
    if (!['OverconstrainedError','NotFoundError'].includes(error.name)) throw error;
    return navigator.mediaDevices.getUserMedia({audio:false,video:true});
  }
}

function cameraError(error) {
  if (error.name==='NotAllowedError' || error.name==='SecurityError') return 'הגישה למצלמה חסומה. אפשר גישה בהגדרות האתר בדפדפן ונסה שוב.';
  if (error.name==='NotReadableError' || error.name==='AbortError') return 'המצלמה לא זמינה כרגע. סגור אפליקציה או לשונית שמשתמשת בה ונסה שוב.';
  if (error.name==='NotFoundError' || error.name==='OverconstrainedError') return 'לא נמצאה מצלמה זמינה. בדוק שהיא מחוברת ונסה שוב.';
  if (error.name==='CameraUnavailable') return 'פתח את החדר ישירות ב־Chrome או ב־Safari כדי להשתמש במצלמה.';
  return 'המצלמה לא נפתחה. נסה שוב.';
}
$('camera-toggle').onclick=async()=>{
  if (stream) {stopLocalCamera();return;}
  const button=$('camera-toggle');
  button.disabled=true;
  try {
    const camera=await openRoomCamera();
    if (closed) {camera.getTracks().forEach(track=>track.stop());return;}
    stream=camera;
    const track=stream.getVideoTracks()[0];
    track.addEventListener('ended',stopLocalCamera,{once:true});
    const video=tile(member).video;
    video.srcObject=stream;
    video.play().catch(()=>{
      video.controls=true;
      $('status').textContent='לחץ נגן בתצוגת המצלמה כדי להמשיך.';
    });
    for (const {videoSender} of peers.values()) videoSender?.replaceTrack(track).catch(()=>{});
    if (typeof RTCPeerConnection === 'function') ensurePeers();
    button.textContent='כבה מצלמה';
    $('status').textContent=cameraNote || 'המצלמה פועלת. הצג את החפץ למצלמה.';
    recognize(++cameraGeneration);
  } catch (error) {
    stopLocalCamera();
    $('status').textContent=cameraError(error);
  } finally {button.disabled=false;}
};
function setMicrophoneUi(active) {
  const button=$('microphone-toggle');
  button.textContent=active?'כבה מיקרופון':'הפעל מיקרופון';
  button.setAttribute('aria-pressed',String(active));
}
function stopMicrophone() {
  const track=microphone;
  microphone=null;
  track?.stop();
  for (const {audioSender} of peers.values()) audioSender?.replaceTrack(null).catch(()=>{});
  setMicrophoneUi(false);
}
$('microphone-toggle').onclick=async()=>{
  if (microphone) {stopMicrophone();return;}
  const button=$('microphone-toggle');
  button.disabled=true;
  try {
    const input=await navigator.mediaDevices.getUserMedia({video:false,audio:{
      echoCancellation:true,noiseSuppression:true,autoGainControl:true
    }});
    if (closed) {input.getTracks().forEach(track=>track.stop());return;}
    const track=input.getAudioTracks()[0];
    if (!track) throw Error('missing microphone track');
    microphone=track;
    track.addEventListener('ended',()=>{if(microphone===track)stopMicrophone();},{once:true});
    const attached=await Promise.allSettled([...peers.values()].map(entry=>entry.audioSender?.replaceTrack(track)));
    if (closed || microphone!==track) return;
    setMicrophoneUi(true);
    $('status').textContent=attached.some(result=>result.status==='rejected')?
      'המיקרופון פעיל, אבל החיבור לחלק מהמשתתפים נכשל.':'המיקרופון פועל.';
  } catch (error) {
    stopMicrophone();
    $('status').textContent=error.name==='NotAllowedError'?
      'הגישה למיקרופון חסומה. אפשר אותה בהגדרות האתר ונסה שוב.':'לא הצלחנו להפעיל את המיקרופון. בדוק שהוא זמין ונסה שוב.';
  } finally {button.disabled=false;}
};
$('audio-play').onclick=async()=>{
  const mounted=[...tiles.values()].map(tile=>tile.audio).filter(audio=>audio.srcObject);
  const results=await Promise.allSettled(mounted.map(audio=>audio.play()));
  $('audio-play').hidden=results.every(result=>result.status==='fulfilled');
};
function closeRoom() {
  closed=true;
  clearTimeout(syncTimer);
  stopLocalCamera();
  stopMicrophone();
  for (const id of peers.keys()) dropPeer(id);
  for (const id of tiles.keys()) dropPeer(id);
  seen.clear();
}
$('leave').addEventListener('click',()=>{if (member) api('leave',{},true).catch(()=>{});closeRoom();});
window.addEventListener('pagehide',()=>{if (!closed && member) api('leave',{},true).catch(()=>{});closeRoom();});
window.addEventListener('maintenance-start',closeRoom);

voiceQuality($('microphone-toggle').parentElement,()=>Array.from(peers.values()))
