function scene(parent,q){
 let scene=add(parent,'div');scene.className='scene';let actor=add(scene,'span',q)
 return ()=>actor.animate([{left:'4%'},{left:'45%',transform:'translateY(-45px)'},{left:'80%',transform:'rotate(180deg)'},{left:'36%',transform:'rotate(300deg)'},{left:'4%'}],{duration:5000})
}
function playFile(row,id,picture,q){
 let el=add(row,picture?'img':'audio');el.className='clip';el.controls=true
 if(G===12)el.onplay=scene(row,q)
 asset(id).then(src=>el.src=src);return el
}
function capture(box,send,q){
 let photo=[3,6].includes(G),stream,timer,run=G===12?scene(box,q):()=>{}
 let text=G===3?add(box,'input'):null;if(text)text.placeholder='שם החפץ בלי ה׳ הידיעה'
 let pane=add(box,'div'),clear=cleanup=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())}
 if(G===12)add(box,'button','צפייה לפני הקלטה',run)
 function preview(data){
 clear();pane.replaceChildren();let el=add(pane,photo?'img':'audio');el.className='clip';el.src=data;el.controls=true;el.onplay=run
 add(pane,'button','שליחה לחדר',()=>{if(text&&!text.value.trim())return text.focus();send({data,text:text?.value})})
 add(pane,'button','מחדש',init)
 }
 function init(){
 pane.replaceChildren()
 let go=add(pane,'button',photo?'פתיחת מצלמה לצילום':'הקלטה של 5 שניות',async()=>{
 go.disabled=true
 try{
 stream=await navigator.mediaDevices.getUserMedia(photo?{video:{facingMode:G===3?'environment':'user'}}:{audio:true})
 if(!box.isConnected)return clear()
 if(photo){
 let v=add(pane,'video');v.playsInline=v.muted=true;v.srcObject=stream;await v.play()
 add(pane,'button','צילום',()=>{let c=document.createElement('canvas'),ratio=480/Math.max(v.videoWidth,v.videoHeight);c.width=v.videoWidth*ratio;c.height=v.videoHeight*ratio;c.getContext('2d').drawImage(v,0,0,c.width,c.height);preview(c.toDataURL('image/jpeg',.8))})
 }else{
 let rec=new MediaRecorder(stream),chunks=[];rec.ondataavailable=e=>chunks.push(e.data)
 rec.onstop=()=>{let reader=new FileReader();reader.onload=()=>preview(reader.result);reader.readAsDataURL(new Blob(chunks,{type:rec.mimeType.split(';')[0]}))}
 rec.start();run();go.textContent='מקליט…';timer=setTimeout(()=>rec.stop(),5000)
 }
 }catch{clear();go.disabled=false;note('בדקו הרשאות מצלמה או מיקרופון בדפדפן')}
 })
 }
 init()
}
let tracker,trackStream,trackVid,poseTime=0
async function tracking(e){
 let btn=e.currentTarget
 function off(){trackStream?.getTracks().forEach(x=>x.stop());trackVid?.remove();trackStream=pose=null;btn.textContent='מעקב תנועה פרטי'}
 if(trackStream)return off()
 btn.disabled=true;btn.textContent='טוען מעקב…'
 try{
 if(!tracker){
 let base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
 let {FilesetResolver,PoseLandmarker}=await import(base+'/vision_bundle.mjs')
 tracker=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base+'/wasm'),{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'VIDEO'})
 }
 trackStream=await navigator.mediaDevices.getUserMedia({video:{width:480,height:360}})
 if(!code)return off()
 let v=trackVid=add(media,'video');v.playsInline=v.muted=true;v.style.transform='scaleX(-1)';v.srcObject=trackStream;await v.play()
 btn.textContent='כיבוי מעקב';let last=0
 animate(v,()=>{if(!code){off();return false}
 let time=performance.now();if(time-last<85||v.readyState<2)return;last=time
 try{let a=tracker.detectForVideo(v,time).landmarks[0];if(a){pose=[0,15,16].map(i=>[(1-a[i].x)*400,a[i].y*400]);poseTime=time}}catch{off();mediaFail()}})
 addEventListener('pagehide',off,{once:true})
 }catch{off();note('לא הצלחנו לטעון מעקב. בדקו חיבור והרשאת מצלמה.')}finally{btn.disabled=false}
}
function beat(i,quiet=false){
 if(!ctxSound)return
 let o=ctxSound.createOscillator(),a=ctxSound.createGain();o.frequency.value=[262,330,392,523,392,330,294,349][i%8]
 a.gain.value=quiet?.012:.07;a.gain.exponentialRampToValueAtTime(.001,ctxSound.currentTime+.29);o.connect(a);a.connect(ctxSound.destination);o.start();o.stop(ctxSound.currentTime+.3)
}
function board({box,say,line,btn,input,send,z,my,lead,name,n,j}){
 let {turn,i,k,q,seed}=z,head=say(''),c=add(box,'canvas');c.width=c.height=400
 let a=c.getContext('2d'),point=[200,370],drag=false,down=()=>{},motion=()=>{},dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
 function pos(e){let b=c.getBoundingClientRect();point=[(e.clientX-b.left)*400/b.width,(e.clientY-b.top)*400/b.height].map(x=>Math.max(0,Math.min(400,Math.round(x))))}
 c.onpointerdown=e=>{pos(e);drag=true;c.setPointerCapture(e.pointerId);down();motion()}
 c.onpointermove=e=>{pos(e);if(drag)motion()}
 c.onpointerup=c.onpointercancel=()=>drag=false
 function rect(x,y,w,h,color){a.fillStyle=color;a.fillRect(x,y,w,h)}
 function dot([x,y],r,color){a.fillStyle=color;a.beginPath();a.arc(x,y,r,0,7);a.fill()}
 function label(p,s,size=30){a.font=size+'px Arial';a.textAlign='center';a.textBaseline='middle';a.fillStyle='white';a.fillText(s,...p)}
 let cyan='#53efde',gold='#ffc629',pink='#ff427e',dark='#171839',bg=()=>rect(0,0,400,400,dark)
 function path(points,col){a.strokeStyle=col;a.lineWidth=6;a.lineCap='round';a.beginPath();points.forEach(p=>a.lineTo(...p));a.stroke()}
 let done=false,finish=v=>{if(done)return;done=true;head.textContent='שולח תוצאה…';send(v);btn('שליחה חוזרת',()=>send(v));return false}
 if(G===22||G===24&&!k){
 let draw=G===22,paths=[],active=false,loaded=!z.drawing
 rect(0,0,400,400,'white')
 if(z.drawing)asset(z.drawing).then(src=>{let img=new Image();img.onload=()=>{a.drawImage(img,0,0);loaded=true};img.src=src})
 head.textContent=name(i)+' בתור'+(q?' · '+q:'')
 if(!my)return
 if(draw&&turn===n-1)return input('מה מצויר כאן?')
 if(!draw){active=true;line('ציירו עד ארבעה קווים');btn('מחק',()=>{paths=[];rect(0,0,400,400,'white')});btn('שיגור!',()=>{let v=paths.filter(x=>x.length>=2);if(v.length)send(v)})}
 else btn('התחלת 5 שניות',e=>{if(!loaded)return;e.target.disabled=true;active=true;let end=performance.now()+5000;animate(c,()=>{let left=end-performance.now();head.textContent=q+' · '+Math.ceil(left/1000);if(left<=0){active=false;return finish({data:c.toDataURL('image/jpeg',.9)})}})})
 let stroke
 down=()=>{stroke=null;if(active&&(draw||paths.length<4)){paths.push(stroke=[point]);dot(point,3,dark)}}
 motion=()=>{if(active&&stroke&&stroke.length<250&&dist(stroke.at(-1),point)>1){path([stroke.at(-1),point],dark);stroke.push(point)}}
 return}
 if(G===23){
 head.textContent='קומה '+(turn+1)+' · '+name(i);let x=0,[l,r]=z.stack.at(-1)
 if(my){down=()=>finish(x);btn('להניח!',down)}
 animate(c,()=>{if(done)return false;bg();let stack=z.stack.slice(-10);x=(100-r+l)*(1+Math.sin(now()/410))/2
 ;[...stack,[x,x+r-l]].forEach(([u,v],h)=>{rect(u*4,365-h*32,(v-u)*4,30,[cyan,gold,pink][h%3]);label([(u+v)*2,380-h*32],['🦆','📦','🍉','📚'][h%4],24)})});return}
 if(G===24&&lead){c.hidden=true;return line('החברים מתחמקים!')}
 let start=0,score=G===2?5:0,last=-1,combo=0,hit=false,prev=null,moved=false,held=-1,markers=[[200,100],[80,300],[320,300]],selected=0,lastBeat=-1
 if(G===4){down=()=>selected=markers.map(p=>dist(p,point)).indexOf(Math.min(...markers.map(p=>dist(p,point))));motion=()=>markers[selected]=point}
 if(G===5){start=performance.now();head.textContent=name(i)+' ← '+name((i+1)%n)+' · '+turn+'/20'}
 else{
 line(G===24?'הזיזו את הדמות עם העכבר או האצבע':G===2?'הפעילו מעקב פרטי והראו ראש וידיים':'הפעילו מעקב פרטי או שחקו במגע')
 btn('אני מוכן!',e=>{if(G===2&&(!pose||performance.now()-poseTime>700))return note('הפעילו מעקב והתרחקו מעט כדי שיראו ראש וידיים')
 if([1,2].includes(G)){try{ctxSound ||=new AudioContext();ctxSound.resume()}catch{}}
 start=performance.now();e.target.hidden=true})
 }
 animate(c,()=>{
 if(done)return false
 bg();let time=performance.now(),dt=time-start,body=pose&&time-poseTime<700?pose:null,hands=body?body.slice(1):drag?[point]:[]
 if(body){a.save();a.translate(400,0);a.scale(-1,1);a.globalAlpha=.55;a.drawImage(trackVid,0,0,400,400);a.restore()}
 if(!start){label([200,190],body?'✓':'▶',55);return}
 if(G===24){
 if(dt>=13000)return finish(1)
 dot(point,11,cyan);head.textContent='להתחמק! '+Math.ceil((13000-dt)/1000)
 for(let p of z.paths){
 if(dt<1000){path(p,pink);continue}
 for(let shift of [0,.5]){let f=((dt/1800+shift)%1)*(p.length-1),a=p[Math.floor(f)],b=p[Math.ceil(f)],ball=a.map((x,j)=>x+(b[j]-x)*(f%1));dot(ball,16,pink);if(dist(ball,point)<27)return finish(0)}
 }return}
 if(G===5){
 let origin=[90,260],goal=[300,100+turn%3*85];dot(goal,52,cyan);label(goal,'🎯')
 if(my&&held<0)held=hands.findIndex(p=>dist(p,origin)<58)
 let mango=hands[held]||origin;label(mango,'🥭',65);if(my&&dist(mango,goal)<55)return finish(1)
 }
 if(G===1){
 let step=Math.floor(dt/720);if(step>=24)return finish(score)
 if(step!==last){if(!hit)combo=0;hit=false;last=step;beat(step)}
 let idx=(step*3+Math.floor(step/5)*2+seed)%4,target=[[80,100],[320,100],[80,300],[320,300]][idx]
 if(!hit&&hands.some(p=>dist(p,target)<60)){hit=true;score=Math.max(score,++combo)}
 dot(target,60,hit?cyan:pink);label(target,hit?'✓':'♫');head.textContent='רצף '+combo+' · '+(step+1)+'/24'
 }
 if(G===2){
 let step=Math.floor(dt/5600),t=dt%5600,cut=2700+(seed+step*791)%1250
 if(step!==last){if(last>=0&&!moved&&!hit)score--;if(step>=5)return finish(Math.max(0,score));last=step;prev=null;hit=moved=false}
 let freeze=t>=cut
 if(!freeze&&Math.floor(dt/330)!==lastBeat)beat(lastBeat=Math.floor(dt/330),t>1500&&t<2100)
 if(!freeze&&body){prev ||=body;if(body.some((p,i)=>dist(p,prev[i])>35))moved=true}
 if(freeze&&t<cut+450)prev=null
 if(t>=cut+450&&!hit){prev ||=body;if(!body||body.some((p,i)=>dist(p,prev[i])>38)){hit=true;score--}}
 label([200,200],freeze?'❄️':'🎵',68);head.textContent=(freeze?'לקפוא!':'לרקוד!')+' · '+score+' ♥'
 }
 if(G===4){
 let step=Math.floor(dt/4000)
 if(last!==step){if(hit)score++;if(step>=6)return finish(score);last=step}
 let targets=[[155+(seed+step*53)%100,120],[76,80+(seed+step*137)%230],[324,80+(seed+step*97)%230]],p=body?[body[0],...hands.slice().sort((a,b)=>a[0]-b[0])]:markers
 let inset=55*(1-dt%4000/4000);rect(inset,inset,400-2*inset,400-2*inset,'#df563e99');hit=true
 targets.forEach((t,i)=>{let ok=dist(t,p[i])<52;hit=hit&&ok;dot(t,52,ok?cyan:dark);label(p[i],i?'✋':'🙂')})
 head.textContent='קיר '+(step+1)+' · '+Math.ceil(4-dt%4000/1000);return}
 hands.forEach(p=>dot(p,10,gold))
 })
}
function extra({box,say,line,btn,send,z}){
 let seed=z.seed+1,random=n=>{seed=(seed*16807)%2147483647;return seed%n}
 let title=say(''),panel=add(box,'div'),later=(fn,t)=>setTimeout(()=>{if(panel.isConnected)fn()},t)
 function finish(n){panel.replaceChildren();title.textContent='התור הסתיים';btn('שליחה חוזרת',()=>send(n));send(n)}
 if(G===26){
 let times=[],ready=0,waiting=false,timer,b=add(panel,'button','התחלה');b.className='reflex'
 let tap=()=>{
 if(!waiting){waiting=true;ready=0;b.textContent='לחכות…';b.style.background='#ff9990'
 timer=later(()=>{b.textContent='⚡ עכשיו!';b.style.background='#aaff7a';ready=performance.now()},1100+Math.random()*3200);return}
 clearTimeout(timer);waiting=false;let ms=ready?Math.min(2000,Math.round(performance.now()-ready)):2000
 times.push(ms);title.textContent=(ready?'':'מוקדם מדי! ')+ms+' מ״ש · '+times.length+'/3'
 b.textContent='ניסיון נוסף';b.style.background=''
 if(times.length===3)finish(Math.round(times.reduce((a,b)=>a+b)/3))}
 b.onpointerdown=tap;b.onclick=e=>{if(e.detail===0&&!e.pointerType)tap()};return}
 if(G===25){
 let seq=[],active=false,pos=0;panel.className='memory'
 let pads=Array.from({length:9},(_,i)=>add(panel,'button',String(i+1),()=>{
 if(!active)return
 if(seq[pos++]!==i){active=false;return finish(seq.length-1)}
 if(pos===seq.length){active=false;if(pos===10)return finish(10);later(next,450)}
 }))
 function next(){pos=0;seq.push(random(9));title.textContent='צפו · '+seq.length+'/10'
 seq.forEach((i,n)=>{later(()=>pads[i].classList.add('flash'),n*650);later(()=>pads[i].classList.remove('flash'),n*650+430)})
 later(()=>{active=true;title.textContent='תורכם · '+seq.length+'/10'},seq.length*650)}
 btn('מתחילים לזכור',e=>{e.target.remove();next()});return}
 let icons=['🔴','💎','🌟','🍀','🟣','🍊'],pool=icons.slice(),secret=Array.from({length:4},()=>pool.splice(random(pool.length),1)[0]),guess=[],tries=0
 function paint(){title.textContent=guess.join(' ')+' ◻'.repeat(4-guess.length);panel.replaceChildren()
 icons.forEach(x=>add(panel,'button',x,()=>{guess.push(x);paint()}).disabled=guess.includes(x)||guess.length===4)
 add(panel,'button','מחק',()=>{guess.pop();paint()})
 add(panel,'button','בדיקה',()=>{
 let exact=guess.filter((x,i)=>x===secret[i]).length,other=guess.filter(x=>secret.includes(x)).length-exact
 line(++tries+' · '+guess.join(' ')+' · במקום '+exact+' · במיקום אחר '+other)
 if(exact===4||tries===8){panel.replaceChildren();title.textContent='הקוד · '+secret.join(' ');btn('לתוצאות',()=>finish(exact===4?9-tries:0));return}
 guess=[];paint()}).disabled=guess.length!==4}
 paint()
}
