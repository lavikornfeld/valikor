const G=location.pathname.startsWith('/games/')?Number(location.pathname.split('/').pop()):null
const info=catalog[G]||['מי קיבל שאלה שונה?',3,'כולם מקבלים שאלה בסתר. רק אחד מקבל שאלה דומה אבל שונה. כתבו תשובה או בחרו לענות בקול. כשכולם מוכנים שומעים את התשובות בלי להקריא את השאלות. הצביעו למי שלדעתכם קיבל שאלה שונה, אפילו לעצמכם. אחרי ההצבעה האחרונה נחשפות השאלות וההצבעות. כל ניחוש נכון שווה נקודה.']
const groups=['הכול','מצלמה','קול ומשחק','ניחושים','ארקייד'],group=g=>g===0?4:g<=6?1:g<=12?2:g<=18?3:4
function logo(parent,g){let el=add(parent,'div');el.className='icon';el.style.backgroundPosition=(g%5*25)+'% '+(Math.floor(g/5)*25)+'%';if(g>=25){el.style.backgroundImage='url(/extra.webp)';el.style.backgroundSize='300% 100%';el.style.backgroundPosition=(g-25)*50+'% center'}return el}
let offset=0,renderKey='',cache={},cleanup=()=>{},pose=null,ctxSound
const now=()=>Date.now()+offset
if(location.pathname==='/'){
 let grid=hub.querySelector('nav'),filters=document.createElement('div');grid.before(filters)
 let search=add(filters,'input');search.placeholder='חיפוש בין 30 משחקים';search.type='search'
 let chips=add(filters,'div'),filter=0,empty=add(filters,'p','לא מצאנו משחק. נסו שם אחר.');empty.hidden=true
 grid.children[0].dataset.cat=1;grid.children[1].dataset.cat=3
 catalog.forEach(([title,min],g)=>{let a=add(grid,'a');a.href='/games/'+g;a.dataset.cat=group(g);logo(a,g);let box=add(a,'section');add(box,'strong',title);add(box,'small',groups[group(g)]+' · '+min+'–10')})
 function apply(){let count=0;for(let a of grid.children){a.hidden=!!(filter&&+a.dataset.cat!==filter)||!a.textContent.includes(search.value.trim());if(!a.hidden)count++}empty.hidden=!!count;[...chips.children].forEach((x,i)=>x.classList.toggle('chosen',i===filter))}
 groups.forEach((x,i)=>add(chips,'button',x,()=>{filter=i;apply()}));search.oninput=apply;apply()
}else{
 let [title,min,rules]=info
 if(G!==null){
 hub.hidden=true;game.hidden=false;document.body.className='case arcade theme'+group(G)
 document.body.style.setProperty('--h',[230,280,193,211,12,154,270,350,201,329,30,224,262,15,307,244,174,26,210,141,249,216,287,184,273,172,28,312][G])
 let poster=logo(document.body,G);poster.classList.add('poster');poster.setAttribute('aria-hidden','true')
 game.querySelector('img').replaceWith(logo(game,G));
 entry.querySelector('strong').textContent=groups[group(G)]+' · '+min+'–10 שחקנים'

 entry.querySelector('p:last-child').textContent='שתפו את ההזמנה רק עם חברים שאתם מכירים.'
 if([3,6,8,12].includes(G))add(entry,'p','תמונה או הקלטה שתבחרו לשלוח נשמרת זמנית בשרת ומשותפת לחדר. הימנעו מפרטים אישיים.')
 if([7,9,10,11].includes(G))add(entry,'p','משחקים במיקרופון או בשיחה משותפת'+(G===7?' ובמצלמה.':'.'))
 if([1,2,4,5].includes(G))add(media,'button','מעקב תנועה פרטי',tracking)
 if([6,8,12].includes(G))media.hidden=true
 }
 let help='מה זה '+title.replace(/[?!]$/,'')+'?',d=add(game,'dialog');add(d,'h2',help)
 add(d,'p','בחרו כינוי וצרו חדר או הצטרפו בקוד. מנהל החדר מתחיל כשיש לפחות '+min+' שחקנים.')
 add(d,'p',rules);add(d,'button','הבנתי!',()=>d.close());entry.before(add(game,'button',help,()=>d.showModal()))
}
function animate(el,fn){function frame(){if(el.isConnected&&fn()!==false)requestAnimationFrame(frame)}requestAnimationFrame(frame)}
async function asset(id){
 if(!cache[id])cache[id]=api('file',{file:id}).then(x=>{if(!x.data)throw Error();return x.data}).catch(()=>{delete cache[id];note('טעינת הקובץ נכשלה. היכנסו שוב עם אותו קוד.');return ''})
 return cache[id]
}
function arcRender(s){
 let {phase:f,p,z,id,r}=s,j=p.findIndex(x=>x.id===id),n=p.length,name=i=>p[i]?.name,host=!j
 if(state?.r!==r)cache={}
 state=s;list.replaceChildren()
 p.forEach((x,a)=>{let box=add(list,'section');add(box,'b',(a?'':'♛ ')+x.name+(a===j?' · אני':''));add(box,'div',x.score+' נקודות'+(f===3?'  (+'+z.pts[a]+')':z?.ready?.includes(''+a)?' ✓':''))
 if(host&&a&&!f)add(box,'button','הוצאה',()=>act('kick',{to:x.id}))})
 let key=JSON.stringify([code,r,f,n,j,z&&{...z,ready:null,pts:f===3?z.pts:null}])
 if(key===renderKey)return
 renderKey=key;cleanup();cleanup=()=>{};stage.replaceChildren()
 let box=add(stage,'div'),say=x=>add(box,'h2',x),line=x=>add(box,'p',x),btn=(x,fn)=>add(box,'button',x,fn)
 if(f!==1){
 if(!f)say('בחדר '+n+' מתוך 10')
 else{
 say(z.note||'תוצאות הסיבוב')
 if([16,22].includes(G))line('המילה — '+z.q+' · הניחוש — '+Object.values(z.V)[0])
 if(G>=25)p.forEach((x,a)=>line(x.name+' · '+(G===25?z.A[a]+' הבזקים':G===26?z.A[a]+' מ״ש':z.A[a]?(9-z.A[a])+' ניסיונות':'הכספת נשארה נעולה')))
 if(G===21)line('היעד '+z.q+' שניות')
 if(G===18)line('הדירוג של '+name(z.l)+' — '+z.A[z.l].map(i=>z.q.split('/')[i]).join(' ← '))
 if([1,2,4,14,15,16,17,21,8,13,6,12,7,10].includes(G))p.forEach((x,a)=>{
 let v=z.A[a];if(G===7||G===10)v=z.tasks[a];if(v===undefined)return
 if(v.file){line(name(a));playFile(box,v.file,G===6,z.q);return}
 line(name(a)+' · '+(G===21?(v/100).toFixed(2)+' שניות · סטייה '+Math.abs(v/100-z.q).toFixed(2):G===13?z.q.split('/')[v]:v))})
 }
 if(!f&&[1,2,4,5].includes(G))line('למשחק בתנועה הפעילו למטה מעקב פרטי לפני שמתחילים. המעקב עצמו אינו משדר לחברים.')
 if(n<info[1])line('צריך לפחות '+info[1]+' שחקנים')
 if(host)btn(f?'עוד סיבוב':'מתחילים!',()=>act('start')).disabled=n<info[1]
 else line('מחכים למנהל החדר')
 return
 }
 let {k,l,i,q,end,turn,submitted}=z,my=j===i,lead=j===l,send=v=>box.isConnected&&act('move',{k,turn,v}),choice=(arr,fn=send)=>arr.forEach((x,a)=>btn(x,()=>fn(a))),wait=()=>line('מחכים לחברים…')
 function input(label,fn=send){let x=add(box,'input');x.placeholder=label;x.maxLength=140;let go=()=>{let v=x.value.trim();if(v)fn(v)};btn('שליחה',go);x.onkeydown=e=>{if(e.key==='Enter')go()}}
 if(host)add(stage,'button','ביטול סיבוב',()=>{if(confirm('לבטל את הסיבוב?'))act('reset')}).className='quiet'
 if(end){let clock=add(box,'strong');animate(clock,()=>{clock.textContent='◷ '+Math.max(0,Math.ceil((end-now())/1000))})}
 if(submitted&&![3,11].includes(G))return wait()
 let vote=()=>{say(G===6?'מי עשה פוזה דומה לשלך?':'איזו הופעה הכי אהבת?');p.forEach((x,a)=>{
 let row=add(box,'div');if(z.files)playFile(row,z.files[a].file,G===6,q)
 let pair=G===7;add(row,'button',x.name+(pair?' + '+name((a+1)%n):''),()=>send(a)).disabled=a===j||pair&&n>3&&(a+1)%n===j})}
 if(G>=25)return extra({box,say,line,btn,send,z})
 if(G===0){
 let names=a=>['🦆','🚀','🪐','⚡','🌙','☄️','🛸','🌟','💎','🌍','🧲','🔔'].map((_,b,arr)=>arr[(b+a+z.seed)%12]).slice(0,4)
 say('משימות '+z.done+' / '+2*n);line('למסור ל־'+name((j+1)%n)+' — '+names((j+1)%n)[z.job]);btn(z.sent?'נשלח ✓':'שליחת הוראה',()=>send('send')).disabled=z.sent
 line(z.hint==null?'מחכים להוראה עבור הלוח שלך':'לחצו על '+names(j)[z.hint]);choice(names(j));return}
 if([1,2,4,5,22,23,24].includes(G))return board({box,say,line,btn,input,send,z,my,lead,name,n,j})
 if(G===3){
 if(!k)return lead?capture(box,send):say(name(l)+' מצלם חפץ')
 let wrap=add(box,'div');wrap.style.overflow='hidden';let img=playFile(wrap,z.photo,true);animate(img,()=>{img.style.transform='scale('+(1+6*Math.max(0,(end-now())/32000)**2)+')'})
 if(!lead&&!submitted){input('מה החפץ?');if(z.guess)line('נסו שוב')}else line(lead?'החברים מנחשים':'נכון!');return}
 if([6,8,12].includes(G)&&!k){say(q);return capture(box,send,q)}
 if([6,12].includes(G))return vote()
 if([7,9,10,11].includes(G)){
 if(G===11&&!k)return lead||submitted?wait():input('מילים לשדרן, עם רווחים')
 if(k===(G===11?1:0)){
 say('על הבמה — '+name(i));if(G===7)line('מדבב — '+name((i+1)%n))
 line(G===9?'אסור להגיד כן, לא'+(s.rounds>1?', אולי':''):G===11?'מהדורת חדשות מיוחדת':q)
 if(z.words)say(z.words.join(' · '))
 if(!end&&my)btn('התחלת ההופעה',()=>send(1))
 return}
 if([7,10].includes(G))return vote()
 if(lead||submitted)return wait()
 say('המשימה הושלמה?');return choice(['לא','כן'])}
 if(G===13){say(k?'מה בחר הרוב?':'מה אתם מעדיפים?');return choice(q.split('/').concat(k?['תיקו']:[]))}
 if([14,15,17].includes(G)&&!k){say(q);return input(G===15?'המציאו פירוש':'התשובה שלך')}
 if(G===15){say('מה הפירוש של '+q+'?');z.options.forEach((x,a)=>btn(x,()=>send(a)).disabled=a===z.mine);return}
 if([8,17].includes(G)){
 say('מי זה?');let fields=z.options.map((x,a)=>{let row=add(box,'p');if(G===8)playFile(row,x.file,false);else add(row,'b',x)
 let el=add(row,'select');el.add(new Option('בחרו חבר',''));p.forEach((y,b)=>el.add(new Option(y.name,b)));return el})
 btn('בדיקה',()=>{let values=fields.map(x=>x.value);if(values.includes('')||new Set(values).size<n)return note('בחרו כל חבר פעם אחת');send(values.map(Number))});return}
 if(G===16){
 if(!k){if(lead)return wait();say(q);return input('רמז במילה אחת',x=>/\s/.test(x)||x===q?note('מילה אחת שונה מהמילה הסודית'):send(x))}
 say(z.clues.join(' · ')||'כל הרמזים נמחקו!');return lead?input('נחשו את המילה'):line(name(l)+' מנחש')}
 if(G===18){
 say(lead?'מה הכי אהוב עליך?':'מה '+name(l)+' הכי אוהב?');line('לחצו מהראשון לאחרון')
 let order=[],display=line(''),items=q.split('/');items.forEach((x,a)=>{let el=btn(x,()=>{order.push(a);el.disabled=true;display.textContent=order.map(i=>items[i]).join(' ← ');ok.disabled=order.length!==5})})
 let ok=btn('שליחה',()=>send(order));ok.disabled=true;btn('מחדש',()=>{renderKey='';arcRender(s)});return}
 if(G===19){
 let field=add(box,'div');field.className='road'
 for(let y=0;y<6;y++)for(let x=0;x<7;x++)add(field,'div',x===z.x&&y===z.y?['➡️','⬆️','⬅️','⬇️'][z.d]:x===5&&y===1?'🟢':x===3&&y>=2?'🚧':'·')
 line('עצרו עם הבלם על הירוק');['גז','בלם','שמאלה','ימינה'].forEach((x,a)=>{if(n<=4?a%n===j:j%4===a)btn(x,()=>send(a))});return}
 if(G===20){
 say('שורה '+(turn+1)+' · טעויות '+z.bad+'/3');line(name(l)+' מדריך את '+name(i))
 for(let y=7;y>=0;y--){let row=add(box,'div');for(let x=0;x<4;x++)add(row,'span',y<turn?'🟩':z.map?.[y]===x?'⭐':y===turn?'🟪':'⬜')}
 if(z.hint!=null)line('ההמלצה — '+(z.hint+1))
 if(lead||my){line(lead?'שליחת המלצה':'בחרו עמודה מימין');choice(['1','2','3','4'])}return}
 if(G===21){
 say('היעד '+q+' שניות');let clock=say('0.00'),start,el=btn('התחלה',()=>{if(start){send(Math.min(99999,Math.round((performance.now()-start)/10)));return}start=performance.now();el.textContent='עצירה';animate(clock,()=>{let dt=performance.now()-start;clock.textContent=dt<1000?(dt/1000).toFixed(2):'?.??'})})}
}

if(location.pathname!=='/'&&!media.hidden)voiceQuality(media,()=>Object.values(peers))
