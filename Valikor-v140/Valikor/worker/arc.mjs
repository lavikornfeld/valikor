const decks={
6:'ניצחון|הפתעה|גיבור על|כוכב רוק|חתול|רובוט|שחקן כדורגל',
7:'מנסה לתפוס זבוב|מאחר לרכבת|טועם לימון|זוכה בלוטו|רב עם המדפסת|פוגש חייזר',
8:'מיקרוגל|חתול|רכבת|אופנוע|גשם|צפצוף של משאית|שעון מעורר',
10:'גרב בודדה למיליונרים|מטרייה לדגים|שעון לעצלנים|כרית לאסטרונאוטים|נעל לליצן|מראה לחתולים',
12:'🚀|🐝|🛸|🐸|⚽',
13:'סושי/המבורגר|כלב/חתול|ים/בריכה|קיץ/חורף|לטוס/לקרוא מחשבות|מיינקראפט/פורטנייט|מתוק/מלוח',
14:'טעם גלידה|מדינה|ספורט|משהו אדום|שם של משחק|פרי|משהו בתיק|כלי נגינה|חיה עם זנב',
15:'אבניים/גלגל לעיצוב כלי חרס|מכתש/כלי לכתישה|קולמוס/כלי כתיבה|אסקופה/סף הדלת|פוזמק/גרב|זרבובית/פייה של כלי|אמתחת/שק לנשיאת חפצים|עפיץ/בעל טעם שמכווץ את הפה',
16:'פסנתר|מזלג|מעלית|קקטוס|רכבת|גלידה|מגנט|מחשב|מטרייה|אבוקדו|קשת',
17:'אם הייתי מנהל בית הספר…|המצאה שחייבת להתקיים…|הייתי קורא לחתול שלי…|בחופשה מושלמת אני…|אם הייתי בלתי נראה…',
18:'פיצה/סושי/פסטה/המבורגר/פלאפל|ים/קולנוע/בריכה/פארק/בית|כדורגל/שחייה/ריצה/טניס/כדורסל',
22:'חתול|אופניים|מטוס|גלידה|אריה|טירה|רובוט|צב|משקפיים|דולפין'}
const rnd=n=>Math.floor(Math.random()*n),shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=rnd(i+1);[a[i],a[j]]=[a[j],a[i]]}return a},norm=v=>String(v).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
function begin(s){
 let g=s.g,n=s.p.length,l=(s.rounds||0)%n,deck=(decks[g]||'').split('|')
 if(!s.bag.length)s.bag=shuffle(deck.slice())
 let q=s.bag.pop(),z=s.z={l,i:l,k:0,q,A:{},V:{},pts:Array(n).fill(0),seed:rnd(10000),turn:0,end:0}
 s.rounds=(s.rounds||0)+1;s.r++;s.phase=1
 if(g===0){z.jobs=s.p.map(()=>rnd(4));z.sent={};z.done=0;z.end=Date.now()+48000}
 if(g===5)z.end=Date.now()+11000
 if(g===7||g===10)z.tasks=shuffle(deck).concat(shuffle(deck.slice())).slice(0,n)
 if(g===19)Object.assign(z,{x:1,y:4,d:0,go:false,end:Date.now()+63000})
 if(g===20)Object.assign(z,{map:Array.from({length:8},()=>rnd(4)),bad:0,i:(l+1)%n})
 if(g===21)z.q=s.rounds===1?'7.32':(3+rnd(800)/100).toFixed(2)
 if(g===23)z.stack=[[20,80]]
}
function move(s,m,b){
 let g=s.g,z=s.z,P=s.p,n=P.length,j=P.indexOf(m),{l,i,k,A,V,pts}=z,u=b.v,now=Date.now(),ids=P.map((_,i)=>i),next=(i+1)%n
 let finish=(note='',all=0)=>{z.note=note;s.phase=3;pts.forEach((x,i)=>P[i].score+=pts[i]=x+all);return true}
 let win=yes=>finish(yes?'הצלחתם יחד!':'נסו שוב בסיבוב הבא',+yes)
 let stage=()=>{z.k++;z.end=0;return true}
 if(z.end&&now>=z.end){
 if([0,5,19].includes(g))return finish(g===5?'רצף מסירות: '+z.turn:'נגמר הזמן')
 if(g===3)return finish('החפץ היה '+A[l].text)
 if([7,10].includes(g)){z.turn++;z.i=next;z.end=0;if(z.turn===n)stage();return true}
 if([9,11].includes(g))return stage()
 }
 if(g===19&&z.go&&now>=z.tick){
 let d=[[1,0],[0,-1],[-1,0],[0,1]][z.d],x=z.x+d[0],y=z.y+d[1]
 if(x>=0&&x<7&&y>=0&&y<6&&!(x===3&&y>=2)){z.x=x;z.y=y}else z.go=false
 z.tick=now+1500;if(b.a!=='move')return true
 }
 if(b.a!=='move'||b.k!==k||b.turn!==z.turn)return false
 let str=typeof u==='string'&&u.trim()&&u.length<=140,num=Number.isInteger(u),idx=num&&ids.includes(u),submit=(D,players,then)=>{if(j in D||!players.includes(j))return false;D[j]=u;if(players.every(x=>x in D))then();return true},others=ids.filter(x=>x!==l)
 if(g===0){
 if(u==='send'){z.sent[j]=true;return true}
 if(!num)return false
 let h=(j+n-1)%n
 if(z.jobs[h]===u){z.jobs[h]=(u+1+rnd(3))%4;delete z.sent[h];if(++z.done>=2*n)return win(true)}else z.end-=2000
 return true
 }
 if([1,2,4,21,25,26,27].includes(g)&&num&&u>=0&&u<=({1:24,2:5,4:6,21:99999,25:10,26:2000,27:8})[g])return submit(A,ids,()=>{let values=ids.map(x=>g===26?2000-A[x]:g===21?-Math.abs(A[x]-Math.round(z.q*100)):A[x]);ids.forEach(x=>pts[x]=+(values[x]===Math.max(...values)&&(g===21||values[x]>0)));finish()})
 if(g===5&&j===i){z.turn++;z.i=next;z.end=now+8000;return z.turn===20?win(true):true}
 if(g===19&&num&&u>=0&&u<4&&(n<=4?u%n===j:j%4===u)){
 if(u===0){z.go=true;z.tick=now+600}
 if(u===1){z.go=false;if(z.x===5&&z.y===1)return win(true)}
 if(u>=2)z.d=(z.d+(u===2?1:3))%4
 return true}
 if(g===20&&num&&u>=0&&u<4){
 if(j===l){z.hint=u;return true}
 if(j!==i)return false
 if(z.map[z.turn]!==u){z.bad++;return z.bad===3?win(false):true}
 delete z.hint;if(++z.turn===8)return win(true)
 if(z.turn===4)z.l=(l+1)%n
 z.i=next===z.l?(next+1)%n:next;return true}
 if(g===23&&j===i&&Number.isFinite(u)){
 let [a,b]=z.stack.at(-1),left=Math.max(a,u),right=Math.min(b,u+b-a)
 if(right-left<1||z.turn===50)return finish('גובה '+z.turn+' · שיא החדר '+(s.best||0),z.turn)
 z.stack.push([left,right]);z.i=next;s.best=Math.max(s.best||0,++z.turn);return true}
 if(g===22&&j===i){
 if(z.turn===n-1&&str){V[j]=u;return win(norm(u)===norm(z.q))}
 if(z.turn<n-1&&u?.file){z.drawing=u.file;z.i=next;z.turn++;return true}}
 if(g===24){
 if(!k&&j===l&&Array.isArray(u)&&u.length&&u.length<=4&&u.every(a=>Array.isArray(a)&&a.length>=2&&a.length<=250&&a.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=400)))){z.paths=u;return stage()}
 if(k&&[0,1].includes(u))return submit(A,others,()=>{others.forEach(x=>pts[A[x]?x:l]++);finish()})}
 if(g===3){
 if(!k&&j===l&&u?.file&&norm(u.text)){A[l]=u;stage();z.end=now+32000;return true}
 if(k&&j!==l&&str&&!pts[j]){V[j]=u;if(norm(u)===norm(A[l].text))pts[j]=Math.min(6,Math.ceil((z.end-now)/5000));return others.every(x=>pts[x])?finish('החפץ היה '+A[l].text):true}}
 if([7,9,10,11].includes(g)){
 if(g===11&&!k&&str)return submit(A,others,()=>{z.words=shuffle(Object.values(A).flatMap(x=>x.split(/\s+/))).slice(0,10);while(z.words.length<4)z.words.push(['בננה','רכבת','כובע','פופקורן'][z.words.length]);stage()})
 if(k===(g===11?1:0)&&j===i&&!z.end){z.end=now+({7:25000,9:30000,10:20000,11:(z.words?.length||0)*5000})[g];return true}
 if(k!==(g===11?2:1))return false
 if([9,11].includes(g)&&[0,1].includes(u))return submit(V,others,()=>{pts[l]=+(Object.values(V).reduce((a,b)=>a+b,0)>others.length/2);finish()})
 }
 if([6,7,10,12].includes(g)&&k&&idx&&u!==j&&(g!==7||n===3||(u+1)%n!==j))return submit(V,ids,()=>{ids.forEach(x=>{if(g!==6||V[V[x]]===x)pts[V[x]]++;if(g===7)pts[(V[x]+1)%n]++});finish()})
 if([6,8,12,15,17].includes(g)&&!k&&([15,17].includes(g)?str:u?.file))return submit(A,ids,()=>{z.order=shuffle(g===15?[...ids,n]:ids.slice());stage()})
 if([8,17].includes(g)&&k&&Array.isArray(u)&&u.length===n&&new Set(u).size===n&&u.every(x=>ids.includes(x)))return submit(V,ids,()=>{ids.forEach(x=>pts[x]=V[x].filter((y,h)=>y!==x&&y===z.order[h]).length);finish()})
 if(g===15&&k&&num&&u>=0&&u<=n&&z.order[u]!==j)return submit(V,ids,()=>{ids.forEach(x=>pts[z.order[V[x]]===n?x:z.order[V[x]]]++);finish('הפירוש האמיתי — '+z.q.split('/')[1])})
 if(g===13&&num&&u>=0&&u<2+k)return submit(k?V:A,ids,()=>{if(!k)return stage();let count=Object.values(A).reduce((a,b)=>a+b,0),w=count===n/2?2:+(count>n/2);ids.forEach(x=>pts[x]=+(V[x]===w));finish([...z.q.split('/'),'תיקו'][w]+' · '+(n-count)+' מול '+count)})
 if(g===14&&str&&norm(u))return submit(A,ids,()=>{ids.forEach(x=>pts[x]=+!ids.some(y=>x!==y&&norm(A[x])===norm(A[y])));finish()})
 if(g===16&&str){
 if(!k&&!/\s/.test(u)&&norm(u)&&norm(u)!==norm(z.q))return submit(A,others,()=>{z.clues=Object.values(A).filter(x=>Object.values(A).filter(y=>norm(y)===norm(x)).length===1);stage()})
 if(k&&j===l){V[j]=u;return win(norm(u)===norm(z.q))}}
 if(g===18&&Array.isArray(u)&&u.slice().sort().join('')==='01234'&&u.length===5)return submit(A,ids,()=>{others.forEach(x=>pts[x]=A[x].filter((y,h)=>y===A[l][h]).length);finish()})
 return false
}
function view(s,m){
 let g=s.g,j=s.p.indexOf(m),n=s.p.length,z=s.z
 if(!s.phase)return null
 if(s.phase===3)return z
 let {l,i,k,q,A,V,order,tasks,map,jobs,sent,words,...rest}=z
 let h=(j+n-1)%n
 let out={...rest,i,l,k,q,ready:Object.keys(k?V:A),submitted:j in (k?V:A)}
 if(g===0)Object.assign(out,{job:jobs[j],sent:sent[j],hint:sent[h]?jobs[h]:null})
 if(g===20&&l===j)out.map=map
 if(g===16&&l===j||g===22&&l!==j)out.q=''
 if(tasks)out.q=g===10||j===i?tasks[i]:''
 if(g===11&&words&&z.end)out.words=words.slice(0,Math.max(1,words.length-Math.ceil((z.end-Date.now())/5000)+1))
 if(g===15)out.q=q.split('/')[0]
 if(g===3&&k){out.photo=A[l].file;out.guess=V[j];out.submitted=!!z.pts[j]}
 if(k&&[6,12].includes(g))out.files=A
 if(k&&[15,8,17].includes(g)){out.options=order.map(x=>x===n?q.split('/')[1]:A[x]);out.mine=order.indexOf(j)}
 if(g===24)out.submitted=j in A
 return out
}
