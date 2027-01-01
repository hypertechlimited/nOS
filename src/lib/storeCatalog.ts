import type { KernelCapability } from '../types/os';

export type StoreCategory = 'Productivity' | 'Utilities' | 'Games' | 'Developer';

export const STORE_CATEGORIES: readonly StoreCategory[] = [
  'Productivity',
  'Utilities',
  'Games',
  'Developer',
] as const;

export const STORE_CAPABILITY_TAGS: readonly KernelCapability[] = [
  'storage',
  'notify',
  'clipboard',
  'audio',
  'network',
  'location',
  'vfs:read',
  'vfs:write',
] as const;

export interface StoreAppletManifest {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  category: StoreCategory;
  tags: string[];
  capabilities: KernelCapability[];
  developer: string;
  version: string;
  sizeLabel: string;
  accent: string;
  shapeId: string;
  interactiveJs?: boolean;
  htmlContent: string;
}

export interface StoreSearchIndex {
  byId: Map<string, StoreAppletManifest>;
  inverted: Map<string, Set<string>>;
  tokensById: Map<string, string[]>;
}

function wrapHtmlApplet(title: string, bodyHtml: string, scriptJs: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    :root { color-scheme: dark; --bg: #0c1322; --card: rgba(255,255,255,0.05); --border: rgba(255,255,255,0.12); --text: #eef3fb; --muted: #94a3b8; --accent: #6da8ff; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); padding: 18px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 14px; margin-bottom: 12px; }
    input, select, textarea, button { font: inherit; color: inherit; background: rgba(0,0,0,0.28); border: 1px solid rgba(255,255,255,0.16); border-radius: 10px; padding: 7px 10px; }
    button { cursor: pointer; background: var(--accent); color: #06101f; font-weight: 600; border: none; }
    button.ghost { background: rgba(255,255,255,0.08); color: var(--text); border: 1px solid rgba(255,255,255,0.16); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-variant-numeric: tabular-nums; }
    .muted { color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
  ${bodyHtml}
  <script>${scriptJs}</script>
</body>
</html>`;
}

export const STORE_APPLETS: StoreAppletManifest[] = [
  // ── Productivity ──────────────────────────────────────────────────────────
  {
    id: 'applet-kanban',
    slug: 'focus-board',
    name: 'Sprint Board',
    tagline: 'Lightweight local task scratchpad across Todo, Doing & Done',
    category: 'Productivity',
    tags: ['tasks', 'kanban', 'todo', 'checklist', 'planner', 'notes', 'workflow'],
    developer: 'nOS Core Team',
    version: '1.1.0',
    sizeLabel: '2.4 KB',
    accent: '#fbbf24',
    shapeId: 'squircle',
    capabilities: ['storage', 'notify'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Sprint Board',
      `<h2 style="margin:0 0 10px">Sprint Board</h2>
       <form id="f" class="row" style="margin-bottom:12px"><input id="t" placeholder="Add quick task…" style="flex:1" /><button type="submit">Add</button></form>
       <div id="list"></div>`,
      `const items = JSON.parse(localStorage.getItem('nos-applet-kanban') || '[{"text":"Review Maps pins","done":false},{"text":"Check BS Calendar","done":true}]');
       const list = document.getElementById('list');
       function save(){ localStorage.setItem('nos-applet-kanban', JSON.stringify(items)); draw(); }
       function draw(){
         list.innerHTML = '';
         items.forEach((it, idx) => {
           const div = document.createElement('div');
           div.className = 'card row';
           div.style.justifyContent = 'space-between';
           const lbl = document.createElement('span');
           lbl.textContent = (it.done ? '✓ ' : '○ ') + it.text;
           if (it.done) lbl.style.opacity = '0.55';
           const btns = document.createElement('span');
           const b1 = document.createElement('button'); b1.className = 'ghost'; b1.textContent = it.done ? 'Reopen' : 'Done';
           b1.onclick = () => { items[idx].done = !items[idx].done; save(); };
           const b2 = document.createElement('button'); b2.className = 'ghost'; b2.style.marginLeft = '6px'; b2.textContent = '×';
           b2.onclick = () => { items.splice(idx, 1); save(); };
           btns.append(b1, b2); div.append(lbl, btns); list.appendChild(div);
         });
       }
       document.getElementById('f').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('t'); if (t.value.trim()) { items.unshift({text: t.value.trim(), done: false}); t.value = ''; save(); } };
       draw();`
    ),
  },
  {
    id: 'applet-pomodoro',
    slug: 'focus-timer',
    name: 'Focus Pomodoro',
    tagline: 'Deep work sprint cycles with break intervals & session counter',
    category: 'Productivity',
    tags: ['pomodoro', 'timer', 'focus', 'deep work', 'break', 'productivity', 'clock'],
    developer: 'nOS Core Team',
    version: '1.0.3',
    sizeLabel: '2.1 KB',
    accent: '#fb923c',
    shapeId: 'starburst',
    capabilities: ['notify', 'audio', 'storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Focus Pomodoro',
      `<h2 style="margin:0 0 12px">Focus Pomodoro</h2>
       <div class="card" style="text-align:center;padding:24px">
         <div id="mode" class="muted" style="margin-bottom:6px">Work Session</div>
         <div id="clock" class="mono" style="font-size:48px;font-weight:700;letter-spacing:0.04em">25:00</div>
         <div class="row" style="justify-content:center;margin-top:16px">
           <button id="toggle">Start</button>
           <button id="reset" class="ghost">Reset</button>
           <button id="brk" class="ghost">5m Break</button>
         </div>
       </div>
       <div id="stats" class="card mono muted">Completed sessions: 0</div>`,
      `let sec = 1500, running = false, iv = null, done = 0, isBreak = false;
       const clock = document.getElementById('clock'), mode = document.getElementById('mode'), toggle = document.getElementById('toggle'), stats = document.getElementById('stats');
       function render(){
         const m = String(Math.floor(sec/60)).padStart(2,'0'), s = String(sec%60).padStart(2,'0');
         clock.textContent = m + ':' + s;
         mode.textContent = isBreak ? 'Short Break' : 'Work Session';
         toggle.textContent = running ? 'Pause' : 'Start';
         stats.textContent = 'Completed sessions: ' + done;
       }
       function setTimer(nextSec, brk){ clearInterval(iv); iv = null; running = false; sec = nextSec; isBreak = brk; render(); }
       toggle.onclick = () => {
         if (running) { clearInterval(iv); iv = null; running = false; render(); return; }
         running = true;
         iv = setInterval(() => {
           if (sec > 0) { sec--; render(); }
           else { clearInterval(iv); iv = null; running = false; if (!isBreak) done++; setTimer(isBreak ? 1500 : 300, !isBreak); }
         }, 1000);
         render();
       };
       document.getElementById('reset').onclick = () => setTimer(1500, false);
       document.getElementById('brk').onclick = () => setTimer(300, true);
       render();`
    ),
  },
  {
    id: 'applet-scratchpad',
    slug: 'quick-scratchpad',
    name: 'Quick Scratchpad',
    tagline: 'Instant offline memo pad with live word, character & reading-time stats',
    category: 'Productivity',
    tags: ['notes', 'markdown', 'writing', 'word count', 'memo', 'draft', 'editor'],
    developer: 'nOS Community',
    version: '1.0.1',
    sizeLabel: '1.8 KB',
    accent: '#60a5fa',
    shapeId: 'speech',
    capabilities: ['storage', 'clipboard', 'vfs:write'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Quick Scratchpad',
      `<div class="row" style="justify-content:space-between;margin-bottom:10px">
         <h2 style="margin:0">Quick Scratchpad</h2>
         <span id="meta" class="mono muted">0 words · 0 chars</span>
       </div>
       <textarea id="pad" rows="12" style="width:100%;line-height:1.6" placeholder="Start typing notes… Saved automatically to local storage."></textarea>
       <div class="row" style="margin-top:10px">
         <button id="copy" class="ghost">Copy All</button>
         <button id="clear" class="ghost">Clear</button>
       </div>`,
      `const pad = document.getElementById('pad'), meta = document.getElementById('meta');
       pad.value = localStorage.getItem('nos-scratchpad-v1') || '';
       function upd(){
         localStorage.setItem('nos-scratchpad-v1', pad.value);
         const trimmed = pad.value.trim();
         const words = trimmed ? trimmed.split(/\\s+/).length : 0;
         meta.textContent = words + ' words · ' + pad.value.length + ' chars';
       }
       pad.oninput = upd;
       document.getElementById('copy').onclick = () => navigator.clipboard?.writeText(pad.value);
       document.getElementById('clear').onclick = () => { pad.value = ''; upd(); };
       upd();`
    ),
  },

  // ── Utilities ─────────────────────────────────────────────────────────────
  {
    id: 'applet-unit-lab',
    slug: 'unit-converter',
    name: 'Unit & Scale Lab',
    tagline: 'Instant conversions for distance, mass, storage & temperature',
    category: 'Utilities',
    tags: ['converter', 'units', 'metric', 'imperial', 'temperature', 'length', 'bytes', 'calculator'],
    developer: 'nOS Core Team',
    version: '1.2.0',
    sizeLabel: '2.4 KB',
    accent: '#38bdf8',
    shapeId: 'compass',
    capabilities: ['storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Unit & Scale Lab',
      `<h2 style="margin:0 0 12px">Unit & Scale Lab</h2>
       <div class="card row">
         <input id="val" type="number" value="1" step="any" style="width:120px" />
         <select id="cat"><option value="len">Length (m / km / mi)</option><option value="data">Data (MB / GB / GiB)</option><option value="temp">Temperature (C / F / K)</option></select>
       </div>
       <div id="out" class="card mono"></div>`,
      `const val = document.getElementById('val');
       const cat = document.getElementById('cat');
       const out = document.getElementById('out');
       function render(){
         const v = parseFloat(val.value) || 0;
         if (cat.value === 'len') {
           out.textContent = v + ' km = ' + (v*1000).toFixed(1) + ' m · ' + (v*0.621371).toFixed(4) + ' mi · ' + (v*3280.84).toFixed(1) + ' ft';
         } else if (cat.value === 'data') {
           out.textContent = v + ' GB = ' + (v*1000).toFixed(0) + ' MB · ' + (v*0.93132).toFixed(3) + ' GiB · ' + (v*8).toFixed(2) + ' Gbps*s';
         } else {
           out.textContent = v + ' °C = ' + ((v*9/5)+32).toFixed(2) + ' °F · ' + (v+273.15).toFixed(2) + ' K';
         }
       }
       val.oninput = render; cat.onchange = render; render();`
    ),
  },
  {
    id: 'applet-base64-kit',
    slug: 'base64-toolkit',
    name: 'Base64 & URL Codec',
    tagline: 'Encode and decode Base64, UTF-8 text, and URL-safe strings offline',
    category: 'Utilities',
    tags: ['base64', 'encode', 'decode', 'url', 'utf8', 'codec', 'hash', 'security'],
    developer: 'nOS Community',
    version: '1.0.2',
    sizeLabel: '2.0 KB',
    accent: '#2dd4bf',
    shapeId: 'shield',
    capabilities: ['clipboard'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Base64 & URL Codec',
      `<h2 style="margin:0 0 10px">Base64 & URL Codec</h2>
       <textarea id="in" rows="4" style="width:100%;margin-bottom:8px" class="mono" placeholder="Input text…">nOS 2.0 Web OS</textarea>
       <div class="row" style="margin-bottom:8px">
         <button id="enc64">Base64 Encode</button>
         <button id="dec64" class="ghost">Base64 Decode</button>
         <button id="encUrl" class="ghost">URL Encode</button>
         <button id="decUrl" class="ghost">URL Decode</button>
       </div>
       <textarea id="out" rows="4" style="width:100%" class="mono" readonly placeholder="Output…"></textarea>`,
      `const inp = document.getElementById('in'), out = document.getElementById('out');
       document.getElementById('enc64').onclick = () => { try { out.value = btoa(unescape(encodeURIComponent(inp.value))); } catch(e){ out.value = e.message; } };
       document.getElementById('dec64').onclick = () => { try { out.value = decodeURIComponent(escape(atob(inp.value.trim()))); } catch(e){ out.value = 'Invalid Base64: ' + e.message; } };
       document.getElementById('encUrl').onclick = () => { out.value = encodeURIComponent(inp.value); };
       document.getElementById('decUrl').onclick = () => { try { out.value = decodeURIComponent(inp.value); } catch(e){ out.value = 'Invalid URL encoding'; } };`
    ),
  },
  {
    id: 'applet-password-lab',
    slug: 'password-studio',
    name: 'Key & Password Studio',
    tagline: 'Cryptographic password generator using Web Crypto API with entropy meter',
    category: 'Utilities',
    tags: ['password', 'crypto', 'security', 'generator', 'entropy', 'random', 'key'],
    developer: 'nOS Core Team',
    version: '1.1.0',
    sizeLabel: '2.2 KB',
    accent: '#818cf8',
    shapeId: 'octagon',
    capabilities: ['clipboard'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Key & Password Studio',
      `<h2 style="margin:0 0 12px">Key & Password Studio</h2>
       <div class="card row">
         <input id="out" class="mono" style="flex:1;font-size:14px" readonly />
         <button id="gen">Generate</button>
         <button id="copy" class="ghost">Copy</button>
       </div>
       <div class="card row">
         <label>Length: <span id="lenLbl" class="mono">20</span></label>
         <input id="len" type="range" min="10" max="48" value="20" style="flex:1" />
         <label><input id="sym" type="checkbox" checked /> Symbols</label>
       </div>
       <div id="ent" class="muted mono"></div>`,
      `const out = document.getElementById('out'), len = document.getElementById('len'), lenLbl = document.getElementById('lenLbl'), sym = document.getElementById('sym'), ent = document.getElementById('ent');
       function gen(){
         const n = Number(len.value); lenLbl.textContent = String(n);
         const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + (sym.checked ? '!@#$%^&*()-_=+[]{}' : '');
         const arr = new Uint32Array(n); crypto.getRandomValues(arr);
         let pw = ''; for (let i = 0; i < n; i++) pw += chars[arr[i] % chars.length];
         out.value = pw;
         ent.textContent = 'Estimated entropy: ' + (n * Math.log2(chars.length)).toFixed(1) + ' bits';
       }
       document.getElementById('gen').onclick = gen; len.oninput = gen; sym.onchange = gen;
       document.getElementById('copy').onclick = () => navigator.clipboard?.writeText(out.value);
       gen();`
    ),
  },

  // ── Games ─────────────────────────────────────────────────────────────────
  {
    id: 'applet-2048',
    slug: 'grid-2048',
    name: 'Grid 2048',
    tagline: 'Slide and merge numbered tiles with keyboard arrows or touch controls',
    category: 'Games',
    tags: ['game', 'puzzle', '2048', 'numbers', 'arcade', 'offline', 'keyboard', 'board'],
    developer: 'nOS Arcade',
    version: '1.0.0',
    sizeLabel: '3.6 KB',
    accent: '#f59e0b',
    shapeId: 'diamond',
    capabilities: ['storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Grid 2048',
      `<div class="row" style="justify-content:space-between;margin-bottom:12px">
         <h2 style="margin:0">Grid 2048</h2>
         <div class="row">
           <span id="score" class="mono muted">Score: 0</span>
           <button id="restart" class="ghost">New Game</button>
         </div>
       </div>
       <div id="grid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;max-width:300px;margin:0 auto 14px;background:rgba(255,255,255,0.04);padding:8px;border-radius:14px"></div>
       <div class="row" style="justify-content:center">
         <button class="ghost" onclick="move('left')">←</button>
         <button class="ghost" onclick="move('up')">↑</button>
         <button class="ghost" onclick="move('down')">↓</button>
         <button class="ghost" onclick="move('right')">→</button>
       </div>`,
      `let board = [], score = 0;
       const colors = {0:'#162033',2:'#1e293b',4:'#334155',8:'#b45309',16:'#c2410c',32:'#dc2626',64:'#be123c',128:'#a16207',256:'#65a30d',512:'#0284c7',1024:'#4f46e5',2048:'#7c3aed'};
       function spawn(){
         const empty = []; for(let i=0;i<16;i++) if(!board[i]) empty.push(i);
         if(empty.length) board[empty[Math.floor(Math.random()*empty.length)]] = Math.random()<0.9?2:4;
       }
       function slide(row){
         const vals = row.filter(Boolean), out = [];
         for(let i=0;i<vals.length;i++){
           if(vals[i]===vals[i+1]){ out.push(vals[i]*2); score+=vals[i]*2; i++; }
           else out.push(vals[i]);
         }
         while(out.length<4) out.push(0);
         return out;
       }
       function move(dir){
         const prev = board.join(',');
         for(let r=0;r<4;r++){
           let line = [0,1,2,3].map(c => dir==='left'||dir==='right' ? board[r*4+c] : board[c*4+r]);
           if(dir==='right'||dir==='down') line.reverse();
           let next = slide(line);
           if(dir==='right'||dir==='down') next.reverse();
           for(let c=0;c<4;c++){
             if(dir==='left'||dir==='right') board[r*4+c] = next[c];
             else board[c*4+r] = next[c];
           }
         }
         if(board.join(',')!==prev) spawn();
         render();
       }
       function render(){
         document.getElementById('score').textContent = 'Score: ' + score;
         const g = document.getElementById('grid'); g.innerHTML = '';
         board.forEach(v => {
           const d = document.createElement('div');
           d.className = 'mono';
           d.style.cssText = 'height:62px;display:grid;place-items:center;border-radius:10px;font-weight:700;font-size:18px;background:' + (colors[v]||'#7c3aed');
           d.textContent = v ? String(v) : '';
           g.appendChild(d);
         });
       }
       function init(){ board = Array(16).fill(0); score = 0; spawn(); spawn(); render(); }
       document.getElementById('restart').onclick = init;
       window.addEventListener('keydown', e => {
         if(e.key==='ArrowLeft') { e.preventDefault(); move('left'); }
         if(e.key==='ArrowRight') { e.preventDefault(); move('right'); }
         if(e.key==='ArrowUp') { e.preventDefault(); move('up'); }
         if(e.key==='ArrowDown') { e.preventDefault(); move('down'); }
       });
       init();`
    ),
  },
  {
    id: 'applet-memory-matrix',
    slug: 'memory-matrix',
    name: 'Memory Matrix',
    tagline: 'Match geometric tile pairs in the fewest moves to sharpen recall',
    category: 'Games',
    tags: ['game', 'memory', 'puzzle', 'cards', 'matching', 'brain', 'casual', 'offline'],
    developer: 'nOS Arcade',
    version: '1.0.1',
    sizeLabel: '2.9 KB',
    accent: '#ec4899',
    shapeId: 'hexagon',
    capabilities: ['storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Memory Matrix',
      `<div class="row" style="justify-content:space-between;margin-bottom:12px">
         <h2 style="margin:0">Memory Matrix</h2>
         <div class="row">
           <span id="meta" class="mono muted">Moves: 0 · Pairs: 0/8</span>
           <button id="reset" class="ghost">Shuffle</button>
         </div>
       </div>
       <div id="board" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;max-width:320px;margin:0 auto"></div>`,
      `const glyphs = ['◆','●','▲','■','★','⬡','✦','◈'];
       let deck = [], open = [], matched = new Set(), moves = 0, locked = false;
       function shuffle(){
         deck = [...glyphs, ...glyphs].sort(() => Math.random()-0.5);
         open = []; matched.clear(); moves = 0; locked = false; render();
       }
       function render(){
         document.getElementById('meta').textContent = 'Moves: ' + moves + ' · Pairs: ' + (matched.size/2) + '/8';
         const b = document.getElementById('board'); b.innerHTML = '';
         deck.forEach((sym, i) => {
           const shown = open.includes(i) || matched.has(i);
           const btn = document.createElement('button');
           btn.className = shown ? '' : 'ghost';
           btn.style.cssText = 'height:66px;font-size:24px;border-radius:12px;transition:transform 140ms ease;' + (matched.has(i)?'opacity:0.6;background:#10b981;color:#052e16;':'');
           btn.textContent = shown ? sym : '?';
           btn.onclick = () => {
             if (locked || shown || open.includes(i)) return;
             open.push(i); render();
             if (open.length === 2) {
               moves++;
               const [a, c] = open;
               if (deck[a] === deck[c]) { matched.add(a); matched.add(c); open = []; render(); }
               else { locked = true; setTimeout(() => { open = []; locked = false; render(); }, 650); }
             }
           };
           b.appendChild(btn);
         });
       }
       document.getElementById('reset').onclick = shuffle;
       shuffle();`
    ),
  },
  {
    id: 'applet-orbit-drift',
    slug: 'orbit-snake',
    name: 'Orbit Snake',
    tagline: 'Minimal low-power 60fps canvas arcade snake with speed tiers & best score',
    category: 'Games',
    tags: ['game', 'snake', 'arcade', 'canvas', 'retro', 'reflex', 'high score', 'offline'],
    developer: 'nOS Arcade',
    version: '1.0.0',
    sizeLabel: '3.1 KB',
    accent: '#34d399',
    shapeId: 'wave',
    capabilities: ['storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Orbit Snake',
      `<div class="row" style="justify-content:space-between;margin-bottom:10px">
         <h2 style="margin:0">Orbit Snake</h2>
         <div class="row">
           <span id="hud" class="mono muted">Score: 0 · Best: 0</span>
           <button id="start">Play</button>
         </div>
       </div>
       <canvas id="c" width="320" height="320" style="display:block;margin:0 auto;border-radius:14px;border:1px solid rgba(255,255,255,0.14);background:#070d18"></canvas>
       <p class="muted" style="text-align:center;margin-top:8px">Use Arrow Keys or WASD to steer.</p>`,
      `const c = document.getElementById('c'), ctx = c.getContext('2d'), hud = document.getElementById('hud');
       const N = 16, S = 20;
       let snake = [{x:8,y:8}], dir = {x:1,y:0}, food = {x:12,y:8}, score = 0, best = Number(localStorage.getItem('nos-snake-best')||0), timer = null;
       function spawnFood(){
         do { food = {x:Math.floor(Math.random()*N), y:Math.floor(Math.random()*N)}; }
         while(snake.some(s => s.x===food.x && s.y===food.y));
       }
       function draw(){
         ctx.fillStyle='#070d18'; ctx.fillRect(0,0,c.width,c.height);
         ctx.fillStyle='#fbbf24'; ctx.beginPath(); ctx.arc(food.x*S+S/2, food.y*S+S/2, S*0.36, 0, Math.PI*2); ctx.fill();
         snake.forEach((p,i) => { ctx.fillStyle = i===0 ? '#34d399' : '#0ea5e9'; ctx.fillRect(p.x*S+2, p.y*S+2, S-4, S-4); });
         hud.textContent = 'Score: ' + score + ' · Best: ' + best;
       }
       function step(){
         const head = {x:(snake[0].x+dir.x+N)%N, y:(snake[0].y+dir.y+N)%N};
         if(snake.some(s => s.x===head.x && s.y===head.y)){ clearInterval(timer); timer=null; return; }
         snake.unshift(head);
         if(head.x===food.x && head.y===food.y){ score++; if(score>best){ best=score; localStorage.setItem('nos-snake-best', String(best)); } spawnFood(); }
         else snake.pop();
         draw();
       }
       function start(){ clearInterval(timer); snake=[{x:8,y:8}]; dir={x:1,y:0}; score=0; spawnFood(); draw(); timer=setInterval(step, 130); }
       document.getElementById('start').onclick = start;
       window.addEventListener('keydown', e => {
         const map = {ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};
         const next = map[e.key]; if(!next) return;
         e.preventDefault(); if(next[0]!==-dir.x || next[1]!==-dir.y) dir={x:next[0],y:next[1]};
       });
       draw();`
    ),
  },

  // ── Developer ─────────────────────────────────────────────────────────────
  {
    id: 'applet-json-lens',
    slug: 'json-inspector',
    name: 'JSON Lens',
    tagline: 'Validate, pretty-print, minify & inspect nested JSON trees',
    category: 'Developer',
    tags: ['json', 'formatter', 'validator', 'api', 'developer', 'minify', 'parser'],
    developer: 'nOS Core Team',
    version: '1.1.0',
    sizeLabel: '2.1 KB',
    accent: '#34d399',
    shapeId: 'hexagon',
    capabilities: ['clipboard', 'vfs:read'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'JSON Lens',
      `<h2 style="margin:0 0 10px">JSON Lens</h2>
       <div class="row" style="margin-bottom:10px">
         <button onclick="fmt(2)">Format 2-space</button>
         <button class="ghost" onclick="fmt(0)">Minify</button>
         <span id="meta" class="muted mono"></span>
       </div>
       <textarea id="src" rows="12" style="width:100%" class="mono">{"os":"nOS","version":"2.0","features":["Browser","Store","Kernel"]}</textarea>`,
      `const src = document.getElementById('src');
       const meta = document.getElementById('meta');
       function fmt(spaces){
         try {
           const obj = JSON.parse(src.value);
           src.value = spaces ? JSON.stringify(obj, null, spaces) : JSON.stringify(obj);
           const keys = Array.isArray(obj) ? obj.length + ' items' : Object.keys(obj || {}).length + ' top keys';
           meta.textContent = 'Valid JSON · ' + keys;
         } catch (e) { meta.textContent = 'Error: ' + e.message; }
       }
       fmt(2);`
    ),
  },
  {
    id: 'applet-contrast-studio',
    slug: 'contrast-studio',
    name: 'Color & Contrast Lab',
    tagline: 'Live WCAG AA/AAA foreground-background contrast checker',
    category: 'Developer',
    tags: ['wcag', 'accessibility', 'color', 'contrast', 'a11y', 'design', 'css'],
    developer: 'nOS Core Team',
    version: '1.0.4',
    sizeLabel: '2.3 KB',
    accent: '#f472b6',
    shapeId: 'diamond',
    capabilities: ['clipboard'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Color & Contrast Lab',
      `<h2 style="margin:0 0 10px">Color & Contrast Lab</h2>
       <div class="card row">
         <label>FG <input id="fg" type="color" value="#eef3fb" /></label>
         <label>BG <input id="bg" type="color" value="#0c1526" /></label>
         <span id="ratio" class="mono"></span>
       </div>
       <div id="preview" class="card" style="font-size:16px;font-weight:600">The quick brown fox jumps over the lazy dog · 123456</div>`,
      `const fg = document.getElementById('fg'), bg = document.getElementById('bg'), ratio = document.getElementById('ratio'), prev = document.getElementById('preview');
       function lum(hex){
         const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255).map(c => c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4));
         return 0.2126*rgb[0] + 0.7152*rgb[1] + 0.0722*rgb[2];
       }
       function upd(){
         const l1 = lum(fg.value), l2 = lum(bg.value);
         const cr = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
         prev.style.color = fg.value; prev.style.background = bg.value;
         const grade = cr >= 7 ? 'AAA Pass' : cr >= 4.5 ? 'AA Pass' : cr >= 3 ? 'AA Large' : 'Low Contrast';
         ratio.textContent = cr.toFixed(2) + ':1 · ' + grade;
       }
       fg.oninput = upd; bg.oninput = upd; upd();`
    ),
  },
  {
    id: 'applet-regex-lab',
    slug: 'regex-playground',
    name: 'Regex Playground',
    tagline: 'Test regular expressions, flags & match groups interactively',
    category: 'Developer',
    tags: ['regex', 'regexp', 'pattern', 'match', 'developer', 'string', 'text'],
    developer: 'nOS Community',
    version: '1.0.2',
    sizeLabel: '1.9 KB',
    accent: '#a78bfa',
    shapeId: 'bolt',
    capabilities: ['clipboard'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Regex Playground',
      `<h2 style="margin:0 0 10px">Regex Playground</h2>
       <div class="row" style="margin-bottom:10px">
         <input id="pat" value="\\\\b([A-Z][a-z]+)\\\\b" style="flex:1" class="mono" />
         <input id="flg" value="g" style="width:64px" class="mono" />
       </div>
       <textarea id="txt" rows="5" style="width:100%">Hello Kathmandu, Tokyo, and New York inside nOS.</textarea>
       <div id="res" class="card mono" style="margin-top:10px"></div>`,
      `const pat = document.getElementById('pat'), flg = document.getElementById('flg'), txt = document.getElementById('txt'), res = document.getElementById('res');
       function run(){
         try {
           const re = new RegExp(pat.value, flg.value);
           const matches = [...txt.value.matchAll(re.global ? re : new RegExp(pat.value, flg.value + 'g'))];
           res.textContent = matches.length + ' match(es): ' + matches.map(m => m[0]).join(', ');
         } catch (e) { res.textContent = 'Invalid regex: ' + e.message; }
       }
       pat.oninput = run; flg.oninput = run; txt.oninput = run; run();`
    ),
  },
  {
    id: 'applet-net-probe',
    slug: 'net-probe',
    name: 'NetProbe Inspector',
    tagline: 'Inspect HTTP response headers, latency, and CORS policy safely',
    category: 'Developer',
    tags: ['http', 'fetch', 'headers', 'cors', 'latency', 'network', 'probe', 'rest'],
    developer: 'nOS Core Team',
    version: '1.0.0',
    sizeLabel: '2.2 KB',
    accent: '#38bdf8',
    shapeId: 'compass',
    capabilities: ['network', 'clipboard'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'NetProbe Inspector',
      `<h2 style="margin:0 0 10px">NetProbe Inspector</h2>
       <form id="f" class="row" style="margin-bottom:10px">
         <input id="u" value="https://api.github.com/zen" style="flex:1" class="mono" />
         <button type="submit">Probe</button>
       </form>
       <pre id="out" class="card mono" style="white-space:pre-wrap;min-height:110px">Ready to inspect HEAD/GET headers.</pre>`,
      `const u = document.getElementById('u'), out = document.getElementById('out');
       document.getElementById('f').onsubmit = async (e) => {
         e.preventDefault();
         const t0 = performance.now();
         out.textContent = 'Probing...';
         try {
           const res = await fetch(u.value.trim(), { method: 'GET' });
           const ms = (performance.now() - t0).toFixed(1);
           const body = (await res.text()).slice(0, 320);
           out.textContent = res.status + ' ' + res.statusText + ' (' + ms + ' ms)\\n' + body;
         } catch (err) {
           out.textContent = 'Request blocked or unreachable: ' + err.message;
         }
       };`
    ),
  },
  {
    id: 'applet-meridian-geo',
    slug: 'meridian-compass',
    name: 'Meridian Geo & Solar',
    tagline: 'Convert local GPS coordinates, DMS notation & solar noon offset',
    category: 'Utilities',
    tags: ['gps', 'coordinates', 'latitude', 'longitude', 'solar', 'meridian', 'geography'],
    developer: 'nOS Community',
    version: '1.0.0',
    sizeLabel: '2.1 KB',
    accent: '#22d3ee',
    shapeId: 'circle',
    capabilities: ['location', 'storage'],
    interactiveJs: true,
    htmlContent: wrapHtmlApplet(
      'Meridian Geo & Solar',
      `<h2 style="margin:0 0 10px">Meridian Geo & Solar</h2>
       <div class="card row">
         <button id="loc">Use Device GPS</button>
         <span id="status" class="muted">Kathmandu baseline loaded</span>
       </div>
       <div id="geo" class="card mono"></div>`,
      `const geo = document.getElementById('geo'), st = document.getElementById('status');
       function show(lat, lon){
         const dms = (v, pos, neg) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a-d)*60), s = (((a-d)*60-m)*60).toFixed(1); return d+'°'+m+"'"+s+'" '+(v>=0?pos:neg); };
         const offsetMin = Math.round(lon * 4);
         geo.textContent = 'Decimal: ' + lat.toFixed(5) + ', ' + lon.toFixed(5) + '\\nDMS: ' + dms(lat,'N','S') + ' · ' + dms(lon,'E','W') + '\\nSolar offset from UTC: ' + (offsetMin>=0?'+':'') + offsetMin + ' min';
       }
       document.getElementById('loc').onclick = () => {
         if(!navigator.geolocation){ st.textContent='Geolocation unavailable'; return; }
         st.textContent='Locating...';
         navigator.geolocation.getCurrentPosition(p => { st.textContent='Live fix acquired'; show(p.coords.latitude, p.coords.longitude); }, e => { st.textContent=e.message; });
       };
       show(27.7172, 85.3240);`
    ),
  },
];

// ── Search Indexing Engine ─────────────────────────────────────────────────

export function tokenizeStoreText(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

/**
 * Builds an inverted token index over applet metadata for instant, zero-dependency
 * prefix & multi-term search with field-weighted relevance scoring.
 */
export function buildAppletSearchIndex(items: StoreAppletManifest[]): StoreSearchIndex {
  const byId = new Map<string, StoreAppletManifest>();
  const inverted = new Map<string, Set<string>>();
  const tokensById = new Map<string, string[]>();

  for (const item of items) {
    byId.set(item.id, item);
    const allTokens = new Set<string>([
      ...tokenizeStoreText(item.name),
      ...tokenizeStoreText(item.slug),
      ...tokenizeStoreText(item.tagline),
      ...tokenizeStoreText(item.category),
      ...tokenizeStoreText(item.developer),
      ...item.tags.flatMap((t) => tokenizeStoreText(t)),
      ...item.capabilities.flatMap((c) => tokenizeStoreText(c)),
    ]);
    const list = Array.from(allTokens);
    tokensById.set(item.id, list);

    for (const tok of list) {
      let posting = inverted.get(tok);
      if (!posting) {
        posting = new Set<string>();
        inverted.set(tok, posting);
      }
      posting.add(item.id);
    }
  }

  return { byId, inverted, tokensById };
}

export function getStoreCategoryCounts(
  items: StoreAppletManifest[]
): Record<'All' | StoreCategory, number> {
  const counts: Record<'All' | StoreCategory, number> = {
    All: items.length,
    Productivity: 0,
    Utilities: 0,
    Games: 0,
    Developer: 0,
  };
  for (const item of items) {
    counts[item.category] = (counts[item.category] || 0) + 1;
  }
  return counts;
}

export function getStoreCapabilityCounts(
  items: StoreAppletManifest[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cap of STORE_CAPABILITY_TAGS) {
    counts[cap] = 0;
  }
  for (const item of items) {
    for (const cap of item.capabilities) {
      counts[cap] = (counts[cap] || 0) + 1;
    }
  }
  return counts;
}

function matchesCapabilities(
  item: StoreAppletManifest,
  selectedCaps?: KernelCapability[]
): boolean {
  if (!selectedCaps || selectedCaps.length === 0) return true;
  return selectedCaps.every((cap) => item.capabilities.includes(cap));
}

export function searchAndFilterApplets(
  index: StoreSearchIndex,
  options: {
    category: 'All' | StoreCategory;
    query: string;
    capabilities?: KernelCapability[];
  }
): StoreAppletManifest[] {
  const { category, query, capabilities } = options;
  const queryTerms = tokenizeStoreText(query);

  // Fast path: no search terms, return category + capability slice in catalog order
  if (queryTerms.length === 0) {
    const out: StoreAppletManifest[] = [];
    for (const item of index.byId.values()) {
      if ((category === 'All' || item.category === category) && matchesCapabilities(item, capabilities)) {
        out.push(item);
      }
    }
    return out;
  }

  // Gather candidate IDs matching EVERY query term (exact token or prefix match)
  const allTokens = Array.from(index.inverted.keys());
  const scored = new Map<string, number>();

  for (const item of index.byId.values()) {
    if (category !== 'All' && item.category !== category) continue;
    if (!matchesCapabilities(item, capabilities)) continue;

    const nameLower = item.name.toLowerCase();
    const tagLower = item.tags.map((t) => t.toLowerCase());
    const catLower = item.category.toLowerCase();
    const taglineLower = item.tagline.toLowerCase();
    const devLower = item.developer.toLowerCase();
    const docTokens = index.tokensById.get(item.id) || [];

    let totalScore = 0;
    let allMatched = true;

    for (const term of queryTerms) {
      let termScore = 0;
      const exactPosting = index.inverted.get(term);
      const exactHit = Boolean(exactPosting?.has(item.id));
      const prefixHit = exactHit || docTokens.some((tok) => tok.startsWith(term));

      if (!prefixHit && !allTokens.some((tok) => tok.startsWith(term) && index.inverted.get(tok)?.has(item.id))) {
        allMatched = false;
        break;
      }

      if (nameLower === term) termScore += 100;
      else if (nameLower.startsWith(term)) termScore += 60;
      else if (nameLower.includes(term)) termScore += 45;

      if (tagLower.some((t) => t === term)) termScore += 35;
      else if (tagLower.some((t) => t.startsWith(term) || t.includes(term))) termScore += 22;

      if (catLower.includes(term)) termScore += 18;
      if (taglineLower.includes(term)) termScore += 12;
      if (devLower.includes(term)) termScore += 8;
      if (termScore === 0 && exactHit) termScore += 10;
      if (termScore === 0 && prefixHit) termScore += 6;

      totalScore += termScore;
    }

    if (allMatched) {
      scored.set(item.id, totalScore);
    }
  }

  return Array.from(scored.entries())
    .sort((a, b) => b[1] - a[1] || index.byId.get(a[0])!.name.localeCompare(index.byId.get(b[0])!.name))
    .map(([id]) => index.byId.get(id)!);
}

// ── User Reviews & Rating Filter Helpers ───────────────────────────────────

export interface StoreAppletReview {
  id: string;
  appletId: string;
  author: string;
  rating: number; // integer 1..5
  comment?: string;
  updatedAt: string;
}

export interface StoreAppletRatingSummary {
  average: number;
  count: number;
  latestComment?: string;
}

export type StoreRatingSortMode =
  | 'default'
  | 'rating-desc'
  | 'rating-asc'
  | 'most-reviewed'
  | 'min-4'
  | 'min-3'
  | 'unrated';

export function isValidStoreReview(value: unknown): value is StoreAppletReview {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<StoreAppletReview>;
  return (
    typeof r.id === 'string' &&
    typeof r.appletId === 'string' &&
    typeof r.author === 'string' &&
    typeof r.rating === 'number' &&
    Number.isFinite(r.rating) &&
    r.rating >= 1 &&
    r.rating <= 5 &&
    typeof r.updatedAt === 'string'
  );
}

export function computeAppletRatingMap(
  reviews: readonly StoreAppletReview[]
): Record<string, StoreAppletRatingSummary> {
  const buckets = new Map<string, { sum: number; count: number; latestTs: number; latestComment?: string }>();
  for (const rev of reviews) {
    const rating = Math.max(1, Math.min(5, Math.round(rev.rating)));
    const ts = Date.parse(rev.updatedAt) || 0;
    const prev = buckets.get(rev.appletId) || { sum: 0, count: 0, latestTs: -1 };
    prev.sum += rating;
    prev.count += 1;
    if (rev.comment?.trim() && ts >= prev.latestTs) {
      prev.latestTs = ts;
      prev.latestComment = rev.comment.trim();
    }
    buckets.set(rev.appletId, prev);
  }
  const out: Record<string, StoreAppletRatingSummary> = {};
  for (const [id, b] of buckets.entries()) {
    out[id] = {
      average: Number((b.sum / b.count).toFixed(2)),
      count: b.count,
      latestComment: b.latestComment,
    };
  }
  return out;
}

export function filterAndSortAppletsByRating(
  items: readonly StoreAppletManifest[],
  ratingMap: Record<string, StoreAppletRatingSummary>,
  mode: StoreRatingSortMode
): StoreAppletManifest[] {
  if (mode === 'default') return [...items];

  const getAvg = (id: string) => ratingMap[id]?.average ?? null;
  const getCount = (id: string) => ratingMap[id]?.count ?? 0;

  if (mode === 'min-4') {
    return items
      .filter((item) => {
        const avg = getAvg(item.id);
        return avg !== null && avg >= 4;
      })
      .sort((a, b) => (getAvg(b.id) ?? 0) - (getAvg(a.id) ?? 0) || getCount(b.id) - getCount(a.id));
  }

  if (mode === 'min-3') {
    return items
      .filter((item) => {
        const avg = getAvg(item.id);
        return avg !== null && avg >= 3;
      })
      .sort((a, b) => (getAvg(b.id) ?? 0) - (getAvg(a.id) ?? 0) || getCount(b.id) - getCount(a.id));
  }

  if (mode === 'unrated') {
    return items.filter((item) => getCount(item.id) === 0);
  }

  const copy = [...items];
  if (mode === 'rating-desc') {
    copy.sort((a, b) => {
      const avgA = getAvg(a.id);
      const avgB = getAvg(b.id);
      if (avgA === null && avgB === null) return 0;
      if (avgA === null) return 1;
      if (avgB === null) return -1;
      return avgB - avgA || getCount(b.id) - getCount(a.id) || a.name.localeCompare(b.name);
    });
    return copy;
  }

  if (mode === 'rating-asc') {
    copy.sort((a, b) => {
      const avgA = getAvg(a.id);
      const avgB = getAvg(b.id);
      if (avgA === null && avgB === null) return 0;
      if (avgA === null) return 1;
      if (avgB === null) return -1;
      return avgA - avgB || getCount(b.id) - getCount(a.id) || a.name.localeCompare(b.name);
    });
    return copy;
  }

  // 'most-reviewed'
  copy.sort((a, b) => {
    const cDiff = getCount(b.id) - getCount(a.id);
    if (cDiff !== 0) return cDiff;
    const avgDiff = (getAvg(b.id) ?? 0) - (getAvg(a.id) ?? 0);
    if (avgDiff !== 0) return avgDiff;
    return a.name.localeCompare(b.name);
  });
  return copy;
}

