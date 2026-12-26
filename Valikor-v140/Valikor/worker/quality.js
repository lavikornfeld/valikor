function voiceQuality(parent,connections){
 testCall(parent,connections)
 let label=document.createElement('div');label.style.cssText='font:14px Arial;color:white;background:#222642;border-radius:12px;padding:8px;margin:8px auto;width:fit-content;max-width:96%';parent.append(label)
 async function check(){
 let pcs=connections();label.hidden=!pcs.length
 if(!pcs.length||document.hidden)return
 let rtt=[],jitter=[],lost=0,received=0,connected=0
 await Promise.all(pcs.map(async({pc})=>{
 if(pc.connectionState!=='connected')return
 connected++
 try{let report=await pc.getStats();report.forEach(x=>{
 if(x.type==='candidate-pair'&&x.nominated&&x.state==='succeeded'&&Number.isFinite(x.currentRoundTripTime))rtt.push(x.currentRoundTripTime)
 if(x.type==='inbound-rtp'&&x.kind==='audio'){if(Number.isFinite(x.jitter))jitter.push(x.jitter);lost+=Math.max(0,x.packetsLost||0);received+=x.packetsReceived||0}
 })}catch{}
 }))
 let ms=a=>Math.round(Math.max(...a)*1000)+' מ״ש'
 label.textContent='חיבורי שיחה '+connected+'/'+pcs.length+(rtt.length?' · פינג מרבי '+ms(rtt):'')+(jitter.length?' · תנודתיות שמע '+ms(jitter):'')+(received?' · אובדן שמע '+(100*lost/(lost+received)).toFixed(1)+'%':'')
 label.title='פינג הוא זמן הלוך וחזור ברשת. הוא אינו מודד את הזמן מהמיקרופון לרמקול.'
 }
 check();setInterval(check,3500)
}
function testCall(parent,connections){
 let b=document.createElement('button'),status=document.createElement('div')
 b.textContent='בדיקת חיבור ושמע';parent.append(b,status)
 b.onclick=async()=>{
 b.disabled=true
 let ctx,track,senders=[]
 try{
 let peers=connections().filter(x=>x.pc.connectionState==='connected')
 if(peers.length&&confirm('להשמיע צליל בדיקה קצר לחברים? המיקרופון לא יופעל.')){
 ctx=new AudioContext();await ctx.resume()
 let dest=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain()
 gain.gain.value=.028;osc.frequency.value=523;osc.connect(gain);gain.connect(dest);track=dest.stream.getAudioTracks()[0]
 for(let {pc} of peers){
 let tx=pc.getTransceivers().find(x=>x.receiver.track.kind==='audio')
 if(tx&&!tx.sender.track){await tx.sender.replaceTrack(track);senders.push(tx.sender)}
 }
 osc.start();osc.stop(ctx.currentTime+.65)
 }
 status.textContent='בודק קצב תצוגה…'
 let frames=[],start=performance.now(),last=start
 await new Promise(resolve=>{function frame(t){if(t>last)frames.push(t-last);last=t;if(t-start<5000)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)})
 status.textContent='קצב תצוגה ממוצע '+Math.round(1000*frames.length/(last-start))+' FPS · הפסקות מעל 50 מ״ש '+frames.filter(x=>x>50).length+(senders.length?' · בדקו עם החברים אם שמעו את הצליל':!peers.length?' · אין חבר מחובר לשיחה':' · לצליל בדיקה כבו קודם את המיקרופון')
 }catch{status.textContent='הבדיקה לא הושלמה'}
 finally{for(let s of senders)if(s.track===track)s.replaceTrack(null).catch(()=>{});track?.stop();ctx?.close();b.disabled=false}
 }
}
