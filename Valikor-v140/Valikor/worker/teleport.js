// Valikor random game + room teleport UI. Loaded on the home page, every
// game page, the object game and its multiplayer rooms. Rooms are private
// unless the host picks "לאפשר שיכנסו לי למשחק" when opening the room;
// teleporting only ever lands in rooms whose host allowed it.
(() => {
'use strict';
const path = location.pathname;
const $ = id => document.getElementById(id);
window.__valikorOpen = false;

const style = document.createElement('style');
style.textContent =
 '.valikor-random-btn{font-size:clamp(18px,3vw,24px);padding:14px 26px;margin:14px auto;display:block;cursor:pointer}' +
 '.valikor-teleport-btn{font-size:19px;padding:12px 22px;margin:10px auto;display:block;cursor:pointer}' +
 '.valikor-open-choice{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:8px auto}' +
 '.valikor-open-choice button{cursor:pointer;opacity:.75}' +
 '.valikor-open-choice button[aria-pressed="true"]{opacity:1;background:#d7ff00;color:#191934;outline:3px solid #191934}' +
 '.valikor-teleport-note{font-size:14px;opacity:.85;margin:4px auto;max-width:420px}' +
 '.valikor-teleport-status{min-height:1.4em;margin:6px auto}' +
 '#valikor-random-dialog{border:3px solid #191934;border-radius:20px;padding:22px;background:#fff5df;color:#301649;text-align:center;max-width:min(92vw,420px)}' +
 '#valikor-random-dialog::backdrop{background:#090a20b8}' +
 '#valikor-random-dialog button{display:block;width:100%;margin:10px 0;padding:13px;font-size:19px;cursor:pointer}';
document.head.append(style);

function make(tag, label, parent, fn) {
  const el = document.createElement(tag);
  if (label) el.textContent = label;
  if (parent) parent.append(el);
  if (fn) el.onclick = fn;
  return el;
}

// The host's choice, shown where a room is opened. Default: private.
function openChoice(parent) {
  make('p', 'כשפותחים חדר, מי יכול להיכנס אליו?', parent).className = 'valikor-teleport-note';
  const box = make('div', '', parent);
  box.className = 'valikor-open-choice';
  const allow = make('button', 'לאפשר שיכנסו לי למשחק', box);
  const deny = make('button', 'לא לאפשר שיכנסו לי למשחק', box);
  allow.type = deny.type = 'button';
  const paint = () => {
    allow.setAttribute('aria-pressed', String(window.__valikorOpen));
    deny.setAttribute('aria-pressed', String(!window.__valikorOpen));
  };
  allow.onclick = () => { window.__valikorOpen = true; paint(); };
  deny.onclick = () => { window.__valikorOpen = false; paint(); };
  paint();
  make('p', 'אם מאפשרים, שחקנים יכולים להשתגר לחדר הזה. אם לא, רק מי שיש לו את קוד החדר יכול להיכנס.', parent)
    .className = 'valikor-teleport-note';
  return { allow: () => { window.__valikorOpen = true; paint(); } };
}

async function findRoom(g, exclude) {
  const res = await fetch('/api/teleport', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({g, exclude: exclude || ''})
  });
  if (res.status === 401) { location.replace('/?login'); throw Error('login'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(data.error || 'ההשתגרות נכשלה. נסו שוב.');
  return data;
}

/* ---------- home: random game ---------- */
if (path === '/') {
  const mins = [2,1,1,2,1,2,2,3,3,2,2,2,2,2,2,2,3,3,2,2,2,1,3,1,2,1,1,1];
  const pools = [
    mins.flatMap((min, g) => min === 1 ? ['/games/' + g] : []).concat('/object'),
    mins.flatMap((min, g) => min === 2 ? ['/games/' + g] : []).concat('/room'),
    mins.flatMap((min, g) => min === 3 ? ['/games/' + g] : []).concat('/different')
  ];
  const dialog = make('dialog', '', document.body);
  dialog.id = 'valikor-random-dialog';
  make('h2', 'כמה אנשים?', dialog);
  ['לבד', 'עם שני חברים', 'עם שלושה חברים או יותר'].forEach((label, i) => {
    make('button', label, dialog, () => {
      const pool = pools[i];
      location.href = pool[Math.floor(Math.random() * pool.length)];
    });
  });
  make('button', 'ביטול', dialog, () => dialog.close());
  const button = make('button', '🎲 בחירת משחק אקראי', null, () => dialog.showModal());
  button.className = 'valikor-random-btn';
  const explore = $('explore');
  if (explore) explore.after(button);
  else $('hub')?.prepend(button);
  return;
}

/* ---------- catalog games + מי קיבל שאלה שונה? ---------- */
if (path === '/different' || /^\/games\/\d+$/.test(path)) {
  const entry = $('entry'), nick = $('nick'), keyBox = $('keyBox'), bar = $('bar');
  if (!entry || !nick || !keyBox) return;
  const g = path === '/different' ? null : Number(path.split('/').pop());
  make('hr', '', entry);
  const status = make('p', '', entry);
  status.className = 'valikor-teleport-status';
  status.setAttribute('role', 'status');
  const choice = openChoice(entry);
  const teleportButton = make('button', '🌀 להשתגר לחדר רנדומלי!', entry);
  teleportButton.className = 'valikor-teleport-btn';

  async function teleport(exclude) {
    if (!nick.value.trim()) {
      status.textContent = 'קודם בחרו כינוי למעלה 👆';
      nick.focus();
      return;
    }
    teleportButton.disabled = true;
    status.textContent = 'משתגר… 🌀';
    try {
      const data = await findRoom(g, exclude);
      if (data.e) {
        status.textContent = data.e;
        choice.allow();
        return;
      }
      sessionStorage.setItem('valikor-teleported', data.code);
      keyBox.value = data.code;
      status.textContent = 'השתגרתם לחדר עם ' + data.players + ' שחקנים! 🎉';
      enter('join');
    } catch (e) {
      if (e.message !== 'login') status.textContent = e.message;
    } finally {
      teleportButton.disabled = false;
    }
  }
  teleportButton.onclick = () => teleport('');

  // Switching rooms is offered inside a room you teleported into.
  if (bar) {
    const switchButton = make('button', '🔀 להחליף חדר', bar);
    switchButton.hidden = true;
    setInterval(() => {
      const current = location.hash.slice(1);
      switchButton.hidden = !current || $('room')?.hidden ||
        sessionStorage.getItem('valikor-teleported') !== current;
    }, 600);
    switchButton.onclick = () => {
      const current = location.hash.slice(1);
      sessionStorage.setItem('valikor-switch', JSON.stringify(
        {exclude: current, name: nick.value.trim() || sessionStorage.nick || ''}));
      switchButton.disabled = true;
      act('leave');
      setTimeout(() => {
        if (!$('room')?.hidden) {
          sessionStorage.removeItem('valikor-switch');
          switchButton.disabled = false;
        }
      }, 4000);
    };
  }

  const pending = sessionStorage.getItem('valikor-switch');
  if (pending) {
    sessionStorage.removeItem('valikor-switch');
    try {
      const {exclude, name} = JSON.parse(pending);
      if (name) nick.value = name;
      teleport(exclude);
    } catch {}
  }
  return;
}

/* ---------- תביא את החפץ: solo page links into its rooms ---------- */
if (path === '/object' || path === '/play') {
  const multiplayer = document.querySelector('a[href="/room"]');
  if (!multiplayer) return;
  const button = make('button', '🌀 להשתגר לחדר רנדומלי!', null, () => {
    sessionStorage.setItem('valikor-switch', JSON.stringify({exclude: '', name: ''}));
    location.href = '/room';
  });
  button.className = 'valikor-teleport-btn';
  multiplayer.after(button);
  return;
}

/* ---------- תביא את החפץ: multiplayer rooms ---------- */
if (path === '/room' || /^\/room\/[0-9a-f]{20}$/.test(path)) {
  const lobby = $('lobby'), player = $('player'), match = $('match');
  if (!lobby || !player) return;
  const status = make('p', '', lobby);
  status.className = 'valikor-teleport-status';
  status.setAttribute('role', 'status');
  const choice = openChoice(lobby);
  const teleportButton = make('button', '🌀 להשתגר לחדר רנדומלי!', lobby);
  teleportButton.className = 'valikor-teleport-btn';
  teleportButton.type = 'button';

  async function teleport(exclude) {
    const name = player.value.trim();
    if (!name) {
      status.textContent = 'קודם בחרו כינוי למעלה 👆';
      player.focus();
      return;
    }
    teleportButton.disabled = true;
    status.textContent = 'משתגר… 🌀';
    try {
      const data = await findRoom('object', exclude);
      if (data.e) {
        status.textContent = data.e;
        choice.allow();
        return;
      }
      sessionStorage.setItem('valikor-teleported', data.code);
      code = data.code;
      status.textContent = 'השתגרתם לחדר עם ' + data.players + ' שחקנים! 🎉';
      join(name);
    } catch (e) {
      if (e.message !== 'login') status.textContent = e.message;
    } finally {
      teleportButton.disabled = false;
    }
  }
  teleportButton.onclick = () => teleport('');

  const actions = match?.querySelector('.actions');
  if (actions) {
    const switchButton = make('button', '🔀 להחליף חדר', actions);
    switchButton.type = 'button';
    switchButton.hidden = true;
    setInterval(() => {
      const current = location.pathname.split('/')[2];
      switchButton.hidden = !current || match.hidden ||
        sessionStorage.getItem('valikor-teleported') !== current;
    }, 600);
    switchButton.onclick = async () => {
      const current = location.pathname.split('/')[2];
      sessionStorage.setItem('valikor-switch', JSON.stringify(
        {exclude: current, name: player.value.trim()}));
      switchButton.disabled = true;
      try { await api('leave'); } catch {}
      location.replace('/room');
    };
  }

  const pending = sessionStorage.getItem('valikor-switch');
  if (pending) {
    sessionStorage.removeItem('valikor-switch');
    try {
      const {exclude, name} = JSON.parse(pending);
      if (name) {
        player.value = name;
        teleport(exclude);
      } else {
        status.textContent = 'בחרו כינוי ולחצו על להשתגר לחדר רנדומלי! 🌀';
        player.focus();
      }
    } catch {}
  }
}
})();
