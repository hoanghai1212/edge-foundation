function escapeJsonForScript(data) {
	return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
}

export function renderBoardHtml({ snapshot, liveMode = false }) {
	const safeData = escapeJsonForScript(snapshot);
	const modeBadge = liveMode ? 'LIVE · 127.0.0.1' : 'STATIC SNAPSHOT';

	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Edge Foundation — Module Taskboard</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-alt: #f1f5f9;
      --border: #e2e8f0;
      --ink: #0f172a;
      --muted: #64748b;
      --brand: #4f46e5;
      --brand-soft: #eef2ff;
      --ok: #047857;
      --ok-soft: #ecfdf5;
      --warn: #b45309;
      --warn-soft: #fffbeb;
      --danger: #be123c;
      --danger-soft: #fff1f2;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.45;
    }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 16px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
    .subtitle { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
    .badge {
      display: inline-flex; align-items: center; padding: 3px 9px;
      border-radius: 999px; font-size: 11px; font-weight: 600;
      background: var(--surface-alt); color: var(--ink); border: 1px solid var(--border);
    }
    .badge.brand { background: var(--brand-soft); color: var(--brand); border-color: #c7d2fe; }
    .badge.done { background: var(--ok-soft); color: var(--ok); border-color: #a7f3d0; }
    .badge.in_progress, .badge.in_review { background: var(--warn-soft); color: var(--warn); border-color: #fde68a; }
    .badge.high, .badge.urgent { background: var(--danger-soft); color: var(--danger); border-color: #fecdd3; }
    .btn {
      cursor: pointer; border: 1px solid var(--border); background: var(--surface);
      color: var(--ink); border-radius: 8px; padding: 7px 12px; font-size: 12px; font-weight: 600;
    }
    .btn:hover { background: var(--surface-alt); }
    .btn.primary { background: var(--brand); color: #fff; border-color: var(--brand); }
    .btn.primary:hover { background: #4338ca; }
    .btn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    .wrap { max-width: 1280px; margin: 0 auto; padding: 20px 24px 48px; }
    .banner {
      background: var(--brand-soft); border: 1px solid #c7d2fe; color: #312e81;
      border-radius: 10px; padding: 9px 14px; font-size: 12px; margin-bottom: 16px;
    }
    .toolbar {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
      justify-content: space-between; margin-bottom: 16px;
    }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    input, select, textarea {
      border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px;
      font-size: 12px; background: var(--surface); color: var(--ink); font-family: inherit;
    }
    .stats {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px; margin-bottom: 18px;
    }
    .stat {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px;
    }
    .stat .label { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; }
    .stat .value { font-size: 22px; font-weight: 700; margin-top: 4px; }
    .module-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
      margin-bottom: 16px; overflow: hidden;
    }
    .module-head {
      padding: 12px 16px; border-bottom: 1px solid var(--border);
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      background: #fcfdff;
    }
    .progress { width: 120px; height: 7px; background: var(--surface-alt); border-radius: 999px; overflow: hidden; }
    .progress > span { display: block; height: 100%; background: var(--ok); }
    .task-list { display: grid; gap: 0; }
    .task-row {
      padding: 12px 16px; border-bottom: 1px solid var(--border);
      display: grid; grid-template-columns: 110px 1fr auto; gap: 12px; align-items: center;
      cursor: pointer;
    }
    .task-row:last-child { border-bottom: none; }
    .task-row:hover { background: var(--bg); }
    .task-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 700; color: var(--brand); }
    .task-title { font-size: 13px; font-weight: 600; }
    .task-meta { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .kanban { display: grid; grid-template-columns: repeat(5, minmax(220px, 1fr)); gap: 12px; overflow-x: auto; }
    .col { background: var(--surface-alt); border: 1px solid var(--border); border-radius: 12px; padding: 10px; min-height: 280px; }
    .col-title { font-size: 12px; font-weight: 700; display: flex; justify-content: space-between; margin-bottom: 10px; }
    .kcard {
      background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
      padding: 10px; margin-bottom: 8px; cursor: pointer;
    }
    .arch-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
    .layer-box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
    .layer-title { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--muted); margin-bottom: 8px; }
    .mod-pill {
      display: flex; justify-content: space-between; align-items: center;
      padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 6px;
      cursor: pointer; background: var(--bg);
    }
    .mod-pill:hover { border-color: var(--brand); }
    dialog {
      border: 1px solid var(--border); border-radius: 14px; padding: 0;
      width: min(600px, 94vw); box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18);
    }
    dialog::backdrop { background: rgba(15, 23, 42, 0.35); }
    .dlg-head { padding: 14px 18px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
    .dlg-body { padding: 16px 18px; display: grid; gap: 10px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .empty { padding: 18px; text-align: center; font-size: 12px; color: var(--muted); }
    @media (max-width: 720px) {
      .task-row { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Edge Foundation — Module Taskboard</h1>
      <p class="subtitle">Git-backed Markdown tasks + CodeGraph-native index (<code>tasks/codegraph-index.ts</code>)</p>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <span class="badge brand">${modeBadge}</span>
      ${liveMode ? '<button class="btn primary" id="btnNewTask">+ New Task</button>' : ''}
    </div>
  </header>

  <main class="wrap">
    ${liveMode ? '' : '<div class="banner">Static snapshot generated by <code>pnpm board:sync</code>. Run <code>pnpm board</code> to edit tasks and move statuses interactively.</div>'}

    <div class="stats" id="stats"></div>

    <div class="toolbar">
      <div class="filters">
        <button class="btn active" data-view="modules">Module View</button>
        <button class="btn" data-view="kanban">Kanban</button>
        <button class="btn" data-view="arch">Architecture Map</button>
      </div>
      <div class="filters">
        <input id="filterSearch" type="search" placeholder="Search id, title, file, symbol..." />
        <select id="filterModule"><option value="">All modules</option></select>
        <select id="filterStatus">
          <option value="">All statuses</option>
          <option value="backlog">Backlog</option>
          <option value="todo">Todo</option>
          <option value="in_progress">In Progress</option>
          <option value="in_review">In Review</option>
          <option value="done">Done</option>
        </select>
      </div>
    </div>

    <div id="content"></div>
  </main>

  <dialog id="detailDialog">
    <div class="dlg-head">
      <strong id="detailTitle">Task</strong>
      <button class="btn" id="detailClose">Close</button>
    </div>
    <div class="dlg-body" id="detailBody"></div>
  </dialog>

  <dialog id="createDialog">
    <form id="createForm">
      <div class="dlg-head">
        <strong>Create Module Task</strong>
        <button class="btn" type="button" id="createClose">Cancel</button>
      </div>
      <div class="dlg-body">
        <label>Module <select name="module" id="createModule" required style="width:100%"></select></label>
        <label>Title <input name="title" required style="width:100%" placeholder="Add rate limiting for login route" /></label>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
          <label>Status
            <select name="status" style="width:100%">
              <option value="todo">todo</option>
              <option value="backlog">backlog</option>
              <option value="in_progress">in_progress</option>
              <option value="in_review">in_review</option>
              <option value="done">done</option>
            </select>
          </label>
          <label>Priority
            <select name="priority" style="width:100%">
              <option value="medium">medium</option>
              <option value="low">low</option>
              <option value="high">high</option>
              <option value="urgent">urgent</option>
            </select>
          </label>
          <label>Type
            <select name="type" style="width:100%">
              <option value="feature">feature</option>
              <option value="task">task</option>
              <option value="bug">bug</option>
              <option value="tech_debt">tech_debt</option>
              <option value="security">security</option>
            </select>
          </label>
        </div>
        <label>Files (comma-separated repo paths) <input name="files" style="width:100%" placeholder="services/api/src/modules/items/service.rs" /></label>
        <label>Symbols (comma-separated) <input name="symbols" style="width:100%" placeholder="ItemService" /></label>
        <label>Notes <textarea name="body" rows="3" style="width:100%" placeholder="Context and acceptance criteria..."></textarea></label>
        <button class="btn primary" type="submit">Create Task</button>
      </div>
    </form>
  </dialog>

  <script>
    const LIVE = ${liveMode ? 'true' : 'false'};
    let STATE = ${safeData};
    let activeView = 'modules';

    const STATUSES = ['backlog', 'todo', 'in_progress', 'in_review', 'done'];
    const STATUS_LABEL = {
      backlog: 'Backlog',
      todo: 'Todo',
      in_progress: 'In Progress',
      in_review: 'In Review',
      done: 'Done',
      canceled: 'Canceled'
    };

    function el(tag, attrs = {}, children = []) {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = String(v);
        else if (k === 'style') node.setAttribute('style', v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, String(v));
      }
      for (const c of children) {
        if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
      return node;
    }

    function filteredTasks() {
      const q = document.getElementById('filterSearch').value.trim().toLowerCase();
      const mod = document.getElementById('filterModule').value;
      const st = document.getElementById('filterStatus').value;
      return STATE.tasks.filter((t) => {
        if (mod && t.module !== mod) return false;
        if (st && t.status !== st) return false;
        if (!q) return true;
        const hay = [t.id, t.title, t.module, ...(t.files || []), ...(t.symbols || [])].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }

    function populateModuleSelects() {
      const filterSel = document.getElementById('filterModule');
      const createSel = document.getElementById('createModule');
      const prev = filterSel.value;
      filterSel.innerHTML = '';
      filterSel.appendChild(el('option', { value: '', text: 'All modules' }));
      createSel.innerHTML = '';
      for (const mod of STATE.modules) {
        filterSel.appendChild(el('option', { value: mod.slug, text: mod.label }));
        createSel.appendChild(el('option', { value: mod.slug, text: mod.slug + ' (' + mod.layer + ')' }));
      }
      filterSel.value = prev;
    }

    function renderStats() {
      const statsEl = document.getElementById('stats');
      statsEl.innerHTML = '';
      const total = STATE.tasks.length;
      const done = STATE.tasks.filter((t) => t.status === 'done').length;
      const active = STATE.tasks.filter((t) => t.status === 'in_progress' || t.status === 'in_review').length;
      const cards = [
        ['Modules', STATE.modules.length],
        ['Total Tasks', total],
        ['In Progress / Review', active],
        ['Completed', done + ' / ' + total],
        ['Indexed Files', Object.keys(STATE.tasksByFile || {}).length]
      ];
      for (const [label, value] of cards) {
        statsEl.appendChild(el('div', { class: 'stat' }, [
          el('div', { class: 'label', text: label }),
          el('div', { class: 'value', text: value })
        ]));
      }
    }

    function openDetail(task) {
      document.getElementById('detailTitle').textContent = task.id + ' — ' + task.title;
      const body = document.getElementById('detailBody');
      body.innerHTML = '';
      const badges = el('div', { class: 'chips' }, [
        el('span', { class: 'badge brand', text: task.module }),
        el('span', { class: 'badge ' + task.status, text: STATUS_LABEL[task.status] || task.status }),
        el('span', { class: 'badge ' + task.priority, text: 'priority: ' + task.priority }),
        el('span', { class: 'badge', text: task.type })
      ]);
      body.appendChild(badges);

      if (LIVE) {
        const statusSel = el('select', {}, STATUSES.concat(['canceled']).map((s) => {
          const opt = el('option', { value: s, text: STATUS_LABEL[s] });
          if (s === task.status) opt.selected = true;
          return opt;
        }));
        const saveBtn = el('button', {
          class: 'btn primary',
          text: 'Update Status',
          onclick: async () => {
            const res = await fetch('/api/tasks/' + encodeURIComponent(task.id), {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ status: statusSel.value })
            });
            if (res.ok) {
              STATE = await (await fetch('/api/board')).json();
              document.getElementById('detailDialog').close();
              render();
            }
          }
        });
        body.appendChild(el('div', { style: 'display:flex;gap:8px;align-items:center;' }, [statusSel, saveBtn]));
      }

      body.appendChild(el('div', { class: 'mono', text: 'Source: ' + task.path }));
      if ((task.files || []).length) {
        body.appendChild(el('div', {}, [
          el('strong', { style: 'font-size:12px;', text: 'Linked Files' }),
          el('div', { class: 'chips', style: 'margin-top:4px;' }, task.files.map((f) => el('span', { class: 'badge mono', text: f })))
        ]));
      }
      if ((task.symbols || []).length) {
        body.appendChild(el('div', {}, [
          el('strong', { style: 'font-size:12px;', text: 'Linked Symbols' }),
          el('div', { class: 'chips', style: 'margin-top:4px;' }, task.symbols.map((s) => el('span', { class: 'badge brand mono', text: s })))
        ]));
      }
      if (task.body) {
        body.appendChild(el('pre', {
          style: 'white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;padding:10px;border-radius:8px;font-size:12px;margin:0;',
          text: task.body
        }));
      }
      document.getElementById('detailDialog').showModal();
    }

    function renderModulesView(tasks) {
      const wrap = el('div');
      const filterMod = document.getElementById('filterModule').value;
      const mods = filterMod ? STATE.modules.filter((m) => m.slug === filterMod) : STATE.modules;
      for (const mod of mods) {
        const modTasks = tasks.filter((t) => t.module === mod.slug);
        if (modTasks.length === 0 && filterMod !== mod.slug && document.getElementById('filterSearch').value) continue;
        const barFill = el('span', { style: 'width:' + mod.percentDone + '%' });
        const card = el('section', { class: 'module-card' }, [
          el('div', { class: 'module-head' }, [
            el('div', { style: 'display:flex;gap:8px;align-items:center;' }, [
              el('strong', { text: mod.label }),
              el('span', { class: 'badge mono', text: mod.slug }),
              el('span', { class: 'badge', text: mod.layer })
            ]),
            el('div', { style: 'display:flex;gap:10px;align-items:center;font-size:12px;color:#64748b;' }, [
              el('span', { text: mod.done + '/' + mod.total + ' done (' + mod.percentDone + '%)' }),
              el('div', { class: 'progress' }, [barFill])
            ])
          ]),
          modTasks.length === 0
            ? el('div', { class: 'empty', text: 'No matching tasks in this module.' })
            : el('div', { class: 'task-list' }, modTasks.map((t) =>
                el('div', { class: 'task-row', onclick: () => openDetail(t) }, [
                  el('span', { class: 'task-id', text: t.id }),
                  el('div', {}, [
                    el('div', { class: 'task-title', text: t.title }),
                    el('div', { class: 'task-meta mono', text: (t.files || []).slice(0, 2).join(', ') || 'no linked files' })
                  ]),
                  el('div', { class: 'chips' }, [
                    el('span', { class: 'badge ' + t.priority, text: t.priority }),
                    el('span', { class: 'badge ' + t.status, text: STATUS_LABEL[t.status] || t.status })
                  ])
                ])
              ))
        ]);
        wrap.appendChild(card);
      }
      return wrap;
    }

    function renderKanbanView(tasks) {
      const board = el('div', { class: 'kanban' });
      for (const status of STATUSES) {
        const colTasks = tasks.filter((t) => t.status === status);
        const col = el('div', { class: 'col' }, [
          el('div', { class: 'col-title' }, [
            el('span', { text: STATUS_LABEL[status] }),
            el('span', { class: 'badge', text: colTasks.length })
          ]),
          ...colTasks.map((t) => el('div', { class: 'kcard', onclick: () => openDetail(t) }, [
            el('div', { style: 'display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;' }, [
              el('span', { class: 'task-id', text: t.id }),
              el('span', { class: 'badge ' + t.priority, text: t.priority })
            ]),
            el('div', { class: 'task-title', text: t.title }),
            el('div', { class: 'task-meta', text: t.module })
          ]))
        ]);
        board.appendChild(col);
      }
      return board;
    }

    function renderArchView() {
      const layers = ['frontend', 'edge', 'platform', 'domain', 'infra'];
      const grid = el('div', { class: 'arch-grid' });
      for (const layer of layers) {
        const mods = STATE.modules.filter((m) => m.layer === layer);
        const box = el('div', { class: 'layer-box' }, [
          el('div', { class: 'layer-title', text: layer + ' layer' }),
          ...(mods.length
            ? mods.map((m) => el('div', {
                class: 'mod-pill',
                onclick: () => {
                  document.getElementById('filterModule').value = m.slug;
                  activeView = 'modules';
                  render();
                }
              }, [
                el('span', { style: 'font-size:13px;font-weight:600;', text: m.label }),
                el('span', { class: 'badge ' + (m.open > 0 ? 'in_progress' : 'done'), text: m.open + ' open / ' + m.done + ' done' })
              ]))
            : [el('div', { class: 'empty', text: 'No modules' })])
        ]);
        grid.appendChild(box);
      }
      return grid;
    }

    function render() {
      populateModuleSelects();
      renderStats();
      for (const btn of document.querySelectorAll('[data-view]')) {
        btn.classList.toggle('active', btn.getAttribute('data-view') === activeView);
      }
      const content = document.getElementById('content');
      content.innerHTML = '';
      const tasks = filteredTasks();
      if (activeView === 'kanban') content.appendChild(renderKanbanView(tasks));
      else if (activeView === 'arch') content.appendChild(renderArchView());
      else content.appendChild(renderModulesView(tasks));
    }

    for (const btn of document.querySelectorAll('[data-view]')) {
      btn.addEventListener('click', () => {
        activeView = btn.getAttribute('data-view');
        render();
      });
    }
    document.getElementById('filterSearch').addEventListener('input', render);
    document.getElementById('filterModule').addEventListener('change', render);
    document.getElementById('filterStatus').addEventListener('change', render);
    document.getElementById('detailClose').addEventListener('click', () => document.getElementById('detailDialog').close());

    if (LIVE) {
      document.getElementById('btnNewTask').addEventListener('click', () => document.getElementById('createDialog').showModal());
      document.getElementById('createClose').addEventListener('click', () => document.getElementById('createDialog').close());
      document.getElementById('createForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const payload = {
          module: fd.get('module'),
          title: fd.get('title'),
          status: fd.get('status'),
          priority: fd.get('priority'),
          type: fd.get('type'),
          files: String(fd.get('files') || '').split(',').map((s) => s.trim()).filter(Boolean),
          symbols: String(fd.get('symbols') || '').split(',').map((s) => s.trim()).filter(Boolean),
          body: String(fd.get('body') || '')
        };
        const res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          alert(await res.text());
          return;
        }
        STATE = await (await fetch('/api/board')).json();
        ev.target.reset();
        document.getElementById('createDialog').close();
        render();
      });
    }

    render();
  </script>
</body>
</html>
`;
}
