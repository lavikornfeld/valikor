const publicUrl = 'https://valikor.com/';
const noIndex = {'X-Robots-Tag':'noindex'};
const ownerLink = /<!-- owner-link -->[\s\S]*?<!-- \/owner-link -->/g;
function isOwner(request,env) {
  // Plain Cloudflare: signed owner session cookie (verified once per
  // request in fetch and cached on env). ChatGPT Sites: identity headers.
  if (env.__ownerSession) return true;
  const email = request.headers.get('oai-authenticated-user-email');
  return Boolean(request.headers.get('oai-authenticated-user-id') && email &&
    env.EDITOR_OWNER_EMAIL && email.toLowerCase() === env.EDITOR_OWNER_EMAIL.toLowerCase());
}

const ownerPasswordKey = 'owner/password-hash';
async function storedOwnerHash(env) {
  try {
    const entry = env.BUCKET ? await env.BUCKET.get(ownerPasswordKey) : null;
    return entry ? normalizeOwnerHash(await entry.text()) : '';
  } catch { return ''; }
}
// The env secret wins when set; otherwise the hash saved by first-time
// setup in storage is the owner password hash.
async function effectiveOwnerHash(env) {
  return envOwnerPasswordHash(env) || await storedOwnerHash(env);
}
const ownerField = (label,name,type,autocomplete,extra='') =>
  '<label>' + label + '<input type="' + type + '" name="' + name + '" autocomplete="' + autocomplete +
  '" required ' + extra + ' style="display:block;width:100%;margin-top:6px;padding:10px;' +
  'border-radius:10px;border:0;box-sizing:border-box"></label>';
const ownerLoginPage = (error,setup) => '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1"><title>כניסת מנהל — Valikor</title>' +
  '<body style="font-family:system-ui,sans-serif;background:#11132d;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0">' +
  '<form method="post" action="/api/owner-login" style="display:grid;gap:12px;width:min(88vw,320px)">' +
  '<h1 style="margin:0">' + (setup ? 'הגדרת סיסמת מנהל' : 'כניסת מנהל') + '</h1>' +
  (setup ? '<p style="margin:0">זו הכניסה הראשונה: הזן את קוד ההגדרה החד־פעמי ובחר סיסמת מנהל.</p>' : '') +
  (error ? '<p style="color:#ffb8d9;margin:0">' + error + '</p>' : '') +
  (setup
    ? ownerField('קוד הגדרה חד־פעמי','setup_code','text','one-time-code','dir="ltr"') +
      ownerField('סיסמה חדשה (8 תווים לפחות)','password','password','new-password','minlength="8"') +
      ownerField('אישור סיסמה','confirm','password','new-password','minlength="8"')
    : ownerField('סיסמה','password','password','current-password')) +
  '<button style="padding:12px;border:0;border-radius:10px;background:#8ee8ff;font-weight:700;cursor:pointer">' +
  (setup ? 'שמירה וכניסה' : 'כניסה') + '</button>' +
  '</form></body></html>';

async function ownerLogin(request,env,url) {
  const setup = !envOwnerPasswordHash(env) && !await storedOwnerHash(env);
  if (request.method === 'GET') {
    if (isOwner(request,env)) return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/manage'}});
    return html(ownerLoginPage('',setup),{...noIndex,'Cache-Control':'no-store'});
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return fail('הבקשה נדחתה.',403);
  if (url.pathname === '/api/owner-logout') {
    return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/',
      'Set-Cookie':ownerCookieName+'=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax'}});
  }
  const limit = await rateLimit(env.BUCKET,'owner-login',clientIp(request),5,10*60*1000);
  if (!limit.allowed) return tooMany(limit.retryAfterSeconds);
  const raw = await readSmallBody(request,1024);
  const fields = new URLSearchParams(raw === null ? '' : raw);
  const password = fields.get('password') || '';
  const page = error => html(ownerLoginPage(error,setup),{...noIndex,'Cache-Control':'no-store'});
  if (setup) {
    if (!await checkOwnerSetupCode(fields.get('setup_code') || '',env)) {
      return page('קוד ההגדרה שגוי.');
    }
    if (password.length < 8) return page('הסיסמה צריכה להיות באורך 8 תווים לפחות.');
    if (password !== (fields.get('confirm') || '')) return page('הסיסמאות לא תואמות.');
    if (!env.BUCKET) return page('לא ניתן לשמור כרגע. נסה שוב.');
    const hash = await sha256Hex(password);
    // Create-only write: setup works exactly once, even under a race.
    if (!await env.BUCKET.put(ownerPasswordKey,hash,{onlyIf:{etagDoesNotMatch:'*'}})) {
      return page('סיסמת המנהל כבר הוגדרה. רענן את העמוד והתחבר.');
    }
    return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/manage',
      'Set-Cookie':await createOwnerSessionCookieWithHash(hash)}});
  }
  const hash = await effectiveOwnerHash(env);
  if (!await checkOwnerPasswordWithHash(password,hash)) return page('הסיסמה שגויה.');
  return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/manage',
    'Set-Cookie':await createOwnerSessionCookieWithHash(hash)}});
}
const pageKey = 'game-page.html';
const maxPageBytes = 300000;
const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'same-origin','X-Frame-Options':'SAMEORIGIN',
  'Permissions-Policy':'camera=(self), microphone=(self), geolocation=()'};
const json = (data,status=200) => Response.json(data,{status,headers});
function applyFont(page) {
  const style = '<style id="site-font">@font-face{font-family:Birzia;src:url(data:font/otf;base64,'+fontData+') format("opentype");font-display:swap}body,body *{font-family:Birzia,system-ui,sans-serif!important}body{-webkit-text-stroke:.35px #000}h1,h2,#clock{-webkit-text-stroke:.85px #000}textarea,input{-webkit-text-stroke:0}@supports (background-clip:text){   body{--split-ink:linear-gradient(to left,#ffb8d9 50%,#a0e5ff 50%)}   #home h1,#home p,#prompt,#notice,#clock{width:fit-content}   #home h1,#home p,#prompt,#notice{margin-inline:auto}   :is(h1,h2,p,label,summary,#clock,#score,footer span,footer a){     background-image:var(--split-ink);background-clip:text;color:transparent;     -webkit-text-stroke:.45px #000   }   :is(h1,h2,#clock){-webkit-text-stroke:.85px #000}   #score{background-color:transparent;background-image:var(--split-ink),linear-gradient(#fff,#fff);background-clip:text,padding-box}   :is(button,.download,main>a){--control-color:#254aac} :is(button,.download,main>a):is(:hover,:not(:hover)){     background-image:var(--split-ink),linear-gradient(var(--owner-control-color,var(--control-color)),var(--owner-control-color,var(--control-color)));     background-clip:text,padding-box;color:transparent;-webkit-text-stroke:.45px #000   }   :is(button,.download,main>a):hover{--control-color:#1c3887}   :is(button,.download).secondary{--control-color:#e5efff}   :is(button,.download).secondary:hover{--control-color:#d3e4ff}   input,textarea{color:#172a50} }</style>';
  const headEnd = /<\/head\s*>/i;
  if (headEnd.test(page)) return page.replace(headEnd,()=>style+'</head>');
  return page.replace(/<html[^>]*>/i,tag=>tag+style);
}
const logoUrl = 'data:image/png;base64,'+logoData;
const prankStyles = `<style>
#timing:has(#too-lazy){grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"skip clock prank" "track track track";gap:6px}
#timing:has(#too-lazy) #skip{grid-area:skip}
#timing:has(#too-lazy) #clock{grid-area:clock;justify-self:center;text-align:center}
#timing:has(#too-lazy) #track{grid-area:track}
#timing:has(#too-lazy) #too-lazy{grid-area:prank}
@media(max-width:480px){
  #timing:has(#too-lazy)>button{padding:9px 8px;margin-inline:0;font-size:.88rem}
  #timing:has(#too-lazy) #clock{font-size:1.05rem}
}
#prank[open]{display:grid;grid-template-rows:1fr auto;place-items:center;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;border-radius:0;padding:24px;background:linear-gradient(140deg,#a0e5ff,#ebd4ff,#ffb8d9);text-align:center}
#prank h2{font-size:clamp(52px,16vw,180px);line-height:1.05;margin:0;-webkit-text-stroke:clamp(1px,.24vw,3px) #000}
#prank form{margin-bottom:max(10px,env(safe-area-inset-bottom))}
</style>`;
const prankDialog = `<dialog id="prank" aria-labelledby="prank-title">
<h2 id="prank-title">בעיה שלך!</h2>
<form method="dialog"><button autofocus>לחזור לדף הבית</button></form>
</dialog>
<script>
document.getElementById('too-lazy').addEventListener('click', () => {
  if (typeof home !== 'function') return;
  home();
  document.getElementById('prank').showModal();
});
</script>`;

function addPrankButton(page) {
  const skipButton = /(<button\b[^>]*\bid=["']skip["'][^>]*>[\s\S]*?<\/button>)/i;
  if (!skipButton.test(page) || page.includes('id="too-lazy"') || !/<\/body\s*>/i.test(page)) return page;
  return page
    .replace(skipButton,'$1<button id="too-lazy" class="secondary" type="button">אין לי כוח להביא</button>')
    .replace(/<\/head\s*>/i,()=>prankStyles+'</head>')
    .replace(/<\/body\s*>/i,()=>prankDialog+'</body>');
}

const paintStyles = `<style>
body:has(.paint-layer){isolation:isolate;background:#f9f4ff}
.paint-layer{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.paint-layer::before{content:"";position:absolute;inset:-14% 0 0;background:
  radial-gradient(ellipse 47% 29% at 8% 91%,#ff95ca 98%,transparent 100%),
  radial-gradient(ellipse 48% 34% at 94% 88%,#79dcff 98%,transparent 100%),
  linear-gradient(106deg,#ffacd7 0 39%,#d2c9ff 50%,#a1e8ff 62% 100%);
  border-radius:0 0 42% 46% / 0 0 9% 13%;transform-origin:top;animation:paint-fill 28s ease-in-out both}
.paint-splash{position:absolute;left:var(--x);top:var(--y);width:var(--size);aspect-ratio:1;translate:-50% -50%;color:#ff79b9}
.paint-splash:nth-child(even){color:#55cfff}
.paint-splash::before{content:"";position:absolute;inset:0;background:currentColor;rotate:var(--tilt);
  clip-path:polygon(13% 48%,24% 42%,28% 36%,21% 31%,20% 25%,23% 21%,29% 20%,34% 23%,38% 28%,43% 27%,44% 21%,39% 11%,39% 5%,42% 1%,47% 0%,51% 3%,53% 9%,51% 17%,48% 23%,49% 28%,54% 29%,62% 24%,66% 25%,68% 29%,73% 24%,78% 23%,82% 26%,83% 30%,80% 34%,73% 36%,73% 41%,80% 43%,88% 41%,94% 37%,98% 37%,100% 40%,98% 44%,90% 47%,81% 48%,77% 51%,79% 55%,85% 55%,91% 54%,94% 57%,94% 61%,90% 64%,83% 62%,77% 63%,72% 67%,72% 74%,78% 81%,86% 82%,93% 84%,96% 89%,96% 95%,92% 99%,86% 100%,80% 97%,76% 91%,74% 84%,67% 78%,63% 76%,59% 81%,57% 87%,58% 91%,56% 95%,51% 96%,48% 93%,48% 89%,51% 84%,49% 79%,44% 78%,41% 82%,39% 89%,36% 90%,33% 88%,35% 82%,35% 78%,30% 76%,27% 73%,29% 68%,26% 65%,21% 67%,17% 73%,13% 74%,11% 71%,12% 66%,17% 62%,18% 58%,12% 57%,7% 59%,2% 58%,0% 54%,2% 50%,7% 49%)}
.paint-splash::after{content:"";position:absolute;left:15%;top:24%;width:10%;height:7%;rotate:-32deg;background:currentColor;border-radius:60% 40% 65% 35%;box-shadow:-1.15em 1.04em 0 -.08em,3.6em -1.45em 0 -.11em,5.2em .45em 0 -.18em}
.paint-splash i{position:absolute;top:65%;left:var(--drip-x);width:var(--drip-width);height:var(--length);border-radius:0 0 999px 999px;background:currentColor;transform-origin:top;animation:paint-stretch 8s ease-in-out infinite alternate;animation-delay:var(--delay)}
.paint-splash i::after{content:"";position:absolute;left:12%;bottom:-5px;width:76%;aspect-ratio:1;background:currentColor;border-radius:45% 55% 62% 38%;animation:paint-drop 8s cubic-bezier(.45,0,1,.6) infinite;animation-delay:var(--delay)}
@keyframes paint-fill{from{transform:scaleY(.03)}to{transform:scaleY(1.14)}}
@keyframes paint-stretch{from{transform:scaleY(.64)}to{transform:scaleY(1.24)}}
@keyframes paint-drop{0%,58%{transform:translateY(0);opacity:1}100%{transform:translateY(135px);opacity:0}}
@media(prefers-reduced-motion:reduce){.paint-layer::before,.paint-splash i,.paint-splash i::after{animation:none}}
</style>`;
const paintLocations = [
  [4,6,190,-24],[20,-2,156,13],[39,7,120,-14],[65,2,180,20],[83,9,145,-18],[98,3,210,18],
  [2,27,114,22],[12,38,174,-23],[91,33,122,-25],[101,45,202,27],
  [2,60,165,-17],[19,73,108,21],[84,64,156,17],[99,72,140,-26],
  [5,91,210,-19],[30,98,163,17],[65,92,133,-27],[93,95,212,23]
];
const paintLayer = '<div class="paint-layer" aria-hidden="true">'+paintLocations.map(([x,y,size,tilt],index)=>
  `<div class="paint-splash" style="--x:${x}%;--y:${y}%;--size:clamp(76px,${size/12}vw,${size}px);--tilt:${tilt}deg;--delay:-${(index%9)*.48}s"><i style="--drip-x:38%;--drip-width:4%;--length:${35+index%5*15}px"></i><i style="--drip-x:59%;--drip-width:6%;--length:${60+index%7*15}px"></i></div>`
).join('')+'</div>';

const extraObjects = [
  ['תיק גב','🎒','backpack'],
  ['תיק יד','👜','handbag'],
  ['מזוודה','🧳','suitcase'],
  ['מטרייה','☂️','umbrella'],
  ['עניבה','👔','tie'],
  ['דובי','🧸','teddy bear'],
  ['מייבש שיער','💨','hair drier'],
  ['מחשב נייד','💻','laptop'],
  ['מקלדת','⌨️','keyboard'],
  ['עכבר מחשב','🖱️','mouse'],
  ['טלפון נייד','📱','cell phone'],
  ['טלוויזיה','📺','tv'],
  ['שעון','🕒','clock'],
  ['אגרטל','🏺','vase'],
  ['עציץ','🪴','potted plant'],
  ['קערה','🥣','bowl'],
  ['מיקרוגל','♨️','microwave'],
  ['טוסטר','🍞','toaster'],
  ['תנור','♨️','oven'],
  ['מקרר','🧊','refrigerator'],
  ['כיור','🚰','sink'],
  ['כיסא','🪑','chair'],
  ['ספה','🛋️','couch'],
  ['מיטה','🛏️','bed'],
  ['שולחן אוכל','🍽️','dining table'],
  ['ספסל','🪑','bench'],
  ['תפוז','🍊','orange'],
  ['ברוקולי','🥦','broccoli'],
  ['גזר','🥕','carrot'],
  ['כריך','🥪','sandwich'],
  ['פיצה','🍕','pizza'],
  ['סופגנייה','🍩','donut'],
  ['עוגה','🍰','cake'],
  ['נקניקייה בלחמנייה','🌭','hot dog'],
  ['כדור ספורט','⚽','sports ball'],
  ['פריזבי','🥏','frisbee'],
  ['מחבט טניס','🎾','tennis racket'],
  ['סקייטבורד','🛹','skateboard'],
  ['עפיפון','🪁','kite'],
  ['אופניים','🚲','bicycle'],
].map(([label,emoji,modelClass])=>({label,emoji,classes:[modelClass]}));

const closeupObjects = [
  ['משקפי שמש','🕶️','sunglass','sunglasses'],
  ['ארנק','👛','wallet'],
  ['מגבת','🧺','bath towel'],
  ['כרית','🛏️','pillow'],
  ['גרב','🧦','sock'],
  ['נעל ספורט','👟','running shoe'],
  ['סנדל','🩴','sandal'],
  ['סווטשירט','👕','sweatshirt'],
  ['מכנסי ג׳ינס','👖','jean'],
  ['קלמר','✏️','pencil box'],
  ['מחדד','✏️','pencil sharpener'],
  ['מחק','✏️','rubber eraser'],
  ['סרגל','📏','rule'],
  ['מעטפה','✉️','envelope'],
  ['קופת חיסכון','🐷','piggy bank'],
  ['נר','🕯️','candle'],
  ['גליל נייר סופג','🧻','paper towel'],
  ['גליל נייר טואלט','🧻','toilet tissue'],
  ['מתקן לסבון','🧴','soap dispenser'],
  ['קרם הגנה','🧴','sunscreen'],
  ['מברשת מטאטא','🧹','broom'],
  ['שואב אבק','🧹','vacuum'],
  ['קומקום תה','🫖','teapot'],
  ['צלחת','🍽️','plate'],
  ['מחבת','🍳','frying pan'],
  ['מצקת','🥄','ladle'],
  ['מרית','🍳','spatula'],
  ['שקית ניילון','🛍️','plastic bag'],
  ['כדור טניס','🎾','tennis ball'],
  ['משרוקית','🎵','whistle'],
  ['מיקרופון','🎤','microphone'],
  ['גיטרה','🎸','acoustic guitar','electric guitar'],
  ['מלפפון','🥒','cucumber'],
  ['לימון','🍋','lemon'],
  ['אננס','🍍','pineapple'],
  ['רימון','🍎','pomegranate'],
  ['קלח תירס','🌽','corn'],
  ["כדורסל", "🔎", "basketball"],
  ["כדור גולף", "🔎", "golf ball"],
  ["כדור כדורעף", "🔎", "volleyball"],
  ["כדור קרוקט", "🔎", "croquet ball"],
  ["פאק הוקי", "🔎", "hockey puck"],
  ["שק אגרוף", "🔎", "punching bag"],
  ["משקולת יד", "🔎", "dumbbell"],
  ["חליל צד", "🔎", "flute"],
  ["אקורדיון", "🔎", "accordion"],
  ["מפוחית", "🔎", "harmonica"],
  ["אוקרינה", "🔎", "ocarina"],
  ["בנג׳ו", "🔎", "banjo"],
  ["כינור", "🔎", "violin"],
  ["צ׳לו", "🔎", "cello"],
  ["מרקה", "🔎", "maraca"],
  ["מטרונום", "🔎", "metronome"],
  ["מסכת צלילה", "🔎", "snorkel"],
  ["קסדת אופנוע", "🔎", "crash helmet"],
  ["קסדת פוטבול", "🔎", "football helmet"],
  ["עניבת פרפר", "🔎", "bow tie"],
  ["כובע מקסיקני", "🔎", "sombrero"],
  ["כובע רחצה", "🔎", "shower cap"],
  ["סינר", "🔎", "apron"],
  ["שמיכת טלאים", "🔎", "quilt"],
  ["סל קניות", "🔎", "shopping basket"],
  ["דלי", "🔎", "bucket"],
  ["מזלף", "🔎", "watering can"],
  ["משפך", "🔎", "funnel"],
  ["מסננת", "🔎", "colander"],
  ["פותחן בקבוקים", "🔎", "bottle opener"],
  ["פומפייה", "🔎", "grater"],
  ["כוס מדידה", "🔎", "measuring cup"],
  ["בקבוק סודה", "🔎", "pop bottle"],
  ["בקבוק מים", "🔎", "water bottle"],
  ["קנקן", "🔎", "pitcher"],
  ["מלחייה", "🔎", "saltshaker"],
  ["טיימר מטבח", "🔎", "timer"],
  ["מאוורר שולחני", "🔎", "electric fan"],
  ["ג׳ויסטיק", "🔎", "joystick"],
  ["רמקול", "🔎", "loudspeaker"],
  ["משקפת", "🔎", "binoculars"],
  ["מצפן", "🔎", "magnetic compass"],
  ["שעון חול", "🔎", "hourglass"],
  ["מדפסת", "🔎", "printer"],
  ["מקרן", "🔎", "projector"],
  ["רדיו", "🔎", "radio"],
  ["קלטת", "🔎", "cassette"],
  ["טייפ", "🔎", "tape player"],
  ["טלפון חוגה", "🔎", "dial telephone"],
  ["מנורת שולחן", "🔎", "table lamp"],
  ["אהיל", "🔎", "lampshade"],
  ["פקק", "🔎", "bottlecap"],
  ["אטב כביסה", "🔎", "clothespin"],
  ["כפתור", "🔎", "button"],
  ["סליל חוט", "🔎", "spool"],
  ["מדבקת פלסטר", "🔎", "band aid"],
  ["בושם", "🔎", "perfume"],
  ["שפתון", "🔎", "lipstick"],
  ["פודרייה", "🔎", "face powder"],
  ["פאה", "🔎", "wig"],
  ["תות", "🔎", "strawberry"],
  ["תאנה", "🔎", "fig"],
  ["קישוא", "🔎", "zucchini"],
  ["פלפל מתוק", "🔎", "bell pepper"],
  ["כרובית", "🔎", "cauliflower"],
  ["ארטישוק", "🔎", "artichoke"],
  ["בייגלה", "🔎", "pretzel"],
  ["בייגל", "🔎", "bagel"],
  ["גלידה", "🔎", "ice cream"],
  ["לחם צרפתי", "🔎", "french loaf"],
  ["צלחת גוואקמולי", "🔎", "guacamole"],
  ["ספל קפה", "🔎", "coffee mug"],
  ["כובע קאובוי", "🔎", "cowboy hat"],
  ["חולצת טריקו", "🔎", "jersey"],
  ["שמלת ערב", "🔎", "gown"],
  ["מועך תפוחי אדמה", "🔎", "potato masher"],
  ["מגש", "🔎", "tray"],
  ["קלסר", "🔎", "binder"],
  ["שעון מעורר", "🔎", "digital clock"],
  ["מברג", "🔎", "screwdriver"],
  ["משקל", "🔎", "scale"],
  ["פסנתר כנף", "🔎", "grand piano"],
  ["מצילת תופים", "🔎", "cymbal"],
  ["תוף", "🔎", "drum"],
  ["טמבורין", "🔎", "tambourine"],
  ["חצוצרה", "🔎", "cornet"],
  ["טרומבון", "🔎", "trombone"],
  ["סקסופון", "🔎", "sax"],
  ["אבוב", "🔎", "oboe"],
  ["נבל", "🔎", "harp"],
  ["מסכת תיאטרון", "🔎", "mask"],
  ["חשבונייה","🔎","abacus"],
  ["עבאיה","🔎","abaya"],
  ["גלימת סיום לימודים","🔎","academic gown"],
  ["פח אשפה","🔎","ashcan"],
  ["בלון","🔎","balloon"],
  ["עט כדורי","🔎","ballpoint"],
  ["מוט משקולות","🔎","barbell"],
  ["ברומטר","🔎","barometer"],
  ["חבית","🔎","barrel"],
  ["מריצה","🔎","barrow"],
  ["כדור בייסבול","🔎","baseball"],
  ["עריסה","🔎","bassinet"],
  ["בסון","🔎","bassoon"],
  ["כובע שחייה","🔎","bathing cap"],
  ["כוס מעבדה","🔎","beaker"],
  ["סינר לתינוק","🔎","bib"],
  ["בית לציפורים","🔎","birdhouse"],
  ["עניבת שרוך","🔎","bolo tie"],
  ["כובע מצנפת","🔎","bonnet"],
  ["כוננית ספרים","🔎","bookcase"],
  ["לוחית הקדשה","🔎","brass"],
  ["אבזם","🔎","buckle"],
  ["קלחת","🔎","caldron"],
  ["פותחן קופסאות שימורים","🔎","can opener"],
  ["קרדיגן","🔎","cardigan"],
  ["מראה לרכב","🔎","car mirror"],
  ["אריזת קרטון","🔎","carton"],
  ["נגן קלטות","🔎","cassette player"],
  ["נגן תקליטורים","🔎","cd player"],
  ["שרשרת חוליות","🔎","chain"],
  ["שריון שרשראות","🔎","chain mail"],
  ["פעמוני רוח","🔎","chime"],
  ["ויטרינה לכלים","🔎","china cabinet"],
  ["גרב חג לקישוט","🔎","christmas stocking"],
  ["קנקן קפה","🔎","coffeepot"],
  ["מנעול קומבינציה","🔎","combination lock"],
  ["חוברת קומיקס","🔎","comic book"],
  ["קונכייה","🔎","conch"],
  ["מרק צח","🔎","consomme"],
  ["פותחן שעם","🔎","corkscrew"],
  ["מיטת עריסה","🔎","cradle"],
  ["ארגז עץ","🔎","crate"],
  ["שריון חזה","🔎","cuirass"],
  ["שולחן כתיבה","🔎","desk"],
  ["חיתול נקי","🔎","diaper"],
  ["מדיח כלים","🔎","dishwasher"],
  ["שטיח כניסה","🔎","doormat"],
  ["בצק","🔎","dough"],
  ["מקל תיפוף","🔎","drumstick"],
  ["סיר ברזל יצוק","🔎","dutch oven"],
  ["צעיף נוצות","🔎","feather boa"],
  ["ארונית תיוק","🔎","file"],
  ["תורן דגל","🔎","flagpole"],
  ["כיסא מתקפל","🔎","folding chair"],
  ["עט נובע","🔎","fountain pen"],
  ["קרן יער","🔎","french horn"],
  ["מעיל פרווה","🔎","fur coat"],
  ["גביע","🔎","goblet"],
  ["גונג","🔎","gong"],
  ["חממה","🔎","greenhouse"],
  ["סיכת שיער","🔎","hair slide"],
  ["סל כביסה","🔎","hamper"],
  ["מטפחת בד","🔎","handkerchief"],
  ["כונן קשיח","🔎","hard disc"],
  ["חלת דבש","🔎","honeycomb"],
  ["וו תלייה","🔎","hook"],
  ["חצאית חישוק","🔎","hoopskirt"],
  ["סיר חם","🔎","hot pot"],
  ["קרטיב","🔎","ice lolly"],
  ["מגהץ","🔎","iron"],
  ["דלעת מגולפת","🔎","jack-o'-lantern"],
  ["קימונו","🔎","kimono"],
  ["חלוק מעבדה","🔎","lab coat"],
  ["מכסחת דשא","🔎","lawn mower"],
  ["מכסה עדשה","🔎","lens cap"],
  ["פותחן מעטפות","🔎","letter opener"],
  ["נעל מוקסין","🔎","loafer"],
  ["תחליב גוף","🔎","lotion"],
  ["לופה","🔎","loupe"],
  ["תיק דואר","🔎","mailbag"],
  ["תיבת דואר","🔎","mailbox"],
  ["בגד גוף","🔎","maillot"],
  ["תפריט","🔎","menu"],
  ["קערת ערבוב","🔎","mixing bowl"],
  ["מודם","🔎","modem"],
  ["כובע סיום תואר","🔎","mortarboard"],
  ["כילה","🔎","mosquito net"],
  ["צווארון תמיכה","🔎","neck brace"],
  ["שרשרת לצוואר","🔎","necklace"],
  ["מחשב נייד קטן","🔎","notebook"],
  ["עוגב","🔎","organ"],
  ["אוסצילוסקופ","🔎","oscilloscope"],
  ["חצאית עליונה","🔎","overskirt"],
  ["מברשת צבע","🔎","paintbrush"],
  ["פיג׳מה","🔎","pajama"],
  ["חליל פאן","🔎","panpipe"],
  ["כן תצוגה","🔎","pedestal"],
  ["צלחת פטרי","🔎","petri dish"],
  ["מכונת צילום","🔎","photocopier"],
  ["קסדת שפיץ","🔎","pickelhaube"],
  ["גדר עץ","🔎","picket fence"],
  ["כדור פינג פונג","🔎","ping-pong ball"],
  ["שבשבת צעצוע","🔎","pinwheel"],
  ["מקצועה לעץ","🔎","plane"],
  ["מתקן לייבוש כלים","🔎","plate rack"],
  ["פומפה","🔎","plunger"],
  ["מצלמת פולארויד","🔎","polaroid camera"],
  ["פונצ׳ו","🔎","poncho"],
  ["שולחן ביליארד","🔎","pool table"],
  ["עציץ חרס","🔎","pot"],
  ["פאי מלוח","🔎","potpie"],
  ["מקדחה","🔎","power drill"],
  ["שטיח תפילה","🔎","prayer rug"],
  ["דיסקית הוקי","🔎","puck"],
  ["תיק כסף","🔎","purse"],
  ["עט נוצה","🔎","quill"],
  ["מחבט משחק","🔎","racket"],
  ["רדיאטור","🔎","radiator"],
  ["חבית לאיסוף גשם","🔎","rain barrel"],
  ["גלגלת","🔎","reel"],
  ["מצלמת רפלקס","🔎","reflex camera"],
  ["שלט רחוק","🔎","remote control"],
  ["תלתל","🔎","ringlet"],
  ["כיסא נדנדה","🔎","rocking chair"],
  ["מתקן צלייה מסתובב","🔎","rotisserie"],
  ["כדור רוגבי","🔎","rugby ball"],
  ["סארונג","🔎","sarong"],
  ["לוח תוצאות","🔎","scoreboard"],
  ["בורג","🔎","screw"],
  ["חגורת בטיחות","🔎","seat belt"],
  ["מכונת תפירה","🔎","sewing machine"],
  ["מגן","🔎","shield"],
  ["חנות נעליים","🔎","shoe shop"],
  ["מחיצת נייר יפנית","🔎","shoji"],
  ["עגלת קניות","🔎","shopping cart"],
  ["וילון מקלחת","🔎","shower curtain"],
  ["שק שינה","🔎","sleeping bag"],
  ["סרגל חישוב","🔎","slide rule"],
  ["דלת הזזה","🔎","sliding door"],
  ["כדורגל","🔎","soccer ball"],
  ["צלחת סולארית","🔎","solar dish"],
  ["קערת מרק","🔎","soup bowl"],
  ["כישור","🔎","spindle"],
  ["זרקור","🔎","spotlight"],
  ["צעיף כתפיים","🔎","stole"],
  ["שעון עצר","🔎","stopwatch"],
  ["כיריים","🔎","stove"],
  ["מסננת תה","🔎","strainer"],
  ["חליפה","🔎","suit"],
  ["שעון שמש","🔎","sundial"],
  ["מכנסי שחייה","🔎","swimming trunks"],
  ["נדנדה","🔎","swing"],
  ["אצבעון תפירה","🔎","thimble"],
  ["גג רעפים","🔎","tile roof"],
  ["מושב אסלה","🔎","toilet seat"],
  ["מעיל טרנץ׳","🔎","trench coat"],
  ["חצובה","🔎","tripod"],
  ["גיגית","🔎","tub"],
  ["מקלדת מכונת כתיבה","🔎","typewriter keyboard"],
  ["חד־אופן","🔎","unicycle"],
  ["פסנתר עומד","🔎","upright"],
  ["בד קטיפה","🔎","velvet"],
  ["מכונת ממכר","🔎","vending machine"],
  ["מכשיר ופל בלגי","🔎","waffle iron"],
  ["שעון קיר","🔎","wall clock"],
  ["ארון בגדים","🔎","wardrobe"],
  ["כיור רחצה","🔎","washbasin"],
  ["מכונת כביסה","🔎","washer"],
  ["קנקן מים","🔎","water jug"],
  ["רשת לחלון","🔎","window screen"],
  ["וילון גלילה","🔎","window shade"],
  ["עניבת וינדזור","🔎","windsor tie"],
  ["ווק","🔎","wok"],
  ["כף עץ","🔎","wooden spoon"],
  ["צמר","🔎","wool"],
  ["יורט","🔎","yurt"],
  ["דלעת ספגטי","🔎","spaghetti squash"],
  ["דלעת ערמונים","🔎","acorn squash"],
  ["דלורית","🔎","butternut squash"],
  ["תפוח ירוק","🔎","granny smith"],
  ["ג׳קפרוט","🔎","jackfruit"],
  ["אנונה","🔎","custard apple"],
  ["ראש כרוב","🔎","head cabbage"],
  ["פטרייה","🔎","mushroom"],
  ["רוטב שוקולד","🔎","chocolate sauce"],
  ["פסטה קרבונרה","🔎","carbonara"],
  ["צ׳יזבורגר","🔎","cheeseburger"],
  ["פירה תפוחי אדמה","🔎","mashed potato"],
  ["קציץ בשר","🔎","meat loaf"],
  ["קינוח שכבות","🔎","trifle"],
].map(([label,emoji,...classes])=>({label,emoji,classes,closeup:true}));

const gameObjects = [...baseGameObjects];
for (const item of [...extraObjects,...closeupObjects]) {
  if (!gameObjects.some(existing => existing.classes.some(name => item.classes.includes(name)))) gameObjects.push(item);
}

function loadCloseupModel() {
  closeupModelPromise ??= script('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js')
    .then(() => mobilenet.load({version:2,alpha:1}))
    .catch(() => null);
  return closeupModelPromise;
}

function loadPrecisionDetector() {
  precisionDetectorPromise ??= (async () => {
    const visionCdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/';
    const {FilesetResolver,ObjectDetector} = await import(visionCdn+'vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(visionCdn+'wasm');
    const detector = await ObjectDetector.createFromOptions(files,{
      baseOptions:{
        modelAssetPath:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/1/efficientdet_lite2.tflite',
        delegate:'CPU'
      },
      runningMode:'IMAGE',
      maxResults:12,
      scoreThreshold:.34
    });
    return {detect(input) {
      return detector.detect(input).detections.flatMap(({boundingBox,categories})=>
        categories.map(category=>({
          class:category.categoryName.toLowerCase().replaceAll('_',' '),
          score:category.score,
          bbox:[boundingBox.originX,boundingBox.originY,boundingBox.width,boundingBox.height]
        }))
      );
    }};
  })().catch(()=>null);
  return precisionDetectorPromise;
}

const backupLabels = {
  remote:['remote control'], cup:['cup','coffee mug','espresso','measuring cup'],
  bottle:['water bottle','wine bottle','pop bottle','pill bottle'],
  keyboard:['computer keyboard'], mouse:['mouse'],
  'cell phone':['cellular telephone'], laptop:['notebook','laptop'], tv:['television'],
  clock:['analog clock','digital clock','wall clock'], backpack:['backpack'],
  umbrella:['umbrella'], 'teddy bear':['teddy'], bowl:['mixing bowl','soup bowl'],
  microwave:['microwave'], toaster:['toaster'], refrigerator:['refrigerator'],
  vase:['vase'], banana:['banana'], orange:['orange'], broccoli:['broccoli'],
  pizza:['pizza'], 'sports ball':['soccer ball','basketball','tennis ball','rugby ball']
};

async function scan(model, token) {
  const closeup = Boolean(roundCloseupModel);
  const scales = closeup ? [.72,.52,.88] : [1,.71,.5];
  let view = 0;
  let previousFrame = -1;
  let lastHint = 0;
  const lightSample = document.createElement('canvas');
  lightSample.width = lightSample.height = 8;
  const lightContext = lightSample.getContext('2d',{willReadFrequently:true});
  let evidence = [];
  let lastOutline = false;
  let misses = 0;
  let backupModel;
  let confirmBackup = false;
  let precisionDetector;
  let precisionRequested = false;
  let confirmPrecision = false;
  const alternatives = closeup ? [] : target.classes.flatMap(name=>backupLabels[name] || []);
  if (alternatives.length) loadCloseupModel().then(value => { backupModel = value; });

  function nextFrame() {
    if (typeof video.requestVideoFrameCallback !== 'function') return wait(16);
    return new Promise(resolve => {
      const callback = video.requestVideoFrameCallback(() => {
        clearTimeout(timeout);
        resolve();
      });
      const timeout = setTimeout(() => {
        video.cancelVideoFrameCallback(callback);
        resolve();
      },80);
    });
  }

  try {
    while (token === generation && performance.now() < deadline) {
      const frame = video.currentTime;
      if (frame === previousFrame || !video.videoWidth || video.readyState < 2) {
        await nextFrame();
        continue;
      }
      previousFrame = frame;
      if (!closeup && misses >= 3 && !precisionRequested) {
        precisionRequested = true;
        loadPrecisionDetector().then(detector => { precisionDetector = detector; });
      }
      const usePrecision = Boolean(precisionDetector) && (confirmPrecision || (misses >= 3 && misses%4 === 3));
      const useBackup = !usePrecision && Boolean(backupModel) && (confirmBackup || (misses >= 2 && misses%2 === 0));
      const classification = closeup || useBackup;
      const names = useBackup ? alternatives : target.classes;
      let results;
      try {
        results = await infer(usePrecision ? precisionDetector : model,token,useBackup ? .72 : scales[view],useBackup ? backupModel : roundCloseupModel);
      } catch (error) {
        if (!usePrecision) throw error;
        precisionDetector = null;
        continue;
      }
      const now = performance.now();
      if (token !== generation || now >= deadline) return;

      let candidate, competitor = 0;
      for (const item of results) {
        if (names.includes(item.class)) {
          if (!candidate || item.score > candidate.score) candidate = item;
        } else if (classification && item.score > competitor) competitor = item.score;
      }
      if (candidate && (candidate.score < (classification ? .42 : .40) ||
          (classification && candidate.score - competitor < .12))) candidate = null;

      if (now-lastHint>1500 && lightContext) {
        lastHint=now;
        lightContext.drawImage(video,0,0,8,8);
        const pixels=lightContext.getImageData(0,0,8,8).data;
        let light=0;
        for(let i=0;i<pixels.length;i+=4) light+=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
        $('notice').textContent=light/64<45 ? 'נסה עם יותר אור' :
          candidate && !classification && candidate.bbox[2]*candidate.bbox[3]<crop.width*crop.height*.05
            ? 'תקרב את החפץ למצלמה' : misses>12 && !candidate ? 'אפשר להחליף חפץ עם ״אין לי!״' : hints;
      }
      confirmBackup = Boolean(candidate && useBackup);
      confirmPrecision = Boolean(candidate && usePrecision);
      misses = candidate ? 0 : misses+1;
      if (candidate) {
        const [x,y,w,h] = candidate.bbox;
        const center = [x+w/2,y+h/2];
        evidence = evidence.filter(hit => hit.classification === classification && now - hit.time < 1500 &&
          (classification || Math.hypot(center[0]-hit.center[0],center[1]-hit.center[1]) < Math.max(35,Math.hypot(w,h)*.65)));
        evidence.push({time:now,center,score:candidate.score,classification});
        if (evidence.length > 3) evidence.shift();
        const lastTwo = evidence.slice(-2);
        const pair = lastTwo.length === 2 && lastTwo[0].score+lastTwo[1].score >= (classification ? 1.07 : 1.06);
        const triple = evidence.length === 3 && evidence.reduce((total,hit)=>total+hit.score,0) >= (classification ? 1.40 : 1.42);
        if ((!classification && candidate.score >= .87) || pair || triple) {
          finish('win');
          return;
        }
      }

      if (candidate && !classification) {
        if (boxes.width !== video.videoWidth) boxes.width = video.videoWidth;
        if (boxes.height !== video.videoHeight) boxes.height = video.videoHeight;
        outline(candidate.bbox);
        lastOutline = true;
      } else if (lastOutline) {
        outline(null);
        lastOutline = false;
      }

      // Confirm a possible match at the same zoom; vary the view on a miss.
      if (!candidate) view = (view+1)%scales.length;
    }
  } catch {
    if (token === generation) finish('error');
  }
}

async function useFastCpuBackend() {
  if (typeof WebAssembly === 'undefined') return;
  const wasmCdn = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/dist/';
  wasmBackendReady ??= script(wasmCdn+'tf-backend-wasm.min.js').then(() => {
    tf.wasm.setWasmPaths(wasmCdn);
    return tf.setBackend('wasm');
  }).catch(() => false);
  if (!await wasmBackendReady || tf.getBackend() !== 'wasm') await tf.setBackend('cpu');
}

function expandObjectPool(page) {
  const definition = /(const objects = \[[\s\S]*?\];)/;
  const pick = 'target = nextObject();';
  const detect = 'const result = await model.detect(crop,20,.32);';
  if (!definition.test(page) || !page.includes(pick) || !page.includes(detect)) return page;
  const additions = JSON.stringify(gameObjects.slice(baseGameObjects.length));
  return page.replace(definition, (_,code) => code+`
let closeupModelPromise, roundCloseupModel;
const backupLabels = ${JSON.stringify(backupLabels)};
let wasmBackendReady, precisionDetectorPromise;
${loadPrecisionDetector.toString()}
${useFastCpuBackend.toString()}
${loadCloseupModel.toString()}
for (const item of ${additions}) {
  if (!objects.some(existing => existing.classes.some(name => item.classes.includes(name)))) objects.push(item);
}`)
    .replace('await tf.ready();', "await tf.ready();\n    if (tf.getBackend() === 'cpu') await useFastCpuBackend();")
    .replace(/if \(tf.getBackend\(\) !== 'webgl'\) throw error;\s*await tf.setBackend\('cpu'\);/, `if (tf.getBackend() === 'cpu') throw error;
      if (tf.getBackend() === 'webgl') await useFastCpuBackend();
      else await tf.setBackend('cpu');`)
    .replace('const times = roundSeconds.filter(time => time !== seconds);',
      'const times = roundSeconds.length === 1 ? roundSeconds : roundSeconds.filter(time => time !== seconds);')
    .replace(pick,`target = nextObject();
    const selectedClassifier = target.closeup ? await loadCloseupModel() : null;
    if (token !== generation) return;
    roundCloseupModel = selectedClassifier;
    if (target.closeup && !roundCloseupModel) {
      do { target = nextObject(); } while (target.closeup);
    }`)
    .replace(/async function scan\(model, token\) \{[\s\S]*?(?=async function prepareCamera)/,()=>scan.toString()+'\n')
    .replace('function infer(model, token, scale) {','function infer(model, token, scale, classifier) {')
    .replace(detect,`/* Optional close-up classifier. */
    const result = classifier ? (await classifier.classify(crop,5)).map(item => ({
      class:item.className.split(',')[0].trim().toLowerCase(),
      score:item.probability,
      bbox:[0,0,crop.width,crop.height]
    })) : await model.detect(crop,20,.32);`)
    .replace("$('start').onclick = $('retry').onclick",`
if (!navigator.connection?.saveData && typeof requestIdleCallback === 'function') {
  requestIdleCallback(() => {
    if (phase !== 'home') return;
    loadDetector().then(() => {
      if (phase === 'home') requestIdleCallback(() => { if (phase === 'home') loadCloseupModel(); });
    }).catch(() => {});
  },{timeout:2500});
}
$('start').onclick = $('retry').onclick`);
}

const gameDesign = `<style id="game-design">
html{scroll-behavior:smooth}
body:has(.game-about){grid-template-rows:repeat(4,auto);align-content:start;gap:clamp(12px,3svh,24px);background:#efe5ff}
body:has(.game-about) main{width:min(100%,820px);background:radial-gradient(ellipse at 80% 12%,#4f2c78 0,transparent 54%),radial-gradient(ellipse at 4% 92%,#174768 0,transparent 65%),#171830;border:3px solid #262445;box-shadow:8px 8px 0 #63d7f6,-8px -8px 0 #ff93cb,0 24px 46px #31254e50;color:#f7eaff;padding:clamp(18px,5vw,48px)}
body:has(.game-about) main::before{height:8px;background:repeating-linear-gradient(120deg,#5cddff 0 24px,#ff8eca 24px 48px)}
#home .game-logo{display:block;width:clamp(135px,24vw,246px);height:auto;margin:0 auto 4px;filter:drop-shadow(0 0 19px #87def488) drop-shadow(0 0 24px #f683d688)}
#home h1{font-size:clamp(49px,12vw,111px);letter-spacing:-.055em;line-height:1.05;margin-block:0 .13em;filter:drop-shadow(0 5px 0 #090b22)}
#home p,#notice{font-size:clamp(17px,3.6vw,23px);line-height:1.5}
#score{margin-block-end:15px;border:2px solid #84e5ff;box-shadow:3px 3px 0 #ff8eca}
body:has(.game-about) :is(main button,main .download,.about-jump){border:2px solid #191b3a;box-shadow:3px 4px 0 #090b22;margin:6px}
#start{--control-color:#7541ba!important;padding:13px 32px;font-size:clamp(21px,4vw,29px)}
#home .about-jump{display:table;margin:16px auto 0}
#camera{border:3px solid #68dfff;box-shadow:0 0 0 3px #ff91cd}
#track{background:#384062}
.game-about{width:min(100%,820px);scroll-margin-top:20px;background:#171830;border:3px solid #272348;border-radius:30px;padding:clamp(20px,5vw,46px);box-shadow:7px 7px #67dbff,-7px -7px #ff9bd0;text-align:center;color:#fbe9ff;overflow:hidden}
.game-about .game-logo{display:block;width:108px;height:auto;margin:auto;filter:drop-shadow(0 0 16px #f68edc77)}
.game-about h2{font-size:clamp(32px,8vw,63px);line-height:1.1;width:fit-content;margin:.2em auto .35em}
.game-about #about-title{font-size:clamp(24px,5.6vw,44px)}
.game-about p{max-width:58ch;margin:0 auto 28px;line-height:1.65;font-size:clamp(17px,3vw,21px)}
.game-about ol{list-style:none;counter-reset:step;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding:0}
.game-about li{counter-increment:step;display:flex;align-items:center;gap:10px;text-align:start;padding:12px;border-radius:18px;background:#e2f9ff;color:#252345;border:2px solid #72dcff;line-height:1.4}
.game-about li:nth-child(even){background:#ffe7f4;border-color:#ffa7d6}
.game-about li::before{content:counter(step);display:grid;place-items:center;flex:0 0 36px;height:36px;border-radius:50%;background:#242345;color:#fff;font-size:20px}
body:has(#home:not([hidden])) main{padding:clamp(14px,3svh,30px) clamp(12px,4vw,36px)}
#home .game-logo{width:clamp(62px,19svh,170px)}
#home h1{font-size:clamp(32px,8.5vw,min(83px,12svh))}
#home p{margin-block:6px 10px;font-size:clamp(15px,3.8vw,20px)}
#home #start{display:table;margin:6px auto}
#home .about-jump{margin:7px auto 0;padding:5px 12px;font-size:.85rem}
#home :is(#windows-download,#mac-download){padding:8px clamp(6px,2.2vw,18px);margin-inline:3px}
@media(max-width:510px),(max-height:700px){
  body:has(.game-about){padding:12px;gap:12px}
  #score{margin-block-end:5px;padding:4px 10px}
  #home #start{padding:8px 22px;font-size:21px}
}
@media(max-width:510px){.game-about ol{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
</style>`;

const arenaDesign = `<style id="arena-design">
body:has(#round:not([hidden])){min-height:100svh;grid-template-rows:auto 1fr;align-content:stretch;background:#100b2c;color:#f6eeff}
body:has(#round:not([hidden])) :is(.game-about,footer,.paint-layer,header a){display:none}
body:has(.game-about)::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:
 repeating-linear-gradient(145deg,transparent 0 29px,#97dfff10 30px 31px),
 radial-gradient(ellipse at 10% 10%,#e3389f 0,transparent 45%),
 radial-gradient(ellipse at 90% 90%,#176fbc 0,transparent 49%),#100b2c}
body:has(.game-about) :is(main,.game-about){width:min(100%,880px);background:#171034;border-color:#b76dff;box-shadow:0 0 0 4px #ff89cb,0 0 0 8px #54e2ff,0 0 48px #cc4bc9;padding:clamp(12px,3svh,28px)}
body:has(#round:not([hidden])) main::before{height:6px;background:linear-gradient(90deg,#60edff,#ba78ff,#ff76c2)}
body:has(.game-about) .paint-layer{opacity:.22}
body:has(.game-about) footer{color:#f6eeff}
body:has(#round:not([hidden])){padding:clamp(9px,1.8svh,18px);gap:clamp(6px,1.3svh,12px);grid-template-rows:auto minmax(0,1fr)}
body:has(#round:not([hidden])) header{width:min(100%,880px)}
body:has(#round:not([hidden])) header button{margin:0;padding:5px 12px}
body:has(#round:not([hidden])) main{padding:clamp(8px,1.5svh,16px) clamp(10px,3vw,22px)}
body:has(#round:not([hidden])) #score{margin-block-end:4px;padding:3px 12px;font-size:15px}
#round #prompt{font-size:clamp(24px,min(7vw,6.5svh),55px);line-height:1.08;margin-block:4px 7px;filter:drop-shadow(0 4px 0 #050516)}
#round #clock{font-size:clamp(17px,min(5.5vw,5svh),34px);line-height:1.05;padding:0;text-shadow:0 0 22px #ff8eca8c}
#round #clock.urgent{background-image:linear-gradient(90deg,#ff8e62,#ff649c)}
#round #track{height:7px;box-shadow:0 0 12px #82eaff70}
#round #timing button,#round #back,#round #retry{padding:5px 9px;margin:2px;font-size:clamp(13px,3.5vw,17px)}
#round #notice{font-size:clamp(13px,min(3.5vw,3.6svh),17px);margin:5px auto;line-height:1.25}
#round #icon{width:clamp(54px,14svh,90px);height:clamp(54px,14svh,90px);font-size:clamp(31px,7svh,48px);margin:6px auto}
#round #camera:not(.preparing){height:clamp(80px,calc(100svh - 260px),min(48svh,420px));width:min(100%,620px);margin:8px auto 4px;box-shadow:0 0 0 2px #ff87cf,0 0 18px #46cfee8f;border-radius:16px}
@media(max-height:460px) and (min-width:590px){
  #round:has(#camera:not([hidden],.preparing)){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:"prompt camera" "timing camera" "notice camera" "back camera";align-items:center;gap:4px 14px}
  #round #prompt{grid-area:prompt}
  #round #timing{grid-area:timing}
  #round #notice{grid-area:notice}
  #round #back{grid-area:back;justify-self:center}
  #round #camera:not(.preparing){grid-area:camera;height:clamp(120px,65svh,270px)}
}
#round:has(#camera.preparing) #notice::after{content:"";display:block;width:64px;height:6px;margin:16px auto;background:linear-gradient(90deg,#65e9ff,#ff7ec7);border-radius:20px;animation:arena-loading 1s ease-in-out infinite alternate}
@keyframes arena-loading{from{transform:scaleX(.45);opacity:.55}to{transform:scaleX(1.8);opacity:1}}
@media(prefers-reduced-motion:reduce){#round:has(#camera.preparing) #notice::after{animation:none}}
</style>`;

function updateArenaAddress(path) {
  if(path==='/')path='/object';
  if (!['/object','/play'].includes(location.pathname) || location.pathname === path) return;
  history.pushState(null,'',path);
  window.scrollTo({top:0,behavior:'instant'});
}

const arcadeDesign = `<style id="arcade-design">
#score-options{max-width:min(440px,calc(100vw - 24px));background:#211441;border:2px solid #75e1ff;box-shadow:0 0 0 3px #ff8eca;text-align:center}
#score-options .share-choices{display:grid;gap:5px}
#score-options button{margin:3px}
#score-options button:disabled{opacity:.45;cursor:default}
#arcade-status{font-size:clamp(14px,3.5vw,18px);margin:2px auto;color:#fff}
#arcade-status[hidden],#share-score[hidden]{display:none}
#round #camera.urgent-round:not(.preparing){animation:urgent-pulse 1s ease-in-out infinite;border-color:#ff83c4}
#round #clock{display:flex;align-items:center;gap:clamp(3px,1.2vw,9px);white-space:nowrap}
.clock-face{display:block;position:relative;flex:none;width:clamp(25px,6vw,46px);aspect-ratio:1;border:2px solid #8beaff;border-radius:50%;background:radial-gradient(circle,#ff9ad7 0 10%,transparent 12%),repeating-conic-gradient(#b0eafa 0 2deg,#24214a 3deg 30deg);box-shadow:0 0 9px #70daff80}
.clock-face::before,.clock-face::after{content:"";position:absolute;left:50%;bottom:50%;width:2px;background:#fff;border-radius:3px;transform-origin:bottom;transform:translateX(-50%) rotate(var(--angle))}
.clock-face::before{height:38%;--angle:var(--clock-hand,0deg)}
.clock-face::after{height:26%;background:#ff8eca;--angle:var(--clock-short-hand,0deg)}
#clock-digital{color:#bcefff;font:700 clamp(13px,3.4vw,24px) ui-monospace,monospace!important;-webkit-text-stroke:0;font-variant-numeric:tabular-nums}
#clock.urgent #clock-digital{color:#ff9bc8}
.arcade-spark{position:fixed;z-index:25;pointer-events:none;width:var(--size);height:calc(var(--size)*.62);border-radius:2px;background:var(--spark);animation:spark-out var(--flight) cubic-bezier(.16,.64,.27,1) forwards}
.arcade-spark:nth-child(3n){border-radius:50%}
@keyframes urgent-pulse{50%{box-shadow:0 0 0 4px #ff68b7,0 0 20px #ff68b7}}
@keyframes spark-out{0%{transform:rotate(var(--spin))}72%{opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(calc(var(--spin) + 660deg));opacity:0}}
@media(prefers-reduced-motion:reduce){#round #camera.urgent-round:not(.preparing){animation:none}.arcade-spark{animation:none;display:none}}
</style>`;

function arcadeRuntime() {
  let roundNumber = 0;
  let lightning = false;
  let combo = 0;
  let previousBeep = 0;
  let caught = null;

  function beginArcadeRound() {
    lightning = (roundNumber + 1) % 5 === 0;
    previousBeep = 0;
    caught = null;
    $('share-score').hidden = true;
    $('camera').classList.remove('urgent-round');
    arcadeStatus(lightning ? '⚡ סיבוב ברק · 2 נקודות' : combo >= 3 ? '🔥 קומבו ×'+combo : '');
  }

  function arcadeStatus(message) {
    $('arcade-status').textContent = message;
    $('arcade-status').hidden = !message;
  }

  async function spinReveal(token) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await wait(270);
      return;
    }
    $('icon').hidden = false;
    const icons = ['🎒','🕶️','🧸','🍎','🧢','🔎'];
    for (const icon of icons) {
      if (token !== generation) return;
      $('icon').textContent = icon;
      await wait(45);
    }
  }

  function drawCountdown(left) {
    const hundredths = Math.ceil(left*100);
    const whole = String(Math.floor(hundredths/100)).padStart(2,'0');
    const fraction = String(hundredths%100).padStart(2,'0');
    const digital = $('clock-digital');
    const label = whole+'.'+fraction;
    if (digital.textContent !== label) digital.textContent = label;
    $('clock').style.setProperty('--clock-hand',(left/seconds)*360+'deg');
    $('clock').style.setProperty('--clock-short-hand',(left/seconds)*30+'deg');
    $('clock').classList.toggle('urgent',left <= 5);
    arcadeCountdown(left);
  }

  function arcadeCountdown(left) {
    const tick = Math.ceil(left);
    $('camera').classList.toggle('urgent-round',left > 0 && left <= 5);
    if (tick >= 1 && tick <= 5 && tick !== previousBeep) {
      previousBeep = tick;
      cue([tick === 1 ? 82 : 75]);
    }
  }

  function arcadeResult(result) {
    $('share-score').hidden = result === 'error';
    $('camera').classList.remove('urgent-round');
    if (result === 'win') {
      caught = {
        label:target.label,
        total:seconds,
        left:Math.max(0,Math.min(seconds,Math.ceil((deadline-performance.now())/1000)))
      };
      combo += 1;
      recordPoint(lightning ? 2 : 1);
      arcadeStatus(combo >= 3 ? '🔥 קומבו ×'+combo : lightning ? '⚡ 2 נקודות!' : '');
    } else if (result === 'time') {
      combo = 0;
      arcadeStatus('');
    }
  }

  function paintBurst(box) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = video.getBoundingClientRect();
    const scale = Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);
    const [x,y,w,h] = box;
    const left = rect.left + (rect.width-video.videoWidth*scale)/2 + (video.videoWidth-x-w/2)*scale;
    const top = rect.top + (rect.height-video.videoHeight*scale)/2 + (y+h/2)*scale;
    const confetti = document.createElement('div');
    confetti.setAttribute('aria-hidden','true');
    const colors = ['#69dcff','#ff82c2','#ffd96b','#bd9bff','#ffffff'];
    for (let index=0; index<120; index++) {
      const angle = (index/120)*2*Math.PI;
      const distance = 75+Math.random()*Math.min(innerWidth*.72,650);
      const dot = document.createElement('i');
      dot.className = 'arcade-spark';
      dot.style.cssText = 'left:'+left+'px;top:'+top+'px;--dx:'+Math.cos(angle)*distance+
        'px;--dy:'+(Math.sin(angle)*distance+70+Math.random()*170)+'px;--spark:'+colors[index%colors.length]+
        ';--size:'+(5+Math.random()*10)+'px;--spin:'+Math.random()*360+'deg;--flight:'+(1+Math.random()*.8)+'s';
      confetti.append(dot);
    }
    document.body.append(confetti);
    setTimeout(()=>confetti.remove(),1850);
  }

  function shareLines(kind) {
    if (chosenLevel === 'daily') return ['אתגר יומי · '+dailyDate,dailyHits+'/3 חפצים'];
    if (kind === 'left' && caught) {
      return ['הבאתי '+caught.label+'!', 'עם '+caught.left+' שניות על השעון'];
    }
    if (kind === 'total' && caught) {
      return ['הבאתי '+caught.label+'!', 'הספקתי בתוך '+caught.total+' שניות'];
    }
    return [score+' נקודות','השיא שלי: '+highScore];
  }

  async function shareScore(kind) {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0,0,960,540);
    gradient.addColorStop(0,'#174768');
    gradient.addColorStop(1,'#471b65');
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,960,540);
    const logo = document.querySelector('#home .game-logo');
    if (logo?.complete && logo.naturalWidth) ctx.drawImage(logo,400,26,160,160);
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.font = 'bold 70px system-ui';
    ctx.fillStyle = '#ffacd7';
    ctx.fillText('תביא את החפץ!',480,265);
    ctx.font = 'bold 55px system-ui';
    ctx.fillStyle = '#8beaff';
    const [headline,detail] = shareLines(kind);
    ctx.fillText(headline,480,369,850);
    ctx.font = 'bold 34px system-ui';
    ctx.fillStyle = '#fff';
    ctx.fillText(detail,480,450,850);
    const image = canvas.toDataURL('image/png');
    const filename = 'tavi-'+kind+'.png';
    const file = new File([Uint8Array.from(atob(image.split(',')[1]),char=>char.charCodeAt(0))],filename,{type:'image/png'});
    if (navigator.canShare?.({files:[file]})) {
      try { await navigator.share({files:[file],title:'תביא את החפץ!'}); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    const anchor = document.createElement('a');
    anchor.href = image;
    anchor.download = filename;
    anchor.click();
  }
  $('share-score').onclick = () => {
    $('share-left-choice').disabled = $('share-total-choice').disabled = !caught;
    $('score-options').showModal();
  };
  for (const kind of ['score','left','total']) {
    $('share-'+kind+'-choice').onclick = () => {
      $('score-options').close();
      shareScore(kind);
    };
  }
}
const arcadeCode = arcadeRuntime.toString().split('\n').slice(1,-1).join('\n');

async function waitForCameraFrames(token) {
  const end = performance.now()+4000;
  let firstFrame;
  while (token === generation && performance.now() < end) {
    const track = stream?.getVideoTracks()[0];
    if (!track || track.readyState === 'ended') break;
    if (!track.muted && !video.paused && video.readyState >= 2 && video.videoWidth > 0) {
      firstFrame ??= video.currentTime;
      if (video.currentTime > firstFrame) return;
    }
    await wait(40);
  }
  if (token === generation) throw new Error('camera frames unavailable');
}

function addArcade(page) {
  if (!page.includes('function recordPoint()') || !page.includes('/* Optional close-up classifier. */')) return page;
  return page
    .replace(/<\/head\s*>/i,()=>arcadeDesign+'</head>')
    .replace(/(<div\b[^>]*\bid=["']clock["'][^>]*>)(<\/div>)/i,
      '$1<span class="clock-face" aria-hidden="true"></span><span id="clock-digital" dir="ltr" role="timer" aria-label="שניות שנותרו">00.00</span>$2')
    .replace(/(<h2\b[^>]*\bid=["']prompt["'][^>]*><\/h2>)/i,
      '$1<div id="arcade-status" role="status" hidden></div>')
    .replace(/(<button\b[^>]*\bid=["']retry["'][^>]*>[^<]*<\/button>)/i,
      '$1<button id="share-score" class="secondary" type="button" hidden>שתף תוצאה</button>')
    .replace(/<\/main\s*>/i,()=>`</main><dialog id="score-options" aria-labelledby="score-options-title">
      <h2 id="score-options-title">איזה קלף לשתף?</h2>
      <div class="share-choices">
        <button id="share-score-choice" type="button">🏆 הניקוד והשיא שלי</button>
        <button id="share-left-choice" type="button">⚡ כמה זמן נשאר לי</button>
        <button id="share-total-choice" type="button">⏱️ כמה זמן קיבלתי</button>
      </div>
      <form method="dialog"><button class="secondary">סגור</button></form>
    </dialog>`)
    .replace('function recordPoint() {\n  score += 1;', 'function recordPoint(points) {\n  score += points;')
    .replace("  phase = 'loading';","  phase = 'loading';\n  beginArcadeRound();")
    .replace('target = nextObject();', `target = lightning
      ? (() => {
          const easy = objects.filter(item => item !== lastTarget && !item.closeup &&
            item.classes.some(name => ['bottle','cup','book','remote','chair','cell phone'].includes(name)));
          if (!easy.length) return nextObject();
          const chosen = easy[Math.floor(Math.random()*easy.length)];
          lastTarget = chosen;
          bag = bag.filter(item => item !== chosen);
          return chosen;
        })() : nextObject();
    if (lightning) seconds = 10;`)
    .replace('await wait(900);','await spinReveal(token);')
    .replace('function updateClock(token) {',waitForCameraFrames.toString()+'\nfunction updateClock(token) {')
    .replace("    phase = 'playing';",`    $('notice').textContent = 'מחכה לתמונה מהמצלמה…';
    $('camera').classList.remove('preparing');
    await waitForCameraFrames(token);
    if (token !== generation) return;
    $('notice').textContent = hints;
    phase = 'playing';
    roundNumber += 1;`)
    .replace("      error.message === 'secure context' ?",`      error.message === 'camera frames unavailable' ? 'לא התקבלה תמונה מהמצלמה. בדוק שהיא פעילה ולחץ ״נסה שוב״.' :
      error.message === 'secure context' ?`)
    .replace("if (result === 'win') { recordPoint(); cue([72,76,79]); }","arcadeResult(result);\n  if (result === 'win') cue([72,76,79]);")
    .replace('קיבלת נקודה אחת.',"קיבלת ${lightning ? '2 נקודות' : 'נקודה אחת'}.")
    .replace(/  const label = Math\.ceil\(left\)[\s\S]*?(?=  \$\('bar'\)\.style\.transform)/,
      '  drawCountdown(left);\n')
    .replace("        finish('win');","        paintBurst(candidate.bbox);\n        finish('win');")
    .replace("if (location.pathname === '/play') newRound();",arcadeCode+"\nif (location.pathname === '/play') newRound();");
}

function addArena(page) {
  const scriptEnd = /(<script>\s*const \$ = id =>[\s\S]*?)(<\/script>)/;
  if (!scriptEnd.test(page)) return page;
  return page.replace(/<\/head\s*>/i,()=>arenaDesign+'</head>')
    .replace(scriptEnd, (_,script,closing) => {
      const updated = script.replace('async function newRound(keepCamera = false) {',
        updateArenaAddress.toString()+'\nasync function newRound(keepCamera = false) {\n  updateArenaAddress("/play");')
        .replace('function home() {','function home(updateAddress = true) {\n  if (updateAddress) updateArenaAddress("/");')
        .replace('    home();\n  });','    home(false);\n  });')
        .replace('  home();\n});','  home(false);\n});');
      return updated+`
window.addEventListener('popstate', () => {
  if (location.pathname === '/object' && phase !== 'home') home(false);
  if (location.pathname === '/play' && phase === 'home') newRound();
});
window.addEventListener('pageshow', event => {
  if (event.persisted && location.pathname === '/play' && phase === 'home') newRound();
});
if (location.pathname === '/play') newRound();
`+closing;
    });
}

function redesignGame(page) {
  if (!/<section\b[^>]*\bid=["']home["']/i.test(page) || !/<\/main\s*>/i.test(page)) return page;
  const logo = '<img class="game-logo" width="246" height="246" src="'+logoUrl+'" alt="">';
  const about = `<section class="game-about" id="about-game" aria-labelledby="about-title">
    ${logo}
    <h2 id="about-title">מה זה תביא את החפץ?</h2>
    <p>"תביא את החפץ!" הוא משחק מצלמה בעברית באתר Valikor. המשחק מבקש מכם למצוא חפץ בבית, ואתם צריכים לרוץ להביא אותו ולהראות אותו למצלמה לפני שנגמר הזמן.</p>
    <h2>איך משחקים?</h2>
    <ol>
      <li>לוחצים על "בוא נתחיל".</li>
      <li>בודקים איזה חפץ צריך למצוא.</li>
      <li>מחפשים אותו בבית.</li>
      <li>מראים אותו למצלמה לפני שהזמן נגמר וצוברים נקודות.</li>
    </ol>
  </section>`;
  const jump = '<a class="about-jump download secondary" href="#about-game">מה זה תביא את החפץ?</a>';
  return page.replace(/<\/head\s*>/i,()=>gameDesign+'</head>')
    .replace(/(<section\b[^>]*\bid=["']home["'][^>]*>\s*)<div class="hero" aria-hidden="true">🔎<\/div>/i,(_,opening)=>opening+logo)
    .replace(/(<button\b[^>]*\bid=["']start["'][^>]*>)[^<]*(<\/button>)/i,'$1בוא נתחיל$2'+jump)
    .replace(/<\/main\s*>/i,()=>'</main>'+about);
}

const feedbackStyles = `<style>
body:has(.game-feedback){grid-template-rows:repeat(5,auto)}
body:has(#round:not([hidden])){grid-template-rows:auto minmax(0,1fr)}
body:has(#round:not([hidden])) .game-feedback{display:none}
.game-feedback{width:min(100%,880px);background:#21153d;color:#fff;border:2px solid #8ae5ff;box-shadow:0 0 0 3px #ff8eca;border-radius:22px;padding:clamp(14px,4vw,30px)}
.game-feedback h2{margin:0 0 12px}
.game-feedback label{display:block;margin-top:10px}
.game-feedback :is(textarea,input){box-sizing:border-box;width:100%;margin:5px 0 0;padding:10px 12px;border:1px solid #93def1;border-radius:10px;background:#fff;color:#172a50;font-size:16px}
.game-feedback textarea{min-height:94px;resize:vertical}
.game-feedback small{display:block;margin:8px 0}
#home .home-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(5px,1.6vw,14px);width:min(100%,700px);margin:12px auto 4px}
#home .home-actions :is(#start,.about-jump,.feedback-jump){
  --owner-control-color:#55298a;display:grid;place-items:center;box-sizing:border-box;min-width:0;
  min-height:clamp(50px,9svh,75px);margin:0;padding:7px clamp(3px,1.1vw,14px);
  border:2px solid #9ceaff;border-radius:13px;font-size:clamp(13px,3.7vw,26px);
  line-height:1.12;white-space:normal;overflow-wrap:anywhere;text-align:center;
  box-shadow:0 0 0 1px #ff91cf,0 0 16px #f15db967;
}
#home .home-actions :is(#start,.about-jump,.feedback-jump):hover{--owner-control-color:#733aab}
#home .home-actions :is(#start,.about-jump,.feedback-jump):focus-visible{outline:3px solid #fff;outline-offset:3px}
#feedback-status{min-height:1.4em;margin:0}
</style>`;

function submitFeedback(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const status = form.querySelector('#feedback-status');
  const data = new FormData(form);
  button.disabled = true;
  status.textContent = 'שולח…';
  fetch('/api/feedback',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message:data.get('message'),name:data.get('name')})})
    .then(async response => {
      if (!response.ok) throw Error((await response.json()).error);
      form.reset();
      status.textContent = 'ההערה נשלחה. תודה!';
    })
    .catch(error => { status.textContent = error.message || 'השליחה נכשלה. אפשר לנסות שוב.'; })
    .finally(() => { button.disabled = false; });
}

function addFeedback(page,name,owner) {
  const panel = `<section class="game-feedback" id="game-feedback" aria-labelledby="feedback-title">
    <h2 id="feedback-title">מקום להערות</h2>
    <form id="game-feedback-form">
      <label for="feedback-message">ההערה שלך</label>
      <textarea id="feedback-message" name="message" placeholder="כאן כותבים" maxlength="600" required></textarea>
      ${name ? '<small>שם המשתמש שיופיע ליד ההערה: '+escapeHtml(name)+'</small>' :
        '<label for="feedback-name">כינוי (לא חובה)</label><input id="feedback-name" name="name" maxlength="40" autocomplete="off">'}
      ${name ? "" : "<small>אפשר להשאיר כינוי או לשלוח בעילום שם.</small>"}
      <button type="submit">שלח הערה</button>
      <p id="feedback-status" role="status"></p>
    </form>
  </section>`;
  const link = owner ? '/manage#feedback-inbox' : '#game-feedback';
  const updated = page.replace(/<\/head\s*>/i,()=>feedbackStyles+'</head>')
    .replace(/(<button\b[^>]*\bid=["']start["'][^>]*>[^<]*<\/button>)\s*(<a\b[^>]*\bhref="#about-game"[^>]*>[\s\S]*?<\/a>)/i,
      '<div class="home-actions">$1$2<a class="feedback-jump download" href="'+link+'">מקום להערות</a></div>');
  if (owner) return updated;
  return updated.replace(/<footer\b/i,tag=>panel+tag)
    .replace(/<\/body\s*>/i,()=>'<script>document.getElementById("game-feedback-form")?.addEventListener("submit",'+submitFeedback.toString()+');</'+'script></body>');
}

function visitorId(request) {
  return request.headers.get('oai-authenticated-user-id');
}

const visitPrefix = 'unique-visits/v1/';
async function visitHeaders(request,env,ctx) {
  if (!env.BUCKET || isOwner(request,env) || request.headers.get('Sec-Fetch-Mode') !== 'navigate' ||
      request.headers.get('Sec-Fetch-Dest') !== 'document' || request.headers.has('Sec-Purpose')) return {};
  const account = visitorId(request) || (await localPlayer(request,env))?.id;
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; *)__Host-tavi-visitor=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const guest = account ? null : cookie || crypto.randomUUID();
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(account ? 'account:'+account : 'guest:'+guest));
  const key = visitPrefix+Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  try {
    const save=Promise.resolve(env.BUCKET.put(key,'1',{onlyIf:{etagDoesNotMatch:'*'}})).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(save);else await save;
  } catch {
    // A statistics outage should never block the game.
  }
  return guest && !cookie ? {'Set-Cookie':'__Host-tavi-visitor='+guest+'; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax'} : {};
}
async function uniqueVisitCount(bucket) {
  if (!bucket) return 'לא זמין';
  try {
    let count = 0;
    let cursor;
    do {
      const page = await bucket.list({prefix:visitPrefix,cursor,limit:1000});
      count += page.objects.length;
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return count.toLocaleString('he-IL');
  } catch {
    return 'לא זמין';
  }
}

const escapeHtml = value => value.replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);

const playerSessionCookie = '__Host-tavi-session';
const playerSessionAge = 604800;
const accountEncoder = new TextEncoder();

function hexBytes(bytes) {
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

async function playerPassword(password,salt) {
  let material = accountEncoder.encode(password);
  // Keep each derivation within the hosted runtime's per-call limit.
  for (let step = 0; step < 6; step++) {
    const key = await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveBits']);
    material = new Uint8Array(await crypto.subtle.deriveBits({
      name:'PBKDF2',hash:'SHA-256',salt:accountEncoder.encode(salt+':'+step),iterations:100000
    },key,256));
  }
  return hexBytes(material);
}

function sessionToken(request) {
  return request.headers.get('Cookie')?.match(/(?:^|; *)__Host-tavi-session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

async function playerSessionKey(token) {
  return 'player-sessions/'+hexBytes(new Uint8Array(await crypto.subtle.digest('SHA-256',accountEncoder.encode(token))));
}

async function localPlayer(request,env) {
  const token = sessionToken(request);
  if (!token || !env.BUCKET) return null;
  const entry = await env.BUCKET.get(await playerSessionKey(token));
  const session = entry && await entry.json();
  return session && session.expires > Date.now() ? session : null;
}

function playerRedirect(token,maxAge=playerSessionAge) {
  return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/',
    'Set-Cookie':playerSessionCookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge}});
}

async function playerAccount(request,env,url) {
  const creating = url.searchParams.get('mode') === 'create';
  let message = '';
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin ||
        !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('הבקשה נדחתה.',403);
    if (!env.BUCKET) return fail('הכניסה אינה זמינה כרגע.',503);
    if (url.searchParams.get('mode') === 'logout') {
      const token = sessionToken(request);
      if (token) await env.BUCKET.delete(await playerSessionKey(token));
      return playerRedirect('',0);
    }
    const raw = await readSmallBody(request,4096);
    if (raw === null) return fail('הטופס ארוך מדי.',413);
    const data = new URLSearchParams(raw);
    const name = (data.get('name') || '').normalize('NFKC').trim();
    const password = data.get('password') || '';
    const ip = clientIp(request);
    const accountLimit = await rateLimit(env.BUCKET,'account',ip+'|'+name.toLowerCase(),10,10*60*1000);
    if (!accountLimit.allowed) return tooMany(accountLimit.retryAfterSeconds);
    if (creating) {
      const createLimit = await rateLimit(env.BUCKET,'account-create',ip,5,60*60*1000);
      if (!createLimit.allowed) return tooMany(createLimit.retryAfterSeconds);
    }
    if (name.length < 2 || name.length > 32 || !/^[\p{L}\p{N} _.-]+$/u.test(name) ||
        (creating && password.length<8) || !password.length || password.length > 128) {
      message = 'יש להזין שם משתמש של 2 עד 32 תווים וסיסמה של עד 128 תווים.';
    } else {
      const key = 'player-accounts/'+encodeURIComponent(name.toLowerCase());
      let account;
      if (creating) {
        const salt = hexBytes(crypto.getRandomValues(new Uint8Array(16)));
        account = {id:crypto.randomUUID(),name,salt,passwordHash:await playerPassword(password,salt)};
        if (!await env.BUCKET.put(key,JSON.stringify(account),{onlyIf:{etagDoesNotMatch:'*'}})) {
          message = 'יש כבר אחד כזה';
        }
      } else {
        const entry = await env.BUCKET.get(key);
        account = entry && await entry.json();
        const hash = await playerPassword(password,account?.salt || '00000000000000000000000000000000');
        if (!account || !timingSafeEqual(hash,account.passwordHash)) message = 'שם המשתמש או הסיסמה שגויים.';
      }
      if (!message) {
        const token = hexBytes(crypto.getRandomValues(new Uint8Array(32)));
        await env.BUCKET.put(await playerSessionKey(token),JSON.stringify({
          id:account.id,name:account.name,expires:Date.now()+playerSessionAge*1000
        }));
        return playerRedirect(token);
      }
    }
  } else if (request.method !== 'GET') return fail('הבקשה לא נתמכת.',405);

  if(message)return new Response(null,{status:303,headers:{...headers,Location:'/?error='+encodeURIComponent(message)}})
  const player = await localPlayer(request,env);
  const title = creating ? 'יצירת חשבון' : 'כניסה לחשבון';
  const content = player
    ? '<p>מחובר בתור <strong>'+escapeHtml(player.name)+'</strong></p><form method="post" action="/account?mode=logout"><button>התנתקות</button></form>'
    : `<form method="post">
      <label for="name">שם משתמש</label><input id="name" name="name" autocomplete="username" minlength="2" maxlength="32" required>
      <label for="password">סיסמה</label><input id="password" name="password" type="password" autocomplete="${creating?'new-password':'current-password'}" maxlength="128" required>
      <button>${title}</button>
    </form><a href="/account${creating?'':'?mode=create'}">${creating?'כניסה לחשבון':'יצירת חשבון'}</a>`;
  return html(brandPage(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
    <style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(140deg,#75dcff,#f4a5d1);color:white}
    main{width:min(90vw,420px);box-sizing:border-box;background:#21143d;border:2px solid #b8f1ff;border-radius:20px;padding:24px}
    label,input{display:block}input{box-sizing:border-box;width:100%;margin:4px 0 14px;padding:10px;border-radius:8px;font:inherit}
    a,button{display:inline-block;padding:10px;margin:5px;color:white;background:#642b96;border:0;border-radius:8px;font:inherit}</style>
    </head><body><main><h1>${player?'החשבון שלי':title}</h1>${content}<p role="status">${message}</p><a href="/">חזרה למשחק</a></main></body></html>`),noIndex);
}

function profileKey(userId) {
  return 'profiles/'+encodeURIComponent(userId);
}

async function memberName(request,env) {
  const id = visitorId(request);
  const entry = id && await env.BUCKET?.get(profileKey(id));
  return (await localPlayer(request,env))?.name || (entry ? await entry.text() : '');
}

function addMemberLink(page,request,env) {
  const profile = '<a class="download secondary" href="/">כל המשחקים</a>';
  const manage = isOwner(request,env)
    ? '<a class="download secondary" href="/manage">שינוי האתר</a>' : '';
  const links = '<nav aria-label="חשבון" style="display:grid;justify-items:start">'+profile+manage+'</nav>';
  return page.replace(/<header\b[^>]*>/i,tag=>tag+links);
}

async function playerProfile(request,env,url) {
  const user = visitorId(request);
  if (!user) return new Response(null,{status:302,headers:{...headers,...noIndex,Location:'/'}});
  if (!env.BUCKET) return fail('הפרופיל אינו זמין כרגע.',503);
  let error = '';
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin ||
        !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('הבקשה נדחתה.',403);
    const body = await readSmallBody(request);
    if (body === null) return fail('שם המשתמש ארוך מדי.',413);
    const name = (new URLSearchParams(body).get('name') || '').trim();
    if (name.length < 2 || name.length > 32 || !/^[\p{L}\p{N} _.-]+$/u.test(name)) {
      error = 'בחר שם משתמש של 2 עד 32 אותיות, מספרים, רווחים או מקפים.';
    } else {
      await env.BUCKET.put(profileKey(user),name);
      return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/'}});
    }
  } else if (request.method !== 'GET') return fail('הבקשה לא נתמכת.',405);
  const name = escapeHtml(await memberName(request,env));
  return html(`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>הפרופיל שלי</title>
  <style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(140deg,#75dcff,#f4a5d1);color:#fff}
  main{width:min(85vw,430px);padding:22px;background:#21143d;border-radius:20px;border:2px solid #b8f1ff;box-sizing:border-box;font-size:18px}
  h1,p{color:#fff}input{display:block;width:100%;box-sizing:border-box;padding:8px;margin:8px 0;background:#fff;border-radius:8px}
  button,a{display:inline-block;padding:8px 12px;margin:6px 0;background:#642b96;color:#fff;border:0;border-radius:8px}
  </style></head><body><main>
  <h1>${name ? 'הפרופיל שלי' : 'בחר שם משתמש'}</h1>
  <form method="post"><label for="player-name">שם משתמש</label>
  <input id="player-name" name="name" value="${name}" minlength="2" maxlength="32" required>
  <button type="submit">שמור ושחק</button></form>
  <p role="status">${error}</p>
  <a href="/">חזרה למשחק</a> <a href="/signout-with-chatgpt?return_to=%2F" target="_top">התנתקות</a>
  </main></body></html>`,noIndex);
}

async function readSmallBody(request,limit = 8192) {
  const reader = request.body?.getReader();
  if (!reader) return '';
  let bytes = 0;
  let body = '';
  const decoder = new TextDecoder();
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value,{stream:true});
  }
  return body + decoder.decode();
}

async function receiveFeedback(request,env,url) {
  if (isOwner(request,env)) return fail('החשבון הזה יכול לצפות בהערות.',403);
  if (request.method !== 'POST') return fail('אפשר לשלוח הערות מהטופס באתר.',405);
  if (request.headers.get('Origin') !== url.origin ||
      !request.headers.get('Content-Type')?.startsWith('application/json')) return fail('לא ניתן לשלוח את ההערה.',403);
  if (!env.BUCKET) return fail('לא ניתן לשמור הערות כרגע.',503);
  const feedbackLimit = await rateLimit(env.BUCKET,'feedback',clientIp(request),5,10*60*1000);
  if (!feedbackLimit.allowed) return tooMany(feedbackLimit.retryAfterSeconds);
  const body = await readSmallBody(request);
  if (body === null) return fail('ההערה ארוכה מדי.',413);
  let entry;
  try { entry = JSON.parse(body); } catch { return fail('ההערה לא התקבלה.',400); }
  const message = typeof entry?.message === 'string' ? entry.message.trim() : '';
  const name = await memberName(request,env) || (typeof entry?.name === 'string' ? entry.name.trim() : '');
  if (!message || message.length > 600 || name.length > 40) return fail('אפשר לשלוח הערה של עד 600 תווים וכינוי של עד 40 תווים.',400);
  const timestamp = Date.now();
  const key = 'feedback/'+String(9999999999999-timestamp).padStart(13,'0')+'-'+crypto.randomUUID();
  await env.BUCKET.put(key,JSON.stringify({message,name,timestamp}));
  return json({received:true},201);
}

async function listFeedback(env,cursor,latest) {
  const list = await env.BUCKET.list({prefix:'feedback/',limit:30,cursor:typeof cursor === 'string' ? cursor : undefined});
  const newest = list.objects[0]?.key ?? '';
  if (!cursor && typeof latest === 'string' && latest === newest) return json({unchanged:true});
  const records = await Promise.all(list.objects.map(async item => {
    const itemBody = await env.BUCKET.get(item.key);
    return itemBody ? {...await itemBody.json(),key:item.key} : null;
  }));
  return json({records:records.filter(Boolean),cursor:list.truncated ? list.cursor : null,newest});
}

const maintenanceActive = true;
// Set a new estimated end timestamp when enabling maintenance.
const maintenanceEndsAt = 1798746120134;
const testingDuration = 120000;
function maintenanceStatus(now = Date.now()) {
  if (maintenanceActive && now < maintenanceEndsAt) {
    return {active:true,stage:'updating',endsAt:maintenanceEndsAt};
  }
  const testingEndsAt = maintenanceEndsAt + testingDuration;
  if (maintenanceActive && now < testingEndsAt) {
    return {active:true,stage:'testing',endsAt:testingEndsAt};
  }
  return {active:false,stage:'open',endsAt:null};
}
const testingCompleteKey = 'maintenance/completed/'+maintenanceEndsAt;
async function currentMaintenance(env) {
  const status = maintenanceStatus();
  if (status.stage === 'testing' && await env.BUCKET?.get(testingCompleteKey)) {
    return {active:false,stage:'open',endsAt:null};
  }
  return status;
}
async function finishTesting(request,env,url) {
  if (request.headers.get('Origin') !== url.origin || !isOwner(request,env)) return fail('רק המנהל יכול לסיים בדיקות.',403);
  const status = await currentMaintenance(env);
  if (status.stage === 'open') return json(status);
  if (status.stage !== 'testing') return fail('העדכון עדיין מתבצע.',409);
  if (!env.BUCKET) return fail('לא ניתן לשמור כרגע. נסה שוב.',503);
  await env.BUCKET.put(testingCompleteKey,'done');
  return json({active:false,stage:'open',endsAt:null});
}
const maintenanceStyles = `<style>
#maintenance-screen{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;border-radius:0;z-index:10000;box-sizing:border-box;padding:22px;background:radial-gradient(ellipse at top right,#692965,transparent 62%),radial-gradient(ellipse at bottom left,#16566c,transparent 62%),#14112f;text-align:center}
#maintenance-screen[data-active="true"]{display:grid;place-content:center}
#maintenance-screen h2{font-size:clamp(46px,11vw,132px);color:#ffd6ed;-webkit-text-stroke:1px #16112c;text-shadow:0 0 26px #ff86cf73;margin:0}
#maintenance-clock{position:absolute;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));padding:8px 13px;border:1px solid #92eaff;border-radius:12px;background:#231a44;color:#e7faff;font-size:clamp(14px,2.6vw,20px);-webkit-text-stroke:0}
#maintenance-owner{position:fixed;z-index:10000;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));display:flex;align-items:center;gap:8px}
#maintenance-owner[hidden]{display:none}
#maintenance-owner #maintenance-clock{position:static}
#maintenance-screen h2{font-size:clamp(25px,5vw,64px)}
#maintenance-maze{margin-inline:auto;max-width:95%;padding-block:8px}
#maintenance-maze canvas{display:block;width:min(68vw,260px);height:auto;margin:auto}
#maintenance-maze button{touch-action:manipulation;margin:2px;padding:5px 9px}
#maintenance-maze output{display:block;color:white}
body:has(#maintenance-screen[data-active="true"]) .paint-layer{display:none}
</style>`;

function maintenanceMaze() {
  const area = document.getElementById('maintenance-maze');
  const canvas = area.querySelector('canvas');
  const context = canvas.getContext('2d');
  const message = area.querySelector('output');
  const layout = [
    '#############',
    '#.....#.....#',
    '#.###.#.###.#',
    '#...........#',
    '###.#.#.#.###',
    '#...#...#...#',
    '#.#.#####.#.#',
    '#...........#',
    '#############'
  ];
  const moves = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
  const cell = 20;
  let x,y,pellets;
  function draw() {
    context.fillStyle='#1b1535';
    context.fillRect(0,0,canvas.width,canvas.height);
    layout.forEach((row,j)=>Array.from(row).forEach((tile,i)=>{
      context.fillStyle=tile==='#' ? '#58cbe8' : '#f8a6d0';
      if (tile==='#') context.fillRect(i*cell+1,j*cell+1,cell-2,cell-2);
      else if (pellets.has(j*13+i)) {
        context.beginPath();
        context.arc(i*cell+10,j*cell+10,3,0,Math.PI*2);
        context.fill();
      }
    }));
    context.fillStyle='#ffd85e';
    context.beginPath();
    context.arc(x*cell+10,y*cell+10,8,0,Math.PI*2);
    context.fill();
    message.textContent=pellets.size ? 'נשארו '+pellets.size+' נקודות במבוך' : 'אספת את כולן!';
  }
  function reset() {
    x=1;y=1;pellets=new Set();
    layout.forEach((row,j)=>Array.from(row).forEach((tile,i)=>{if(tile==='.')pellets.add(j*13+i);}));
    pellets.delete(y*13+x);
    draw();
  }
  function move(key) {
    const [dx,dy]=moves[key];
    if (layout[y+dy]?.[x+dx]!=='.') return;
    x+=dx;y+=dy;
    pellets.delete(y*13+x);
    draw();
  }
  area.addEventListener('click',event=>{
    const key=event.target.closest('button')?.dataset.direction;
    if (key==='reset') reset();
    else if (moves[key]) move(key);
  });
  area.closest('dialog').addEventListener('keydown',event=>{
    if (area.hidden || !moves[event.key]) return;
    event.preventDefault();
    move(event.key);
  });
  reset();
}

function watchMaintenance() {
  const ownerTimer = document.getElementById('maintenance-owner');
  const panel = ownerTimer || document.getElementById('maintenance-screen');
  let pending = false;
  let refreshingPage = false;
  let endsAt = Number(panel.dataset.endsAt);
  let stage = panel.dataset.stage;
  const maze = document.getElementById('maintenance-maze');
  if (maze) maintenanceMaze();
  const clock = document.getElementById('maintenance-clock');
  const title = document.getElementById('maintenance-title');
  const finish = document.getElementById('finish-testing');
  if (finish) finish.onclick = async () => {
    finish.disabled = true;
    try {
      const res = await fetch('/api/maintenance',{method:'POST'});
      if (!res.ok) throw Error();
      display(false);
    } catch {
      finish.textContent = 'נסה שוב';
    } finally {
      finish.disabled = false;
    }
  };
  function updateClock() {
    const left = Math.max(0,Math.ceil((endsAt-Date.now())/1000));
    const minutes = Math.floor(left/60);
    const seconds = String(left%60).padStart(2,'0');
    clock.textContent = left
      ? (ownerTimer ? 'המשחק יחזור בעוד ' : stage === 'testing' ? '' : 'זמן משוער: ')+minutes+':'+seconds
      : ownerTimer ? 'המשחק יחזור בעוד… הזמן המשוער הסתיים' : 'הבדיקות עדיין נמשכות…';
    if (!left && panel.dataset.active === 'true') refresh();
  }
  function display(active) {
    panel.dataset.active = String(active);
    if (maze) maze.hidden = !active || stage !== 'updating';
    if (ownerTimer) {
      ownerTimer.hidden = !active;
      finish.hidden = stage !== 'testing';
      return;
    }
    if (active && !panel.open) {
      for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
      if (typeof home === 'function' && typeof phase !== 'undefined' && phase !== 'home') home(false);
      window.dispatchEvent(new Event('maintenance-start'));
      panel.showModal();
    } else if (!active && panel.open) {
      if (refreshingPage) return;
      refreshingPage = true;
      if (location.pathname !== '/') history.replaceState(null,'','/');
      location.reload();
    }
  }
  async function refresh() {
    if (pending) return;
    pending = true;
    try {
      const response = await fetch('/api/maintenance',{cache:'no-store'});
      if (response.ok) {
        const status = await response.json();
        stage = status.stage;
        if (title) title.textContent = stage === 'testing' ? 'היוצר בודק את העדכון האחרון...' : 'המשחק בעדכונים... (סורי)';
        if (Number.isFinite(status.endsAt)) endsAt = status.endsAt;
        display(status.active === true);
        updateClock();
      }
    } catch {
      // Keep the last known status until the connection returns.
    } finally { pending = false; }
  }
  panel.addEventListener('cancel',event=>event.preventDefault());
  display(panel.dataset.active === 'true');
  updateClock();
  setInterval(updateClock,1000);
  setInterval(refresh,2000);
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) refresh();});
  window.addEventListener('pageshow',refresh);
}

function addMaintenanceScreen(page,owner,{active,stage,endsAt}) {
  const state = ' data-active="'+active+'" data-stage="'+stage+'" data-ends-at="'+(endsAt ?? '')+'"';
  const title = stage === 'testing' ? 'היוצר בודק את העדכון האחרון...' : 'המשחק בעדכונים... (סורי)';
  const clock = '<span id="maintenance-clock" role="timer"></span>';
  const maze = '<section id="maintenance-maze" aria-label="מבוך נקודות" hidden><canvas width="260" height="180"></canvas><output></output>'+
    '<div><button type="button" data-direction="ArrowUp" aria-label="למעלה">↑</button>'+
    '<button type="button" data-direction="ArrowDown" aria-label="למטה">↓</button>'+
    '<button type="button" data-direction="ArrowRight" aria-label="ימינה">→</button>'+
    '<button type="button" data-direction="ArrowLeft" aria-label="שמאלה">←</button>'+
    '<button type="button" data-direction="reset">מחדש</button></div></section>';
  const notice = owner
    ? '<aside id="maintenance-owner"'+state+(active ? '' : ' hidden')+'>'+clock+'<button id="finish-testing" type="button"'+(stage === 'testing' ? '' : ' hidden')+'>סיימתי לבדוק</button></aside>'
    : '<dialog id="maintenance-screen"'+state+' aria-labelledby="maintenance-title"><h2 id="maintenance-title">'+title+'</h2>'+maze+clock+'</dialog>';
  return page.replace('async function newRound(keepCamera = false) {',
      "async function newRound(keepCamera = false) {\n  if (document.getElementById('maintenance-screen')?.dataset.active === 'true') return;")
    .replace(/<\/head\s*>/i,()=>maintenanceStyles+'</head>')
    .replace(/<body\b[^>]*>/i,tag=>tag+notice)
    .replace(/<\/body\s*>/i,()=>'<script>'+maintenanceMaze.toString()+'\n('+watchMaintenance.toString()+')();</'+'script></body>');
}

const shopItems = [
  {id:'double',price:10,minutes:5,label:'פי 2 נקודות בכל ניצחון',multiplier:2},
  {id:'time15',price:20,minutes:10,label:'15 שניות נוספות בכל סיבוב',seconds:15},
  {id:'triple',price:75,minutes:15,label:'פי 3 נקודות בכל ניצחון',multiplier:3},
  {id:'time20',price:150,minutes:20,label:'20 שניות נוספות בכל סיבוב',seconds:20},
  {id:'five',price:350,minutes:30,label:'פי 5 נקודות בכל ניצחון',multiplier:5},
  {id:'time25',price:600,minutes:45,label:'25 שניות נוספות בכל סיבוב',seconds:25},
  {id:'eight',price:1000,minutes:60,label:'פי 8 נקודות בכל ניצחון',multiplier:8},
  {id:'time30',price:2000,minutes:120,label:'30 שניות נוספות בכל סיבוב',seconds:30},
  {id:'twelve',price:3500,minutes:180,label:'פי 12 נקודות בכל ניצחון',multiplier:12},
  {id:'time40',price:5000,minutes:360,label:'40 שניות נוספות בכל סיבוב',seconds:40},
  {id:'twenty',price:7500,minutes:720,label:'פי 20 נקודות בכל ניצחון',multiplier:20},
  {id:'time60',price:10000,minutes:1440,label:'60 שניות נוספות בכל סיבוב',seconds:60}
];


const legacyUpgradeStart = 1796489658962;
const premiumUpgrades = [
  {id:'always-win',price:'198347569148276',label:'ניצחון אוטומטי במשחק יחיד',permanent:true},
  {id:'multiplayer-troll',price:'14987524197852176',label:'ניצחון טרול במולטיפלייר',permanent:true,accountOnly:true}
];
function changeBalance(wallet,delta) {
  const balance = BigInt(wallet.balance)+BigInt(delta);
  wallet.balance = balance <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(balance) : String(balance);
}

function upgradeExpiry(wallet,item,owner,legacyStart) {
  const expiry = wallet.expires?.[item.id];
  if (!wallet.owned.includes(item.id)) return 0;
  return owner || item.permanent ? Infinity : expiry ?? legacyStart + item.minutes*60000;
}

function unlockUpgrade(wallet,item,owner,legacyStart) {
  if (upgradeExpiry(wallet,item,owner,legacyStart)>Date.now() || (!owner && BigInt(wallet.balance)<BigInt(item.price))) return false;
  if (!owner) changeBalance(wallet,-BigInt(item.price));
  wallet.owned = wallet.owned.filter(id=>id!==item.id);
  wallet.owned.push(item.id);
  if (!owner && !item.permanent) {
    wallet.expires ??= {};
    wallet.expires[item.id]=Date.now()+item.minutes*60000;
  }
  return true;
}

function cancelUpgrades(wallet,items,owner,legacyStart,all) {
  const now = Date.now();
  const activeIds = new Set(items.filter(item=>upgradeExpiry(wallet,item,owner,legacyStart)>now).map(item=>item.id));
  const latest = wallet.owned.findLast(id=>activeIds.has(id));
  if (!latest) return false;
  if (!all) {
    activeIds.clear();
    activeIds.add(latest);
  }
  wallet.owned = wallet.owned.filter(id=>!activeIds.has(id));
  for (const id of activeIds) if (wallet.expires) delete wallet.expires[id];
  return true;
}

const emptyWallet = () => ({balance:0,owned:[],redeemed:false});
async function readAccountWallet(bucket,id) {
  const entry = await bucket?.get('points/wallets/'+id);
  return entry ? await entry.json() : emptyWallet();
}

async function updateAccountWallet(bucket,key,update) {
  for (let attempt=0;attempt<8;attempt++) {
    const entry = await bucket.get(key);
    const wallet = entry ? await entry.json() : emptyWallet();
    if (!update(wallet)) return json({wallet,changed:false});
    const onlyIf = entry ? {etagMatches:entry.etag} : {etagDoesNotMatch:'*'};
    if (await bucket.put(key,JSON.stringify(wallet),{onlyIf})) return json({wallet,changed:true});
  }
  return fail('היתרה עודכנה במקביל. נסה שוב.',409);
}

async function walletApi(request,env,url) {
  if (!env.BUCKET) return fail('היתרה אינה זמינה כרגע.',503);
  const owner = isOwner(request,env);
  const player = owner ? null : await localPlayer(request,env);
  const id = owner ? 'owner' : player?.id;
  if (!id) return fail('יש להתחבר לחשבון.',401);
  const key = 'points/wallets/'+id;
  if (request.method === 'GET') {
    return json({wallet:await readAccountWallet(env.BUCKET,id)});
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return fail('הבקשה נדחתה.',403);
  const raw = await readSmallBody(request,1024);
  if (raw === null) return fail('הבקשה גדולה מדי.',413);
  const data = new URLSearchParams(raw);
  const action = data.get('action');
  if(action==='arc-buy'){
    let g=Number(data.get('g')),power=data.get('power')
    if(!Number.isInteger(g)||g<0||g>28||!['goal','double'].includes(power))return fail('כוח לא קיים',400)
    let price=power==='double'?30:20
    return updateAccountWallet(env.BUCKET,key,w=>{
      w.arc??={};w.arc[g]??={}
      if(w.arc[g][power]||(!owner&&BigInt(w.balance)<BigInt(price)))return false
      if(!owner)changeBalance(w,-price)
      w.arc[g][power]=true;return true
    })
  }
  if (action === 'grant') {
    if (!owner) return fail('רק המנהל יכול לתת נקודות.',403);
    const name = (data.get('player') || '').normalize('NFKC').trim().toLowerCase();
    const amount = data.get('amount') || '';
    if (!/^[1-9][0-9]{0,49}$/.test(amount)) return fail('יש להזין כמות נקודות חיובית.',400);
    const entry = name && await env.BUCKET.get('player-accounts/'+encodeURIComponent(name));
    if (name && !entry) return fail('שם המשתמש לא נמצא.',404);
    const recipient = entry ? (await entry.json()).id : id;
    const result = await updateAccountWallet(env.BUCKET,'points/wallets/'+recipient,wallet=>{
      changeBalance(wallet,amount);
      return true;
    });
    if (!result.ok) return result;
    const {changed} = await result.json();
    return changed ? new Response(null,{status:303,headers:{...headers,Location:recipient === 'owner' ? '/manage?points=self#grant-points' : '/manage?points=sent#grant-points'}})
      : fail('היתרה גדולה מדי.',400);
  }
  if (action === 'buy') {
    const item = [...shopItems,...premiumUpgrades].find(entry=>entry.id===data.get('item'));
    if (!item) return fail('השדרוג לא נמצא.',400);
    return updateAccountWallet(env.BUCKET,key,wallet=>unlockUpgrade(wallet,item,owner,legacyUpgradeStart));
  }
  if (action === 'cancel-last' || action === 'cancel-all') {
    const items = [...shopItems,...premiumUpgrades];
    return updateAccountWallet(env.BUCKET,key,wallet=>cancelUpgrades(wallet,items,owner,legacyUpgradeStart,action==='cancel-all'));
  }
  if (action === 'redeem') {
    const redeemLimit = await rateLimit(env.BUCKET,'reward-code',clientIp(request),5,10*60*1000);
    if (!redeemLimit.allowed) return tooMany(redeemLimit.retryAfterSeconds);
    // An account that already redeemed must not consume/rotate the code.
    const existingWallet = await readAccountWallet(env.BUCKET,id);
    if (existingWallet.redeemed) return json({wallet:existingWallet,changed:false});
    if (!await claimRewardCode(data.get('code'),env)) return fail('הקוד שגוי.',400);
    return updateAccountWallet(env.BUCKET,key,wallet=>{
      if (wallet.redeemed) return false;
      wallet.redeemed = true;
      changeBalance(wallet,100000);
      return true;
    });
  }
  if (action === 'start-round') {
    const target = gameObjects.find(item=>item.label===data.get('target'));
    if (!target) return fail('חפץ לא מוכר.',400);
    const roundLimit = await rateLimit(env.BUCKET,'start-round',id,30,10*60*1000);
    if (!roundLimit.allowed) return tooMany(roundLimit.retryAfterSeconds);
    const roundId = crypto.randomUUID();
    const startedAt = Date.now();
    await env.BUCKET.put('points/rounds/'+roundId,JSON.stringify({
      player:id,target:target.label,startedAt,expiresAt:startedAt+5*60*1000,used:false
    }),{onlyIf:{etagDoesNotMatch:'*'}});
    return json({round:roundId});
  }
  if (action === 'win') {
    const target = gameObjects.find(item=>item.label===data.get('target'));
    if (!target) return fail('הסיבוב לא תקין.',400);
    const roundId = data.get('round') || '';
    if (!/^[0-9a-f-]{36}$/.test(roundId)) return fail('הסיבוב לא תקין.',400);
    const roundEntry = await env.BUCKET.get('points/rounds/'+roundId);
    const round = roundEntry ? await roundEntry.json().catch(()=>null) : null;
    const wallet = await readAccountWallet(env.BUCKET,id);
    const now = Date.now();
    const instantWin = owner || wallet.owned.includes('always-win');
    if (!round || round.player !== id || round.target !== target.label || round.used ||
        !(round.expiresAt > now) || (!instantWin && now-round.startedAt < 1000)) {
      return fail('הסיבוב לא תקין.',400);
    }
    if (now-(wallet.lastWin || 0) < 3000) return json({wallet,changed:false});
    const claimed = await env.BUCKET.put('points/rounds/'+roundId,
      JSON.stringify({...round,used:true}),{onlyIf:{etagMatches:roundEntry.etag}});
    if (!claimed) return fail('הסיבוב כבר נוצל.',409);
    const base = objectDifficulty(target);
    return updateAccountWallet(env.BUCKET,key,wallet=>{
      const winAt = Date.now();
      if (winAt-(wallet.lastWin || 0) < 3000) return false;
      const multiplier = Math.max(1,...shopItems.filter(item=>upgradeExpiry(wallet,item,owner,legacyUpgradeStart)>winAt).map(item=>item.multiplier || 1));
      changeBalance(wallet,base*multiplier);
      wallet.lastWin = winAt;
      return true;
    });
  }
  return fail('הפעולה לא נתמכת.',400);
}

function shopClient(items,initialWallet,owner,legacyStart) {
  const account = initialWallet !== null;
  let serverWallet = initialWallet;
  items.sort((left,right)=>BigInt(left.price)<BigInt(right.price) ? -1 : BigInt(left.price)>BigInt(right.price) ? 1 : 0);
  let walletRevision = 0;
  async function syncWallet(action,fields={}) {
    const revision = ++walletRevision;
    const response = await fetch('/api/wallet',action
      ? {method:'POST',body:new URLSearchParams({action,...fields})}
      : {cache:'no-store'});
    if (!response.ok) throw Error(String(response.status));
    const {wallet,changed} = await response.json();
    if (revision === walletRevision) serverWallet = wallet;
    renderShop();
    return changed;
  }
  let roundPromise = null;
  function beginRound(label) {
    if (!account) { roundPromise = null; return; }
    roundPromise = fetch('/api/wallet',{method:'POST',
      body:new URLSearchParams({action:'start-round',target:label})})
      .then(async response => {
        if (!response.ok) return null;
        const data = await response.json().catch(()=>null);
        return data?.round || null;
      })
      .catch(()=>null);
  }
  const key = 'tavi-shop-v1';
  function readWallet() {
    if (account) return serverWallet || {balance:0,owned:[],redeemed:false};
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if ((Number.isSafeInteger(value?.balance) || typeof value?.balance === "string" && /^[0-9]+$/.test(value.balance)) && BigInt(value.balance) >= 0n && Array.isArray(value.owned)) return value;
    } catch {}
    return {balance:0,owned:[],redeemed:false};
  }
  function changeWallet(update) {
    const write = () => {
      const wallet = readWallet();
      if (!update(wallet)) return false;
      localStorage.setItem(key,JSON.stringify(wallet));
      return true;
    };
    return navigator.locks ? navigator.locks.request(key,write) : Promise.resolve().then(write);
  }
  function bonus(property,minimum) {
    const wallet = readWallet();
    return Math.max(minimum,...items.filter(item=>upgradeExpiry(wallet,item,owner,legacyStart)>Date.now()).map(item=>item[property] || 0));
  }

  const store = document.getElementById('point-shop');
  const codes = document.getElementById('reward-codes');
  const list = document.getElementById('shop-items');
  const status = document.getElementById('shop-status');
  const powers = document.getElementById('power-list');
  const powerMessage = document.getElementById('power-message');
  const cancelLast = document.getElementById('power-cancel-last');
  const cancelAll = document.getElementById('power-cancel-all');
  let cancelling = false;
  function renderPowers() {
    const now = Date.now();
    const wallet = readWallet();
    const active = items.map(item=>({item,expiry:upgradeExpiry(wallet,item,owner,legacyStart)}))
      .filter(power=>power.expiry>now);
    const highestMultiplier = Math.max(1,...active.map(({item})=>item.multiplier||1));
    const highestSeconds = Math.max(0,...active.map(({item})=>item.seconds||0));
    const labels = active.map(({item,expiry})=>{
      const remaining = Math.ceil((expiry-now)/1000);
      const duration = expiry===Infinity ? 'ללא הגבלת זמן' :
        Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
      const used = item.id === 'always-win' || item.multiplier===highestMultiplier || item.seconds===highestSeconds;
      return item.label+' · '+duration+(used ? ' · בשימוש' : ' · בהמתנה');
    });
    if (!labels.length) labels.push('אין כוחות פעילים');
    if (powers.textContent !== labels.join('')) {
      powers.replaceChildren(...labels.map(label=>{
        const line = document.createElement('li');
        line.textContent = label;
        return line;
      }));
    }
    cancelLast.disabled = cancelAll.disabled = cancelling || !active.length;
  }
  for (const [button,all] of [[cancelLast,false],[cancelAll,true]]) {
    button.onclick = async () => {
      if (cancelling || !confirm(all ? 'לבטל את כל הכוחות הפעילים? הנקודות לא יוחזרו.' : 'לבטל את הכוח האחרון שעדיין פעיל? הנקודות לא יוחזרו.')) return;
      cancelling = true;
      renderPowers();
      try {
        const changed = account ? await syncWallet(all ? 'cancel-all' : 'cancel-last') :
          await changeWallet(wallet=>cancelUpgrades(wallet,items,false,legacyStart,all));
        powerMessage.textContent = changed ? 'הכוחות עודכנו.' : 'אין כוחות לבטל.';
      } catch {powerMessage.textContent = 'הביטול לא נשמר. נסה שוב.';}
      finally {cancelling = false;renderShop();}
    };
  }
  function renderShop() {
    renderPowers();
    const wallet = readWallet();
    for (const element of document.querySelectorAll('[data-wallet-balance]')) {
      element.textContent = owner ? '∞ נקודות' : BigInt(wallet.balance).toLocaleString('he-IL')+' נקודות';
    }
    for (const button of list.children) {
      const item = items.find(value=>value.id===button.dataset.item);
      const expiry = upgradeExpiry(wallet,item,owner,legacyStart);
      const active = expiry > Date.now();
      button.disabled = active || (item.accountOnly && !account) || (!owner && BigInt(wallet.balance) < BigInt(item.price));
      const duration = owner || item.permanent ? 'לכל החיים' : item.minutes < 60 ? item.minutes+' דקות' :
        item.minutes < 1440 ? item.minutes/60+' שעות' : '24 שעות';
      const remaining = !owner && active && expiry!==Infinity ? ' · נשארו '+Math.ceil((expiry-Date.now())/60000)+' דקות' : '';
      button.textContent = (owner ? 'למנהל · ' : BigInt(item.price).toLocaleString('he-IL')+' נקודות · ')+
        item.label+' · '+duration+(expiry===Infinity ? ' · נרכש' : '')+remaining+(item.accountOnly && !account ? ' · נדרש חשבון' : '');
    }
  }
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.item = item.id;
    button.onclick = async () => {
      button.disabled = true;
      try {
        const bought = account ? await syncWallet('buy',{item:item.id}) : await changeWallet(wallet=>unlockUpgrade(wallet,item,false,legacyStart));
        status.textContent = bought ? 'השדרוג נוסף!' : 'השדרוג כבר נרכש או שאין מספיק נקודות.';
      } catch {status.textContent = 'שמירת הרכישה נכשלה.';}
      renderShop();
    };
    list.append(button);
  }
  document.getElementById('open-point-shop').onclick = () => {renderShop();store.showModal();store.scrollTop=0;if(account) syncWallet().catch(()=>{status.textContent='היתרה אינה זמינה כרגע.';});};
  document.getElementById('open-reward-codes').onclick = () => {renderShop();codes.showModal();};
  window.addEventListener('storage',event=>{if (event.key===key) renderShop();});
  function celebrateReward(form,output) {
    form.reset();
    output.textContent = 'זכית! נוספו 100,000 נקודות';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const confetti = document.createElement('div');
    confetti.className = 'reward-confetti';
    confetti.setAttribute('aria-hidden','true');
    const colors = ['#ff7abe','#78e8ff','#ffe074','#b994ff','#ffffff'];
    for (let i=0;i<100;i++) {
      const piece = document.createElement('span');
      piece.style.left = Math.random()*100+'%';
      piece.style.background = colors[i%colors.length];
      piece.style.animationDelay = Math.random()*.65+'s';
      piece.style.setProperty('--drift',(Math.random()-.5)*28+'vw');
      confetti.append(piece);
    }
    codes.append(confetti);
    setTimeout(()=>confetti.remove(),2800);
  }
  document.getElementById('redeem-points').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const output = document.getElementById('reward-status');
    const button = form.querySelector('button');
    if (button.disabled) return;
    if (readWallet().redeemed) {output.textContent='הקוד כבר מומש.';return;}
    button.disabled = true;
    try {
      if (account) {
        const redeemed = await syncWallet('redeem',{code:new FormData(form).get('code')});
        output.textContent = redeemed ? 'נוספו 100,000 נקודות!' : 'הקוד כבר מומש.';
        if (redeemed) celebrateReward(form,output);
        return;
      }
      const response = await fetch('/api/reward-code',{method:'POST',body:new URLSearchParams(new FormData(form))});
      if (response.status === 400) {output.textContent='הקוד שגוי.';return;}
      if (!response.ok) throw Error();
      const {points} = await response.json();
      const redeemed = await changeWallet(wallet=>{
        if (wallet.redeemed) return false;
        wallet.redeemed = true;
        changeBalance(wallet,points);
        return true;
      });
      output.textContent = redeemed ? 'נוספו 100,000 נקודות!' : 'הקוד כבר מומש בדפדפן הזה.';
      if (redeemed) celebrateReward(form,output);
      renderShop();
    } catch (error) {output.textContent = error.message === '400' ? 'הקוד שגוי.' : 'המימוש לא נשמר. אפשר לנסות שוב.';}
    finally {button.disabled = false;}
  };
  renderShop();
  if(account) syncWallet().catch(()=>{});
  setInterval(()=>{if(store.open) renderShop(); else if (phase !== 'home') renderPowers();},1000);
  return {
    autoWin:()=>readWallet().owned.includes('always-win'),
    multiplier:()=>bonus('multiplier',1),
    extraSeconds:()=>bonus('seconds',0),
    beginRound,
    earn(points,base) {
      if (account) {
        const label = target.label;
        Promise.resolve(roundPromise)
          .then(round => syncWallet('win',{target:label,lightning:base===2,round:round || ''}))
          .catch(()=>{});
        return;
      }
      changeWallet(wallet=>{changeBalance(wallet,points);return true;}).then(renderShop).catch(()=>{});
    }
  };
}

async function rewardCode(request,env,url) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return fail('הבקשה נדחתה.',403);
  const rewardLimit = await rateLimit(env.BUCKET,'reward-code',clientIp(request),5,10*60*1000);
  if (!rewardLimit.allowed) return tooMany(rewardLimit.retryAfterSeconds);
  const body = await readSmallBody(request,256);
  if (body === null) return fail('קוד לא תקין.',400);
  return await claimRewardCode(new URLSearchParams(body).get('code'),env) ? json({points:100000}) : fail('הקוד שגוי.',400);
}

// Rotating reward code: the initial code is seeded by hash only via the
// REWARD_CODE_SHA256 environment variable (never in source). After every
// successful redemption the server generates a fresh code and atomically
// rotates to it, so each code works exactly once. The current record lives
// in R2 at points/reward-code as {hash, code, generation, updatedAt}; code
// holds the plaintext only for system-generated codes (so the owner can see
// it in /manage) and is null for the initial env-seeded code.
const rewardRecordKey = 'points/reward-code';

async function currentReward(env) {
  const entry = env?.BUCKET ? await env.BUCKET.get(rewardRecordKey) : null;
  const record = entry ? await entry.json().catch(()=>null) : null;
  if (record && /^[0-9a-f]{64}$/.test(record.hash || '')) {
    return {record:{
      hash:record.hash,
      code:typeof record.code === 'string' ? record.code : null,
      generation:Number.isInteger(record.generation) ? record.generation : 0,
      updatedAt:typeof record.updatedAt === 'number' ? record.updatedAt : null
    },etag:entry.etag};
  }
  const seed = typeof env?.REWARD_CODE_SHA256 === 'string'
    ? env.REWARD_CODE_SHA256.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(seed)) return null;
  return {record:{hash:seed,code:null,generation:0,updatedAt:null},etag:null};
}

async function writeRewardRotation(env,current) {
  const code = generateRewardCode();
  const record = {
    hash:await sha256Hex(code),
    code,
    generation:current.record.generation+1,
    updatedAt:Date.now()
  };
  const onlyIf = current.etag ? {etagMatches:current.etag} : {etagDoesNotMatch:'*'};
  const stored = await env.BUCKET.put(rewardRecordKey,JSON.stringify(record),{onlyIf});
  return stored ? record : null;
}

// Returns true only for the single redemption that wins the atomic
// rotation; a second attempt with the same code (or a lost race) fails.
async function claimRewardCode(input,env) {
  if (!env?.BUCKET) return false;
  const code = normalizeRewardCode(input);
  if (!code) return false;
  const current = await currentReward(env);
  if (!current) return false;
  if (!timingSafeEqual(await sha256Hex(code),current.record.hash)) return false;
  return Boolean(await writeRewardRotation(env,current));
}

// Owner-only: see the current code and generate a fresh one on demand.
async function rewardCodeAdmin(request,env,url) {
  if (!isOwner(request,env)) return fail('למנהל בלבד.',403);
  if (url.pathname === '/api/reward-code/current' && request.method === 'GET') {
    const current = await currentReward(env);
    if (!current) return fail('קוד הפרס לא הוגדר.',503);
    const {code,generation,updatedAt} = current.record;
    return json({code,generation,updatedAt,
      note:code ? '' : 'הקוד הנוכחי הוא הקוד הראשוני מהגדרות האתר. אחרי המימוש הראשון ייווצר כאן קוד חדש.'});
  }
  if (url.pathname === '/api/reward-code/reset' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return fail('הבקשה נדחתה.',403);
    if (!env?.BUCKET) return fail('האחסון לא זמין כרגע.',503);
    for (let attempt=0;attempt<8;attempt++) {
      const current = await currentReward(env);
      if (!current) return fail('קוד הפרס לא הוגדר.',503);
      const record = await writeRewardRotation(env,current);
      if (record) return json({code:record.code,generation:record.generation,updatedAt:record.updatedAt,note:''});
    }
    return fail('נסו שוב בעוד רגע.',409);
  }
  return fail('הבקשה לא נתמכת.',405);
}

const hardDetectorClasses = ['toaster','oven','refrigerator','microwave','sink','bench','bicycle',
  'skateboard','kite','frisbee','tennis racket','hot dog','donut','broccoli','carrot','hair drier','dining table','bed'];

function objectDifficulty(item) {
  if (['כפית','מגבת','כרית','גרב','צלחת','ארנק'].includes(item.label)) return 1;
  if (['פומפייה','מסננת','פותחן בקבוקים','סרגל','מחק','קלמר'].includes(item.label)) return 2;
  if (item.closeup || item.classes.some(name=>hardDetectorClasses.includes(name))) return 3;
  const easyClasses = ['bottle','cup','spoon','fork','toothbrush','remote','book','apple','banana',
    'chair','cell phone','keyboard','mouse','laptop','backpack','bowl','sports ball','clock'];
  return item.classes.some(name=>easyClasses.includes(name)) ? 1 : 2;
}

function addDifficultySelection(page) {
  const start = "$('start').onclick = $('retry').onclick = () => newRound();";
  if (!page.includes(start)) return page;
  return page.replace(/<\/head>/i,()=>`<style>
    #difficulty-picker{width:min(88vw,460px);box-sizing:border-box;border:2px solid #8ee8ff;
      border-radius:22px;padding:22px;background:#21183c;color:white;text-align:center}
    #difficulty-picker::backdrop{background:#100922b8}
    #difficulty-picker h2{font-size:clamp(27px,7vw,48px);margin:0 0 16px}
    #difficulty-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
    #difficulty-options button{margin:0;width:100%;min-height:48px}
    </style></head>`)
    .replace(/<\/main>/i,()=>`</main><dialog id="difficulty-picker" aria-labelledby="difficulty-title">
      <h2 id="difficulty-title">בחר את רמת המשחק</h2>
      <div id="difficulty-options">
        <button type="button" data-level="1">קל · נקודה אחת</button>
        <button type="button" data-level="2">בינוני · 2 נקודות</button>
        <button type="button" data-level="3">קשה · 3 נקודות</button>
        <button type="button" data-level="mixed">הכול משולב</button>
        <button type="button" data-level="daily">אתגר יומי</button>
        <button type="button" data-level="practice">אימון בלי טיימר</button>
      </div>
      <form method="dialog"><button class="secondary">חזרה</button></form>
    </dialog>`)
    .replace(start,`const hardDetectorClasses = ${JSON.stringify(hardDetectorClasses)};
${objectDifficulty.toString()}
let chosenLevel, dailyIndex=0, dailyHits=0, dailyDate, dailyTargets=[];
const dailyShareText = () => 'תביא את החפץ! · אתגר יומי '+dailyDate+' · '+dailyHits+'/3';

const picker = $('difficulty-picker');
$('start').onclick = () => picker.showModal();
$('retry').onclick = () => newRound();
for (const button of $('difficulty-options').querySelectorAll('[data-level]')) {
  button.onclick = () => {
    chosenLevel = button.dataset.level;
    bag = [];
    dailyIndex = dailyHits = 0;
    if (chosenLevel === 'daily') {
      dailyDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date());
      const seed = Number(dailyDate.split('-').join(''));
      dailyTargets = [1,2,3].map(level=>{
        const pool = objects.filter(item=>objectDifficulty(item)===level);
        return pool[(Math.imul(seed,1664525+level*2)>>>0)%pool.length];
      });
    }
    picker.close();
    newRound();
  };
}`)
    .replace('async function newRound(keepCamera = false) {',`async function newRound(keepCamera = false) {
  if (!chosenLevel) {
    if (!picker.open) picker.showModal();
    return;
  }`)
    .replace('bag = objects.slice();',"bag = objects.filter(item=>['mixed','practice'].includes(chosenLevel) || objectDifficulty(item) === Number(chosenLevel));")
    .replace(/target = lightning[\s\S]*?if \(lightning\) seconds = 10;/,'target = nextObject();\n    if (lightning) seconds = 10;')
    .replace('function nextObject() {', "function nextObject() {\n  if (chosenLevel === 'daily') return dailyTargets[dailyIndex];")
    .replace("  if (!chosenLevel) {", "  if (chosenLevel === 'daily' && dailyIndex >= 3) return;\n  if (!chosenLevel) {")
    .replace('deadline = performance.now() + seconds * 1000;', "deadline = chosenLevel === 'practice' ? Infinity : performance.now() + seconds * 1000;")
    .replace('function updateClock(token) {', "function updateClock(token) {\n  if (chosenLevel === 'practice') { $('clock-digital').textContent = 'אימון ללא טיימר'; return; }")
    .replace(/do \{ target = nextObject\(\); \} while \(target.closeup\);/,"throw new Error('difficulty model unavailable');")
    .replace("error.message === 'camera frames unavailable' ?", "error.message === 'difficulty model unavailable' ? 'זיהוי התקריב לא נטען. נסה שוב או בחר רמה אחרת.' : error.message === 'camera frames unavailable' ?")
    .replace('recordPoint(lightning ? 2 : 1);',"if (chosenLevel !== 'practice') recordPoint(objectDifficulty(target));")
    .replace("$('retry').textContent = 'סיבוב חדש';",`$('retry').textContent = 'סיבוב חדש';
  if (chosenLevel === 'practice' && result === 'win') $('notice').textContent = 'החפץ זוהה! אפשר לנסות חפץ נוסף.';
  if (chosenLevel === 'daily' && ['win','time'].includes(result)) {
    dailyIndex++;
    if (result === 'win') dailyHits++;
    if (dailyIndex === 3) {
      $('notice').textContent = dailyShareText();
      $('retry').hidden = true;
    }
  }`)
    .replace("if (phase === 'playing') { cue([70]); newRound(true); }","if (phase === 'playing') { if (chosenLevel === 'daily') finish('time'); else { cue([70]); newRound(true); } }")
    .replaceAll('סיבוב ברק · 2 נקודות','סיבוב ברק')
    .replace("lightning ? '⚡ 2 נקודות!'","lightning ? '⚡ סיבוב ברק!'")
    .replace('צריך להביא \${target.label}', "צריך להביא \${target.label} · \${['','קל','בינוני','קשה'][objectDifficulty(target)]}");
}

function addPointShop(page,initialWallet,owner) {
  const launch = "if (location.pathname === '/play') newRound();";
  if (!page.includes(launch) || !page.includes('score += points;') || !page.includes('if (lightning) seconds = 10;')) return page;
  return page.replace(/<\/head>/i,()=>`<style>
    #shop-launcher{position:fixed;inset-inline-end:12px;top:max(10px,env(safe-area-inset-top));z-index:12;display:grid;gap:6px}
    #point-shop,#reward-codes{width:min(90vw,480px);max-height:85dvh;overflow:auto;background:#21183c;color:white;border:2px solid #ffacd6;border-radius:20px;padding:20px}
    #reward-status{color:#ffe074;font-size:1.25rem}
    .reward-confetti{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:100}
    .reward-confetti span{position:absolute;top:-16px;width:9px;height:14px;animation:reward-fall 2s ease-in both}
    @keyframes reward-fall{from{transform:translateY(-12px) rotate(0)}to{transform:translate(var(--drift),105dvh) rotate(720deg)}}
    #point-shop::backdrop,#reward-codes::backdrop{background:#120c24aa}
    #shop-items{display:grid;gap:8px;margin-block:12px}
    #shop-items button:disabled{opacity:.55}
    #power-panel{position:fixed;inset-inline-end:12px;top:26%;z-index:11;width:min(250px,28vw);max-height:64vh;overflow:auto;padding:10px;background:#21183c;color:#fff;border:1px solid #ffacd6;border-radius:14px;text-align:start}
    #power-panel ul{margin-block:6px;padding-inline-start:18px}
    #power-panel button{font-size:.85rem;padding:6px;margin:2px}
    @media(max-width:820px){#power-panel{position:static;width:auto;max-height:none;margin-block:8px}}
    #reward-code{display:block;max-width:100%;margin-block:8px}
    @media(max-width:600px){#shop-launcher{position:static;grid-auto-flow:column;justify-content:center;margin-block:8px}}
  </style></head>`)
  .replace(/<main\b[^>]*>/i,tag=>tag+'<nav id="shop-launcher" aria-label="שדרוגים"><button type="button" id="open-point-shop">חנות</button><button type="button" id="open-reward-codes">הזינו קוד כדי לזכות ב-100,000 נקודות</button></nav>')
  .replace(/(<section\b[^>]*\bid=["']round["'][^>]*>)/i,tag=>tag+
    '<aside id="power-panel" aria-label="כוחות פעילים"><strong>הכוחות שלי</strong><ul id="power-list"></ul>'+
    '<button id="power-cancel-last" type="button">בטל את הכוח האחרון</button>'+
    '<button id="power-cancel-all" type="button">בטל את כל הכוחות</button><output id="power-message" role="status"></output></aside>')
  .replace(/<\/main>/i,()=>`</main>
    <dialog id="point-shop" aria-labelledby="point-shop-title"><h2 id="point-shop-title">חנות</h2>
      <p>יתרה <strong data-wallet-balance></strong></p><p>משחק יחיד · השדרוג הגבוה בכל סוג פעיל.</p>
      <div id="shop-items"></div><p id="shop-status" role="status"></p><form method="dialog"><button>סגור</button></form></dialog>
    <dialog id="reward-codes" aria-labelledby="reward-codes-title"><h2 id="reward-codes-title">הזינו קוד כדי לזכות ב-100,000 נקודות</h2>
      <p>יתרה <strong data-wallet-balance></strong></p><form id="redeem-points"><label for="reward-code">קוד</label>
      <input id="reward-code" name="code" maxlength="32" required dir="ltr" autocomplete="off"><button>מימוש קוד</button></form>
      <p id="reward-status" role="status"></p><form method="dialog"><button>סגור</button></form></dialog>`)
  .replace(/(<div id="score"[^>]*>)0 נקודות/,(match,tag)=>owner ? tag+'∞ נקודות' : match)
  .replace("$('score').textContent = score === 1 ? 'נקודה אחת' : score + ' נקודות';",owner ? "$('score').textContent = '∞ נקודות';" : "$('score').textContent = score === 1 ? 'נקודה אחת' : score + ' נקודות';")
  .replace('score += points;', 'const basePoints = points;\n  points *= pointShop.multiplier();\n  score += points;\n  pointShop.earn(points,basePoints);')
  .replace('if (lightning) seconds = 10;', 'if (lightning) seconds = 10;\n    roundBonusSeconds = pointShop.extraSeconds();\n    seconds += roundBonusSeconds;')
  .replace("קיבלת \${lightning ? '2 נקודות' : 'נקודה אחת'}.","קיבלת \${objectDifficulty(target) * pointShop.multiplier()} נקודות.")
  .replace('    updateClock(token);','    updateClock(token);\n    pointShop.beginRound(target.label);\n    if (pointShop.autoWin()) {finish("win");return;}')
  .replace('function updateClock(token) {',`function updateClock(token) {
  if (token === generation && phase === 'playing' && roundBonusSeconds && performance.now() >= nextPowerCheck) {
    nextPowerCheck = performance.now()+250;
    const lost = Math.max(0,roundBonusSeconds-pointShop.extraSeconds());
    roundBonusSeconds -= lost;
    seconds -= lost;
    deadline -= lost*1000;
  }`)
  .replace(launch,'let roundBonusSeconds = 0, nextPowerCheck = 0;\n'+upgradeExpiry.toString()+'\n'+changeBalance.toString()+'\n'+unlockUpgrade.toString()+'\n'+cancelUpgrades.toString()+'\n'+shopClient.toString()+
    '\nconst pointShop = shopClient('+JSON.stringify([...shopItems,...premiumUpgrades])+','+
    JSON.stringify(initialWallet)+','+owner+','+legacyUpgradeStart+');\n'+launch);
}

function brandPage(body) {
  const link = '<link rel="icon" type="image/png" href="'+logoUrl+'">';
  body = valikorBrand(body);
  let page = body.replace(/<\/head\s*>/i,()=>link+'</head>');
  if (page === body) page = body.replace(/<html[^>]*>/i,tag=>tag+link);
  page = redesignGame(page);
  const downloadSlot = /<!-- (download-slot) -->|<!-- windows-link -->[\s\S]*?<!-- \/windows-link -->|<a\b[^>]*\bid=["'](?:download|windows-download|mac-download)["'][^>]*>[\s\S]*?<\/a>/gi;
  page = page.replace(downloadSlot,'');
  page = page.replace("if (location.protocol === 'file:' || location.pathname.startsWith('/download/')) $('download').hidden = true;", '');
  // Pages saved before this release still carry the old countdown.
  page = page.replace(/(הטיימר מתחיל בעוד )2 שניות([\s\S]{0,220}?await wait\()2000(\);)/,
    (_, label, before, after) => label + 'שנייה' + before + '1000' + after);
  page = page.replace("result === 'win' ? 'תפסת!'", "result === 'win' ? 'כל הכבוד! עוד ראונד?'");
  if (/<section\b[^>]*\bid=["']home["']/i.test(page)) {
    page = page.replace(/<\/head\s*>/i,()=>paintStyles+'</head>')
      .replace(/<\/body\s*>/i,()=>paintLayer+'</body>');
  }
  return addPrankButton(addArcade(addArena(expandObjectPool(page))));
}
const html = (body,extra={}) => new Response(body.includes('<div id=hub>')?body:applyFont(body),{
  headers:{...headers,'Content-Type':'text/html; charset=utf-8',...extra}
});
const fail = (error,status,extraHeaders={}) =>
  Response.json({error},{status,headers:{...headers,...extraHeaders}});
const tooMany = retryAfterSeconds => fail('יותר מדי ניסיונות. נסו שוב בעוד רגע.',429,
  {'Retry-After':String(Math.max(1,retryAfterSeconds || 60))});
const encoder = new TextEncoder();

async function edit(request,env,url) {
  if (!isOwner(request,env)) return fail('יש להתחבר לחשבון בעל האתר.',403);
  if (request.method !== 'POST') return fail('בקשה לא נתמכת.',405);
  if (request.headers.get('Origin') !== url.origin || !request.headers.get('Content-Type')?.startsWith('application/json')) {
    return fail('יש לפתוח את העורך מתוך האתר.',403);
  }
  if (!env.BUCKET) return fail('העורך עדיין לא זמין.',503);
  if (Number(request.headers.get('Content-Length')) > maxPageBytes * 2) return fail('הקובץ גדול מדי.',413);
  const raw = await request.text();
  if (raw.length > maxPageBytes * 2) return fail('הקובץ גדול מדי.',413);
  let input;
  try { input = JSON.parse(raw); } catch { return fail('בקשה לא תקינה.',400); }
  if (!input || typeof input !== 'object') return fail('בקשה לא תקינה.',400);
  if (input.action === 'feedback') return await listFeedback(env,input.cursor,input.latest);
  const scope=scopeOf(url)
  if(!scope)return fail('עמוד לא מוכר',400)
  const pageKey=scope==='object'?'game-page.html':'pages/'+scope
  if (input.action === 'load') {
    const stored = await env.BUCKET.get(pageKey);
    return json({html:valikorBrand(stored ? await stored.text() : template(scope)),version:stored?.etag ?? ''});
  }
  if (input.action !== 'save' || typeof input.html !== 'string' || typeof input.version !== 'string' ||
      encoder.encode(input.html).length > maxPageBytes || !/<html(?:\s|>)/i.test(input.html)) {
    return fail('נדרש קוד HTML מלא באורך נתמך.',400);
  }
  const onlyIf = input.version ? {etagMatches:input.version} : {etagDoesNotMatch:'*'};
  const stored = await env.BUCKET.put(pageKey,input.html,{onlyIf});
  return stored ? json({version:stored.etag}) : fail('האתר עודכן מאז שפתחת את העורך. העתק את השינויים שלך וטען מחדש.',409);
}

export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    // Plain Cloudflare has no R2: fall back to the free D1 database, and
    // verify the independent owner session cookie once per request.
    env = resolveBucket(env);
    if (!isOwner(request,env) && (request.headers.get('Cookie') || '').includes(ownerCookieName+'=') &&
        await hasOwnerSessionWithHash(request,await effectiveOwnerHash(env))) {
      env = {...env,__ownerSession:true};
    }
    try {
      if (url.pathname === '/api/maintenance' && request.method === 'GET') {
        return json(await currentMaintenance(env));
      }
      if (url.pathname === '/api/maintenance' && request.method === 'POST') return await finishTesting(request,env,url);
      const path=url.pathname,ownerAccount=isOwner(request,env)
      if(path==='/owner-login'||path==='/api/owner-login'||path==='/api/owner-logout')return await ownerLogin(request,env,url)
      if(path==='/'&&request.method==='POST')return await playerAccount(request,env,url)
      if(['/account','/profile'].includes(path))return new Response(null,{status:303,headers:{...headers,Location:'/?login'}})
      if(path==='/manage'&&!ownerAccount)
        return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/owner-login'}})
      const restricted=/^\/(object|play|different|games|room|download|api\/(rooms|different|reward-code|teleport))(\/|$)/.test(path)
      const user=ownerAccount?{id:'owner',name:'מנהל'}:restricted||path==='/'?await localPlayer(request,env):null
      if(restricted&&!user){
        if(path.startsWith('/api/'))return fail('יש להתחבר בדף הבית',401)
        return new Response(null,{status:303,headers:{...headers,Location:'/?next='+encodeURIComponent(path)}})
      }
      if(path.startsWith('/download/'))return fail('משחקים באתר בלבד',410)
      if(request.method==='GET'&&request.headers.get('Sec-Fetch-Dest')==='document'&&
        /^\/(?:object|play|different|games\/\d+|room(?:\/[a-z0-9]+)?)?$/.test(path)&&
        !/bot|crawler|spider/i.test(request.headers.get('user-agent')||'')){
        return html('<!doctype html><html lang="he"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+(path==='/'?homeMetadata()+(hubPage.match(/<meta name="google-site-verification"[^>]+>/g)||[]).join(''):'<title>Valikor</title>')+'<link rel="icon" href="/lion.webp?v=2"><body style="margin:0;background:#11132d"><iframe title="אתר המשחקים" id="game-view" allow="camera; microphone; autoplay; fullscreen" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe><script src="/radio.js"></script><script>document.getElementById("game-view").contentWindow.location.replace(location.href)</script></body></html>')
      }
      if(path==='/api/playlist')return await playlistAPI(request,env,url,ownerAccount)
      if(path==='/radio.js')return new Response(musicClient,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}})
      if(path==='/teleport.js')return new Response(teleportClient,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}})
      const roomEndpoint = url.pathname.match(/^\/api\/rooms(?:\/([0-9a-f]{20}))?$/);
      if (roomEndpoint) return await roomApi(request,env,url,roomEndpoint[1]);
      if (request.method === 'GET' && /^\/room(?:\/[0-9a-f]{20})?$/.test(url.pathname)) {
        const owner = isOwner(request,env);
        const player = owner ? null : await localPlayer(request,env);
        const canTroll = owner || Boolean(player && (await readAccountWallet(env.BUCKET,player.id)).owned.includes('multiplayer-troll'));
        const page = roomPage.replace('<!-- owner-troll -->',canTroll
          ? '<button id="troll-win" type="button">😈 ניצחון טרול</button>' : '');
        return html(addMaintenanceScreen(page.replace("</body>",'<script defer src="/radio.js"></script><script defer src="/teleport.js"></script><style>'+objectCSS+'</style></body>'),owner,await currentMaintenance(env)),{...noIndex,'Referrer-Policy':'same-origin',...await visitHeaders(request,env,ctx)});
      }
      if (request.method === 'GET' && url.pathname === '/room-client.js') {
        return new Response(roomClient,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
      }
      if (url.pathname === '/api/wallet') return await walletApi(request,env,url);
      if (url.pathname === '/api/reward-code') return await rewardCode(request,env,url);
      if (url.pathname.startsWith('/api/reward-code/')) return await rewardCodeAdmin(request,env,url);
      if (url.pathname === '/account') return await playerAccount(request,env,url);
      if (url.pathname === '/profile') return await playerProfile(request,env,url);
      if (url.pathname === '/api/feedback') return await receiveFeedback(request,env,url);
      if (url.pathname === '/api/editor') return await edit(request,env,url);
      if(url.pathname==='/api/different' && request.method==='POST'){
 if((await currentMaintenance(env)).active&&!isOwner(request,env))return json({e:'האתר בעדכון'});
 if(request.headers.get('Origin')!==url.origin)return fail('הבקשה נדחתה',403)
 return await mystery(request,env,user);
}
      if(url.pathname==='/api/teleport' && request.method==='POST'){
 if((await currentMaintenance(env)).active&&!isOwner(request,env))return json({e:'האתר בעדכון'});
 return await teleport(request,env,user);
}
      if (request.method !== 'GET') return new Response(null,{status:405,headers});
      const windowsPath = '/download/TaviEtHaHafetz-Windows.exe';
      const macPath = '/download/TaviEtHaHafetz-Mac.zip';
      if (['/download/TaviEtHaHafetz.exe','/download/TaviEtHaHafetz-Setup.exe','/download/TaviEtHaHafetz.webloc'].includes(url.pathname)) {
        return new Response(null,{status:302,headers:{...headers,...noIndex,
          Location:url.pathname.endsWith('.webloc') ? macPath : windowsPath}});
      }
      if (url.pathname === windowsPath || url.pathname === macPath) {
        const mac = url.pathname === macPath;
        const filename = url.pathname.split('/').at(-1);
        const bytes = Uint8Array.from(atob(mac ? macData : windowsData),char=>char.charCodeAt(0));
        return new Response(bytes,{headers:{...headers,...noIndex,
          'Content-Type':mac ? 'application/zip' : 'application/octet-stream',
          'Content-Disposition':'attachment; filename="'+filename+'"'}});
      }
      if (url.pathname === '/manage') {
        if (!isOwner(request,env)) return new Response(null,{status:303,headers:{...headers,...noIndex,Location:'/owner-login'}});
        const [visits,wallet] = await Promise.all([uniqueVisitCount(env.BUCKET),
          readAccountWallet(env.BUCKET,'owner').catch(()=>null)]);
        const pointsResult = url.searchParams.get('points');
        const message = pointsResult === 'self' ? 'הנקודות נוספו ליתרה שלך.' :
          pointsResult === 'sent' ? 'הנקודות נוספו לחשבון השחקן.' : '';
        if(!scopeOf(url))return fail('עמוד לא מוכר',400)
        const dashboard = editorFor(managePage,scopeOf(url)).replace('PAGE_OPTIONS','<option value="home">דף הבית</option><option value="object">תביא את החפץ!</option><option value="different">מי קיבל שאלה שונה?</option>'+catalog.map((x,i)=>'<option value="'+i+'">'+escapeHtml(x[0])+'</option>').join('')).replace('<!-- unique-visits -->',visits)
          .replace('<!-- owner-points -->',wallet ? '∞ נקודות' : 'לא זמינה כרגע')
          .replace('<!-- points-result -->',message)
          .replace('<!-- grant-open -->',message ? 'open' : '');
        return html(brandPage(dashboard),{'Referrer-Policy':'same-origin',...noIndex});
      }
      if (url.pathname === '/robots.txt') {
        return new Response('User-agent: *\nDisallow: /api/\nSitemap: '+publicUrl+'sitemap.xml\n',
          {headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
      }
      if (url.pathname === '/sitemap.xml') {
        return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+publicUrl+'</loc></url></urlset>',
          {headers:{...headers,'Content-Type':'application/xml; charset=utf-8'}});
      }
      if (url.pathname === '/font-license.txt') {
        return new Response(fontLicense,{headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
      }
if(['/extra.webp','/sheet.webp','/lion.webp','/question.webp','/b.otf'].includes(url.pathname)){
 let raw=url.pathname==='/extra.webp'?extraIcons:url.pathname==='/sheet.webp'?sheet:url.pathname==='/lion.webp'?lion:url.pathname==='/b.otf'?fontData:question;
 return new Response(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),{headers:{...headers,'Content-Type':raw===fontData?'font/otf':'image/webp','Cache-Control':'public,max-age=86400'}})
}
if(url.pathname==='/'||url.pathname==='/different'||/^\/games\/([0-9]|1[0-9]|2[0-7])$/.test(url.pathname))return await portal(request,env,url,ctx,user,ownerAccount);
if(url.pathname==='/object')url.pathname='/';
if (url.pathname === '/favicon.png') {
        return new Response(Uint8Array.from(atob(logoData),char=>char.charCodeAt(0)),
          {headers:{...headers,'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
      }
      if (url.pathname !== '/' && url.pathname !== '/play' && url.pathname !== '/download/tavi-et-hahafetz.html') {
        return new Response('העמוד לא נמצא',{status:404,headers});
      }
      const stored = await env.BUCKET?.get(pageKey);
      const page = stored ? await stored.text() : gamePage;
      if (url.pathname === '/' || url.pathname === '/play') {
        const visiblePage = page.replace(ownerLink,'')
          .replace(/<title[^>]*>[\s\S]*?<\/title>/i,'<title>Valikor</title>')
          .replace(/(<section\b[^>]*\bid=["']home["'][^>]*>[\s\S]*?<\/h1>)/i,
            '$1<p class="site-brand" dir="ltr"><a href="/" style="color:#382077">Valikor</a></p>');
        const metadata = '<meta property="og:site_name" content="Valikor">'+
          '<link rel="canonical" href="'+publicUrl+'object">'+
          '<meta name="google-site-verification" content="4tsPKA4m99_61Sejvt3yILfANs0y_FClzuqS22j4QHs">'+
          '<meta name="google-site-verification" content="vqTpNw8Xq3DP5gZKYr7I56trivlDo5LQJN16VBuP3CI">'+
          '<meta name="google-site-verification" content="tzmxNvK4YjZ9yU-NiUVfVrnafOQueDdpjmceU8F9HIg">'+
          '<meta name="description" content="תביא את החפץ! הוא משחק מצלמה באתר Valikor. מצאו חפצים בבית והראו אותם למצלמה לפני שנגמר הזמן.">';
        const walletId = isOwner(request,env) ? 'owner' : (await localPlayer(request,env))?.id;
        const initialWallet = walletId ? await readAccountWallet(env.BUCKET,walletId).catch(()=>emptyWallet()) : null;
        const branded = addPointShop(addDifficultySelection(brandPage(visiblePage)),initialWallet,walletId === 'owner')
          .replace(/<link rel="icon"[^>]*>/,'<link rel="icon" type="image/png" href="/favicon.png">'+metadata)
          .replaceAll(logoUrl,'/favicon.png');
        const homeWithBalance = walletId === 'owner'
          ? branded.replace(/(<section\b[^>]*\bid=["']home["'][^>]*>[\s\S]*?<\/h1>)/i,
            '$1<p id="owner-home-balance"><strong>∞ אינסוף נקודות</strong></p>')
          : branded;
        const homeWithActions = addFeedback(addMemberLink(homeWithBalance,request,env),await memberName(request,env),walletId === 'owner');
        const withMultiplayer = homeWithActions.replace(/(<div class="home-actions">[\s\S]*?<\/div>)/,
          '$1<a class="download secondary" href="/room" target="_blank" rel="noopener">מולטיפלייר</a>');
        return html(addMaintenanceScreen(withMultiplayer.replace("if (!audioReady || $('mute-music').checked) return;", "return;").replace("</body>" ,'<script defer src="/radio.js"></script><script defer src="/teleport.js"></script><style>'+objectCSS+'</style></body>'),isOwner(request,env),await currentMaintenance(env)),{...(url.pathname === '/play' ? noIndex : {}),...await visitHeaders(request,env,ctx)});
      }
      const download = brandPage(page).replace(/<!-- (owner-link|windows-link) -->[\s\S]*?<!-- \/\1 -->/g,'');
      return html(download,{...noIndex,'Content-Disposition':'attachment; filename="tavi-et-hahafetz.html"'});
    } catch {
      return fail('הפעולה נכשלה. נסה שוב בעוד רגע.',503);
    }
  }
};

async function playlistAPI(request,env,url,owner){
 const bucket=env.BUCKET,key='playlist/index',method=request.method
 if(method!=='GET'&&(!owner||request.headers.get('X-Playlist')!=='1'||request.headers.get('Origin')!==url.origin))return fail('למנהל בלבד',403)
 let obj=await bucket.get(key),list=obj?await obj.json():[]
 // Bind the supplied credits to track IDs once, before any reordering.
 const stamp='credits-20261206'
 if(list.length>=3&&!obj?.customMetadata?.[stamp]){
   const credits=[["God's Plan","Drake"],["Love Me Not","Ravyn Lenae"],["Baby","Justin Bieber"]]
   credits.forEach(([title,artist],n)=>Object.assign(list[n],{title,artist}))
   const updated=await bucket.put(key,JSON.stringify(list),{onlyIf:{etagMatches:obj.etag},customMetadata:{[stamp]:'1'}})
   if(!updated)return playlistAPI(request,env,url,owner)
   obj=updated
 }

 const result=()=>Response.json(owner?list:list.map(({id,title,artist,name})=>({id,title,artist,label:title&&artist?undefined:name})),{headers})
 const id=url.searchParams.get('id')
 if(method==='GET'){
   if(!id)return result()
   const track=list.find(x=>x.id===id)
   if(!track)return fail('לא נמצא',404)
   const range=request.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/)
   const start=range?Number(range[1]):0,end=Math.min(range?.[2]?Number(range[2]):Infinity,track.size-1)
   if(end<start)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+track.size}})
   const blob=await bucket.get('track/'+id,{range:{offset:start,length:end-start+1}})
   if(!blob)return fail('לא נמצא',404)
   return new Response(blob.body,{status:range?206:200,headers:{...headers,'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(end-start+1),...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+track.size}:{})}})
 }
 let added,removed
 if(method==='POST'){
   const name=url.searchParams.get('name')||'',size=Number(request.headers.get('content-length'))
   if(list.length>=50||!size||size>20000000||!/\.mp3$/i.test(name))return fail('עד 50 שירים ועד 20 MB לשיר MP3',400)
   const bytes=new Uint8Array(await request.arrayBuffer())
   if(bytes.length!==size||!(bytes[0]===73&&bytes[1]===68&&bytes[2]===51||bytes[0]===255&&(bytes[1]&224)===224))return fail('קובץ MP3 לא תקין',400)
   added=crypto.randomUUID()
   await bucket.put('track/'+added,bytes)
   list.push({id:added,name:name.slice(0,200),size,order:Math.max(0,...list.map(x=>x.order))+1})
 }else if(method==='PUT'&&id){
   const row=list.find(x=>x.id===id),data=await request.json()
   if(!row||typeof data.title!=='string'||typeof data.artist!=='string')return fail('פרטים לא תקינים',400)
   row.title=data.title.trim().slice(0,120)
   row.artist=data.artist.trim().slice(0,120)
 }else if(method==='PUT'){
   const ids=await request.json()
   if(!Array.isArray(ids)||ids.length!==list.length||list.some(x=>!ids.includes(x.id)))return fail('הרשימה השתנתה. רעננו את הדף',409)
   list.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id))
 }else if(method==='DELETE'&&list.some(x=>x.id===id)){
   list.splice(list.findIndex(x=>x.id===id),1);removed=id
 }else return fail('פעולה לא תקינה',400)
 const saved=await bucket.put(key,JSON.stringify(list),{customMetadata:obj?.customMetadata||{},onlyIf:obj?{etagMatches:obj.etag}:{etagDoesNotMatch:'*'}})
 if(!saved){if(added)await bucket.delete('track/'+added);return fail('נסו שוב אחרי רענון הדף',409)}
 if(removed)await bucket.delete('track/'+removed)
 return result()
}
