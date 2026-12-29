export type StoreCategory = 'Utilities' | 'Developer' | 'Productivity';

export interface StoreAppletManifest {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  category: StoreCategory;
  version: string;
  sizeLabel: string;
  accent: string;
  shapeId: string;
  htmlContent: string;
}

function wrapHtmlApplet(title: string, bodyHtml: string, scriptJs: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #09101d; color: #eef3fb; padding: 18px; }
    .card { background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; padding: 14px; margin-bottom: 12px; }
    input, select, textarea, button { font: inherit; color: inherit; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.16); border-radius: 10px; padding: 7px 10px; }
    button { cursor: pointer; background: #6da8ff; color: #06101f; font-weight: 600; border: none; }
    button.ghost { background: rgba(255,255,255,0.08); color: #eef3fb; border: 1px solid rgba(255,255,255,0.16); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .mono { font-family: ui-monospace, monospace; }
    .muted { color: #94a3b8; font-size: 12px; }
  </style>
</head>
<body>
  ${bodyHtml}
  <script>${scriptJs}</script>
</body>
</html>`;
}

export const STORE_APPLETS: StoreAppletManifest[] = [
  {
    id: 'applet-unit-lab',
    slug: 'unit-converter',
    name: 'Unit & Scale Lab',
    tagline: 'Instant conversions for distance, mass, storage & temperature',
    category: 'Utilities',
    version: '1.2.0',
    sizeLabel: '2.4 KB',
    accent: '#38bdf8',
    shapeId: 'compass',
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
           out.innerHTML = v + ' km = ' + (v*1000).toFixed(1) + ' m · ' + (v*0.621371).toFixed(4) + ' mi · ' + (v*3280.84).toFixed(1) + ' ft';
         } else if (cat.value === 'data') {
           out.innerHTML = v + ' GB = ' + (v*1000).toFixed(0) + ' MB · ' + (v*0.93132).toFixed(3) + ' GiB · ' + (v*8).toFixed(2) + ' Gbps*s';
         } else {
           out.innerHTML = v + ' °C = ' + ((v*9/5)+32).toFixed(2) + ' °F · ' + (v+273.15).toFixed(2) + ' K';
         }
       }
       val.oninput = render; cat.onchange = render; render();`
    ),
  },
  {
    id: 'applet-json-lens',
    slug: 'json-inspector',
    name: 'JSON Lens',
    tagline: 'Validate, pretty-print, minify & inspect nested JSON trees',
    category: 'Developer',
    version: '1.1.0',
    sizeLabel: '2.1 KB',
    accent: '#34d399',
    shapeId: 'hexagon',
    htmlContent: wrapHtmlApplet(
      'JSON Lens',
      `<h2 style="margin:0 0 10px">JSON Lens</h2>
       <div class="row" style="margin-bottom:10px">
         <button onclick="fmt(2)">Format 2-space</button>
         <button class="ghost" onclick="fmt(0)">Minify</button>
         <span id="meta" class="muted mono"></span>
       </div>
       <textarea id="src" rows="12" style="width:100%" class="mono">{"os":"nOS","version":"2.0","features":["Clock","Maps","Store"]}</textarea>`,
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
    version: '1.0.4',
    sizeLabel: '2.3 KB',
    accent: '#f472b6',
    shapeId: 'diamond',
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
    version: '1.0.2',
    sizeLabel: '1.9 KB',
    accent: '#a78bfa',
    shapeId: 'spark',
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
    id: 'applet-kanban',
    slug: 'focus-board',
    name: 'Sprint Board',
    tagline: 'Lightweight local task scratchpad across Todo, Doing & Done',
    category: 'Productivity',
    version: '1.0.0',
    sizeLabel: '2.2 KB',
    accent: '#fbbf24',
    shapeId: 'rounded-square',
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
];
