import { NOS_SDK_VERSION } from '../../sdk/index';

export interface VirtualProjectFile {
  path: string;
  content: string;
  dirty?: boolean;
  /** Set when opened directly from the real nOS VFS */
  vfsPath?: string;
}

export interface AtomProjectTemplate {
  id: string;
  name: string;
  accent: string;
  description: string;
  files: VirtualProjectFile[];
}

export const ATOM_PROJECT_TEMPLATES: AtomProjectTemplate[] = [
  {
    id: 'soft-notes',
    name: 'Soft Notes PWA',
    accent: '#4f86f7',
    description: 'Persistent note card using nOS.storage & live theme sync',
    files: [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Soft Notes PWA</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <main class="card">
    <h1>Soft Notes PWA</h1>
    <p class="subtitle">Powered by nOS Native SDK v${NOS_SDK_VERSION} — adapts to Light &amp; Dark mode.</p>
    <textarea id="note" placeholder="Write something…"></textarea>
    <div class="row">
      <button id="save">Save to nOS Storage</button>
      <button class="sec" id="kstat">Check Kernel Status</button>
      <button class="sec" id="badge">Set Badge (3)</button>
    </div>
    <pre id="out" class="output"></pre>
  </main>
  <script src="./app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        content: `* {
  box-sizing: border-box;
  font-family: system-ui, -apple-system, sans-serif;
}

body {
  margin: 0;
  padding: 20px;
  min-height: 100vh;
}

.card {
  max-width: 520px;
  margin: 0 auto;
  padding: 18px;
  border-radius: 18px;
  background: var(--nos-surface);
  border: 1px solid var(--nos-border);
}

h1 {
  margin: 0 0 6px;
  font-size: 18px;
}

.subtitle {
  margin: 0 0 12px;
  color: var(--nos-muted);
  font-size: 12px;
}

textarea {
  width: 100%;
  min-height: 150px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--nos-border);
  background: transparent;
  color: var(--nos-text);
  font-size: 13px;
  resize: vertical;
}

.row {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  flex-wrap: wrap;
}

button {
  padding: 8px 14px;
  border-radius: 10px;
  border: 1px solid var(--nos-border);
  background: var(--nos-primary);
  color: #fff;
  font-weight: 600;
  font-size: 12px;
  cursor: pointer;
}

button.sec {
  background: transparent;
  color: var(--nos-text);
}

.output {
  margin-top: 10px;
  font-family: monospace;
  font-size: 11px;
  color: var(--nos-muted);
  white-space: pre-wrap;
}`,
      },
      {
        path: 'app.js',
        content: `const note = document.getElementById('note');
const out = document.getElementById('out');

nOS.storage.get('draft').then((v) => {
  if (v) note.value = v;
}).catch(() => {});

document.getElementById('save').onclick = async () => {
  await nOS.storage.set('draft', note.value);
  await nOS.notify('Note saved via nOS SDK!', 'success');
  out.textContent = 'Saved ' + note.value.length + ' chars.';
};

document.getElementById('kstat').onclick = async () => {
  const status = await nOS.kernel.status();
  out.textContent = JSON.stringify(status, null, 2);
};

document.getElementById('badge').onclick = async () => {
  await nOS.window.setBadge(3);
  out.textContent = 'Window badge updated to 3.';
};`,
      },
      {
        path: 'README.md',
        content: `# Soft Notes PWA

A minimal multi-file nOS app built inside **Dev Studio**.

## Files
- \`index.html\` — entry markup
- \`styles.css\` — theme-aware tokens (\`--nos-surface\`, \`--nos-primary\`)
- \`app.js\` — JSON-RPC 2.0 SDK interactions

Press **Ctrl/Cmd + P** to jump between files or run commands.`,
      },
    ],
  },
  {
    id: 'reactive-todo',
    name: 'Reactive Todo App',
    accent: '#8b5cf6',
    description: 'Clean state-driven checklist inspired by classic Atom web apps',
    files: [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Reactive Todo</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="shell">
    <header>
      <h1>Tasks</h1>
      <span id="count" class="count">0 left</span>
    </header>
    <form id="form">
      <input id="input" type="text" placeholder="Add a task and press Enter…" />
      <button type="submit">Add</button>
    </form>
    <ul id="list"></ul>
    <footer>
      <button type="button" id="clear" class="ghost">Clear Completed</button>
      <button type="button" id="sync" class="ghost">Save to nOS</button>
    </footer>
  </div>
  <script src="./store.js"></script>
  <script src="./app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        content: `* { box-sizing: border-box; font-family: system-ui, sans-serif; }
body { margin: 0; padding: 20px; }
.shell {
  max-width: 480px;
  margin: 0 auto;
  padding: 18px;
  border-radius: 16px;
  background: var(--nos-surface);
  border: 1px solid var(--nos-border);
}
header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 12px; }
h1 { margin: 0; font-size: 18px; }
.count { font-size: 12px; color: var(--nos-muted); font-variant-numeric: tabular-nums; }
form { display: flex; gap: 8px; margin-bottom: 12px; }
input[type="text"] {
  flex: 1; padding: 8px 12px; border-radius: 10px;
  border: 1px solid var(--nos-border); background: transparent; color: var(--nos-text);
}
button {
  padding: 8px 14px; border-radius: 10px; border: 0;
  background: var(--nos-primary); color: #fff; font-weight: 600; cursor: pointer;
}
button.ghost { background: transparent; color: var(--nos-muted); font-size: 12px; padding: 6px 10px; }
ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
li {
  display: flex; align-items: center; gap: 10px; padding: 8px 10px;
  border-radius: 10px; border: 1px solid var(--nos-border);
}
li.done span { text-decoration: line-through; opacity: 0.55; }
li span { flex: 1; font-size: 13px; }
li button { background: transparent; color: var(--nos-muted); padding: 2px 6px; }
footer { display: flex; justify-content: space-between; margin-top: 12px; }`,
      },
      {
        path: 'store.js',
        content: `window.TodoStore = {
  items: [
    { id: 1, text: 'Explore the Atom-style tree view', done: true },
    { id: 2, text: 'Try Ctrl/Cmd + P fuzzy finder', done: false },
    { id: 3, text: 'Install this app to the nOS Desktop', done: false },
  ],
  toggle(id) {
    this.items = this.items.map((item) =>
      item.id === id ? { ...item, done: !item.done } : item
    );
  },
  add(text) {
    const clean = text.trim();
    if (!clean) return;
    this.items.unshift({ id: Date.now(), text: clean, done: false });
  },
  remove(id) {
    this.items = this.items.filter((item) => item.id !== id);
  },
  clearDone() {
    this.items = this.items.filter((item) => !item.done);
  },
};`,
      },
      {
        path: 'app.js',
        content: `const list = document.getElementById('list');
const count = document.getElementById('count');
const input = document.getElementById('input');

function render() {
  list.innerHTML = '';
  for (const item of TodoStore.items) {
    const li = document.createElement('li');
    if (item.done) li.className = 'done';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = item.done;
    cb.onchange = () => { TodoStore.toggle(item.id); render(); };

    const label = document.createElement('span');
    label.textContent = item.text;

    const del = document.createElement('button');
    del.textContent = '×';
    del.onclick = () => { TodoStore.remove(item.id); render(); };

    li.append(cb, label, del);
    list.appendChild(li);
  }
  const left = TodoStore.items.filter((i) => !i.done).length;
  count.textContent = left + ' left';
}

document.getElementById('form').onsubmit = (e) => {
  e.preventDefault();
  TodoStore.add(input.value);
  input.value = '';
  render();
};

document.getElementById('clear').onclick = () => {
  TodoStore.clearDone();
  render();
};

document.getElementById('sync').onclick = async () => {
  await nOS.storage.set('todos', JSON.stringify(TodoStore.items));
  await nOS.notify('Tasks saved to nOS storage', 'success');
};

render();`,
      },
    ],
  },
  {
    id: 'particle-synth',
    name: 'Canvas Particle Synth',
    accent: '#0ea5e9',
    description: 'Interactive orbital particle field running at 60fps in sandbox',
    files: [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Particle Synth</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <canvas id="stage"></canvas>
  <div class="hud">
    <span>Move pointer to attract particles</span>
    <button id="pulse">Burst</button>
  </div>
  <script src="./synth.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        content: `html, body {
  margin: 0;
  height: 100%;
  overflow: hidden;
  background: #0a0f1c;
  color: #e2e8f0;
  font-family: system-ui, sans-serif;
}
canvas { display: block; width: 100%; height: 100%; }
.hud {
  position: fixed;
  bottom: 14px;
  left: 14px;
  right: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  opacity: 0.85;
}
button {
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.2);
  background: rgba(56,189,248,0.2);
  color: #e0f2fe;
  font-weight: 600;
  cursor: pointer;
}`,
      },
      {
        path: 'synth.js',
        content: `const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
let w = 0, h = 0;
const pointer = { x: 0, y: 0, active: false };

function resize() {
  w = canvas.width = window.innerWidth;
  h = canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);

const dots = Array.from({ length: 70 }, (_, i) => ({
  x: Math.random() * w,
  y: Math.random() * h,
  vx: (Math.random() - 0.5) * 1.4,
  vy: (Math.random() - 0.5) * 1.4,
  hue: 195 + (i % 5) * 16,
}));

canvas.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
});

document.getElementById('pulse').onclick = () => {
  for (const d of dots) {
    d.vx += (Math.random() - 0.5) * 7;
    d.vy += (Math.random() - 0.5) * 7;
  }
};

function frame() {
  ctx.fillStyle = 'rgba(10, 15, 28, 0.24)';
  ctx.fillRect(0, 0, w, h);

  for (const d of dots) {
    if (pointer.active) {
      const dx = pointer.x - d.x;
      const dy = pointer.y - d.y;
      const dist = Math.hypot(dx, dy) + 1;
      if (dist < 180) {
        d.vx += (dx / dist) * 0.14;
        d.vy += (dy / dist) * 0.14;
      }
    }
    d.x += d.vx;
    d.y += d.vy;
    d.vx *= 0.985;
    d.vy *= 0.985;
    if (d.x < 0 || d.x > w) d.vx *= -1;
    if (d.y < 0 || d.y > h) d.vy *= -1;

    ctx.beginPath();
    ctx.arc(d.x, d.y, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = 'hsl(' + d.hue + ', 85%, 68%)';
    ctx.fill();
  }
  requestAnimationFrame(frame);
}
frame();`,
      },
    ],
  },
  {
    id: 'ipc-pulse',
    name: 'Kernel IPC Tester',
    accent: '#2ea98c',
    description: 'Send live IPC messages & query kernel memory pages',
    files: [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Kernel IPC Tester</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="card">
    <h2>nOS IPC &amp; Tool Bridge</h2>
    <div class="actions">
      <button id="send">Emit IPC Event</button>
      <button id="stat">Refresh Kernel</button>
      <button id="tools">List MCP Tools</button>
    </div>
    <pre id="log">Ready…</pre>
  </div>
  <script src="./app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        content: `body { margin: 0; padding: 20px; font-family: system-ui, sans-serif; }
.card { max-width: 500px; margin: 0 auto; padding: 18px; border-radius: 18px; background: var(--nos-surface); border: 1px solid var(--nos-border); }
h2 { margin: 0 0 10px; font-size: 17px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; }
button { padding: 8px 14px; border-radius: 10px; border: none; background: var(--nos-primary); color: #fff; font-weight: 600; cursor: pointer; font-size: 12px; }
pre { margin-top: 12px; padding: 10px; border-radius: 10px; border: 1px solid var(--nos-border); font-size: 11px; overflow: auto; }`,
      },
      {
        path: 'app.js',
        content: `const log = document.getElementById('log');

document.getElementById('send').onclick = async () => {
  const res = await nOS.ipc.send('studio.demo', { ping: Date.now() });
  log.textContent = 'IPC Sent:\\n' + JSON.stringify(res, null, 2);
};

document.getElementById('stat').onclick = async () => {
  const res = await nOS.kernel.status();
  log.textContent = 'Kernel Snapshot:\\n' + JSON.stringify(res, null, 2);
};

document.getElementById('tools').onclick = async () => {
  const res = await nOS.tools.list();
  log.textContent = 'Registered MCP Tools:\\n' + JSON.stringify(res.slice(0, 8), null, 2);
};`,
      },
      {
        path: 'manifest.json',
        content: JSON.stringify(
          {
            name: 'Kernel IPC Tester',
            short_name: 'IPCTester',
            display: 'standalone',
            theme_color: '#2ea98c',
          },
          null,
          2
        ),
      },
    ],
  },
  {
    id: 'blank',
    name: 'Blank nOS App',
    accent: '#7f78e8',
    description: 'Clean minimal starter with SDK bootstrap',
    files: [
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Blank nOS App</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <main>
    <h1>Hello from nOS Studio</h1>
    <p>Edit files in the tree view on the left or split panes to compare code side by side.</p>
    <button id="hello">Test Notification</button>
  </main>
  <script src="./app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        content: `body {
  margin: 0;
  padding: 24px;
  font-family: system-ui, sans-serif;
}
h1 { margin: 0 0 8px; font-size: 20px; }
p { color: var(--nos-muted); font-size: 13px; }
button {
  margin-top: 8px;
  padding: 8px 14px;
  border-radius: 10px;
  border: none;
  background: var(--nos-primary);
  color: #fff;
  font-weight: 600;
  cursor: pointer;
}`,
      },
      {
        path: 'app.js',
        content: `document.getElementById('hello').onclick = () => {
  nOS.notify('Hello from wrapped PWA!', 'info');
};`,
      },
    ],
  },
];

/**
 * Compiles a multi-file virtual Atom project into a single self-contained HTML
 * document by inlining local CSS stylesheets and JS scripts so the sandbox
 * iframe and .nospkg exporter always run with zero broken relative paths.
 */
export function compileProjectToHtml(files: VirtualProjectFile[]): string {
  const byPath = new Map<string, string>();
  for (const f of files) {
    byPath.set(f.path.replace(/^\.\//, ''), f.content);
  }

  let html = byPath.get('index.html');
  if (!html) {
    const firstHtml = files.find((f) => /\.html?$/i.test(f.path));
    html = firstHtml
      ? firstHtml.content
      : '<!doctype html><html><body><p style="font-family:sans-serif;padding:16px">Add an index.html file to preview.</p></body></html>';
  }

  // Inline local <link rel="stylesheet" href="./foo.css" />
  html = html.replace(
    /<link\b[^>]*href=["'](?:\.\/)?([^"':?#]+\.css)["'][^>]*\/?>/gi,
    (full, relPath: string) => {
      const css = byPath.get(relPath);
      if (typeof css !== 'string') return full;
      return `<style data-file="${relPath}">\n${css}\n</style>`;
    }
  );

  // Inline local <script src="./foo.js"></script>
  html = html.replace(
    /<script\b[^>]*src=["'](?:\.\/)?([^"':?#]+\.js)["'][^>]*>\s*<\/script>/gi,
    (full, relPath: string) => {
      const js = byPath.get(relPath);
      if (typeof js !== 'string') return full;
      const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
      return `<script data-file="${relPath}">\n${safeJs}\n</script>`;
    }
  );

  return html;
}
