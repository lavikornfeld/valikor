const challenges=['המריאו יחד','רצף של 8 פעימות','שמרו 4 לבבות','זהו חפץ לפני 10 השניות האחרונות','עברו 4 קירות','השלימו 10 מסירות','התאימו פוזה לחבר','זכו בקול לדיבוב או לפנטומימה','זהו שני קולות','שרדו את השאלות','קבלו קול לפרסומת','הצליחו כשדרן','קבלו קול לפסקול','נחשו את הרוב','כתבו תשובה ייחודית','זהו את הפירוש האמיתי','פתרו את הרמזים יחד','זהו שני כותבים','דייקו בשלושה מקומות','החנו יחד','עברו את הרצפה','עצרו עד רבע שנייה מהיעד','פענחו את הציור','בנו חמש קומות','שרדו או פגעו בשחקן','זכרו חמישה הבזקים','ממוצע מתחת ל־400 מ״ש','פצחו בחמישה ניסיונות','זהו את השאלה השונה']
async function creditRound(s,code,B){
 const g=s.g??28,z=s.z
 await Promise.all(s.p.map(async(p,j)=>{
 if(!p.uid||p.uid==='owner')return
 const base=g===28?+(p.vote===s.odd):z.pts[j],v=z?.A[j]
 const goal=({1:v>=8,2:v>=4,3:base>=3,4:v>=4,5:z?.turn>=10,8:base>=2,15:z?.order?.[z?.V[j]]===s.p.length,17:base>=2,18:base>=3,21:Math.abs(v-Math.round(Number(z?.q)*100))<=25,23:base>=5,25:v>=5,26:v<400,27:v>=4})[g]??(base>0)
 await updateAccountWallet(B,'points/wallets/'+p.uid,w=>{
 let key=code+'-'+s.r;w.receipts??=[];if(w.receipts.includes(key))return false
 w.receipts=w.receipts.slice(-99).concat(key)
 let powers=w.arc?.[g]||{},bonus=(powers.double?base:0)+(powers.goal&&goal?5:0)
 changeBalance(w,base+bonus);w.lastArc={key,base,bonus};return true
 })
 }))
}
function scopeOf(url){
 let v=url.searchParams.get('page')||'object'
 return /^(home|object|different|[0-9]|1[0-9]|2[0-7])$/.test(v)?v:null
}
function template(scope){
 if(scope==='object')return gamePage
 if(scope==='home')return hubPage
 let h=hubPage.replace('<div id=hub>','<div id=hub hidden>').replace('<main id=game hidden>','<main id=game>')
 if(scope==='different')return h
 let [title,min,rules]=catalog[+scope]
 return h.replace('<h1>מי קיבל שאלה שונה?</h1>','<h1>'+title+'</h1>').replace(/(<div id=entry>.*?<p>).*?<\/p>/,'$1'+rules.split('. ')[0]+'.</p>')
}
function editorFor(html,scope){
 if(scope==='object')return html
 let home=scope==='home'
 let path=home?'/':scope==='different'?'/different':'/games/'+scope
 return html.replace('<a href="/play">בדיקת משחק יחיד</a>','<a href="'+path+'" target="_blank">בדיקת הדף</a>').replace('<a href="/room">בדיקת מולטיפלייר</a>','').replaceAll('#home h1',home?'#hub h1':'#game h1').replaceAll('#home p',home?'#hub .tagline':'#entry p').replaceAll("'#start'",home?"'#explore'":"'#entry button'").replace("fetch('/api/editor'", "fetch('/api/editor?page="+scope+"'").replace('background-color:\'+color+\'}','background-color:\'+color+\'!important}').replace("page.head.append(document.getElementById('site-font').cloneNode(true));",'').replace('<main>','<main><h2>עריכת '+(home?'דף הבית':scope==='different'?'מי קיבל שאלה שונה?':catalog[+scope][0])+'</h2>')
}
async function portal(request,env,url,ctx,user,owner){
 let scope=url.pathname==='/'?'home':url.pathname.split('/').pop(),home=scope==='home'
 let saved=await env.BUCKET.get('pages/'+scope),page=saved?await saved.text():template(scope)
 page=valikorBrand(page)
 let account=home?(user?'<span>שלום, '+escapeHtml(user.name)+'</span>'+(owner?'<a href="/signout-with-chatgpt?return_to=%2F">התנתקות</a>':'<form method="post" action="/?mode=logout"><button>התנתקות</button></form>'):'<button id="loginOpen">התחברות / הרשמה</button>'):''
 let admin=owner?'<a href="/manage?page='+scope+'">שינוי האתר</a>':''
 let controls='<div id="portal" data-user="'+(user?'yes':'')+'" data-owner="'+(owner?'yes':'')+'" data-goal="'+(home?'':challenges[scope==='different'?28:+scope])+'">'+account+admin+(user?'<button id="shopOpen">'+(home?'הארנק שלי':'חנות כוחות')+' ◆ <span id="coins">…</span></button>':'')+'</div>'
 if(home)page=homeSEO(page)
 page=page.replace('</head>','<script defer src="/radio.js"></script><script defer src="/teleport.js"></script></head>').replace(/<header\b/i,()=>controls+'<header')
 return new Response(addMaintenanceScreen(page,owner,await currentMaintenance(env)),{headers:{...headers,'Content-Type':'text/html;charset=utf-8',...await visitHeaders(request,env,ctx)}})
}

function homeMetadata(){
 const name='Valikor'
 const description='ב־Valikor אפשר לבחור מתוך 30 משחקים בעברית, לשחק לבד או לפתוח חדר לחברים. נסו את תביא את החפץ! ואת מי קיבל שאלה שונה?'
 return '<meta name="google-site-verification" content="VMAFw_uJXBoF1xx7C4C3RehQM688PDfJwuNNDXXo1Hw" /><title>'+name+'</title><link rel="canonical" href="'+publicUrl+'"><meta name="description" content="'+description+'"><meta property="og:site_name" content="'+name+'"><script type="application/ld+json">'+JSON.stringify({'@context':'https://schema.org','@type':'WebSite',name,url:publicUrl,inLanguage:'he',description})+'</script>'
}
function homeSEO(page){
 return page.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i,head=>head
 .replace(/<title\b[^>]*>[\s\S]*?<\/title>|<link\b[^>]*\brel=["']?canonical\b[^>]*>|<meta\b[^>]*(?:name=["']?description\b|property=["']?og:site_name\b)[^>]*>/gi,'')
 .replace(/<\/head>/i,homeMetadata()+'</head>'))
}

function valikorBrand(page){
 return page
  .replace(/Lavi Kornfeld\s*<em>Games<\/em>\s*<b class="sub">[\s\S]*?<\/b>/gi,'Valikor')
  .replace(/Lavi Kornfeld Games\s*\|\s*אתר המשחקים של לביא קורנפלד/gi,'Valikor')
  .replace(/Lavi Kornfeld Games/gi,'Valikor')
  .replace(/אתר המשחקים של לביא קורנפלד|האתר הרשמי של לביא קורנפלד|ניהול האתר של לביא קורנפלד|לביא קורנפלד/g,'Valikor')
}
