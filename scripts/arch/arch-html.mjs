function escapeJsonForScript(data) {
	return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
}

export function renderArchitectureHtml(model) {
	const safeJson = escapeJsonForScript(model);
	const statusClass =
		model.healthStatus === 'HEALTHY'
			? 'ok'
			: model.healthStatus === 'WARNING'
				? 'warn'
				: 'bad';

	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Edge Foundation — Architecture Health</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --border: #e2e8f0;
      --ink: #0f172a;
      --muted: #64748b;
      --brand: #4f46e5;
      --brand-soft: #eef2ff;
      --ok: #047857;
      --ok-soft: #ecfdf5;
      --warn: #b45309;
      --warn-soft: #fffbeb;
      --bad: #be123c;
      --bad-soft: #fff1f2;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--ink);
    }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 16px 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    h1 { margin: 0; font-size: 18px; }
    .sub { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
    .score {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 7px 14px; border-radius: 999px; font-weight: 700; font-size: 13px;
      border: 1px solid;
    }
    .score.ok { background: var(--ok-soft); color: var(--ok); border-color: #a7f3d0; }
    .score.warn { background: var(--warn-soft); color: var(--warn); border-color: #fde68a; }
    .score.bad { background: var(--bad-soft); color: var(--bad); border-color: #fecdd3; }
    .wrap { max-width: 1360px; margin: 0 auto; padding: 20px 24px 48px; }
    .stats {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px; margin-bottom: 16px;
    }
    .stat {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;
    }
    .stat .k { font-size: 11px; text-transform: uppercase; font-weight: 600; color: var(--muted); }
    .stat .v { font-size: 20px; font-weight: 700; margin-top: 3px; }
    .checks {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 10px; margin-bottom: 18px;
    }
    .chk {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
      padding: 11px 13px; display: flex; flex-direction: column; gap: 3px;
    }
    .chk-top { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 700; }
    .chk-detail { font-size: 11px; color: var(--muted); }
    .pill {
      display: inline-flex; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700;
    }
    .pill.pass { background: var(--ok-soft); color: var(--ok); }
    .pill.fail { background: var(--bad-soft); color: var(--bad); }
    .main-grid {
      display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start;
    }
    @media (max-width: 980px) { .main-grid { grid-template-columns: 1fr; } }
    .panel {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow: hidden;
    }
    .panel-head {
      padding: 12px 16px; border-bottom: 1px solid var(--border);
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
      font-size: 13px; font-weight: 700;
    }
    .filters { display: flex; flex-wrap: wrap; gap: 6px; }
    .fbtn {
      cursor: pointer; border: 1px solid var(--border); background: var(--surface);
      color: var(--ink); border-radius: 8px; padding: 4px 10px; font-size: 11px; font-weight: 600;
    }
    .fbtn.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    svg { width: 100%; height: auto; display: block; background: #fcfdff; }
    .node-group { cursor: pointer; }
    .node-rect { transition: stroke 140ms, fill 140ms, opacity 140ms; }
    .edge-line { transition: stroke 140ms, stroke-width 140ms, opacity 140ms; }
    .inspector-body { padding: 14px 16px; display: grid; gap: 12px; font-size: 12px; }
    .chip {
      display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 11px;
      background: var(--bg); border: 1px solid var(--border); font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      margin: 2px 4px 2px 0;
    }
    .chip.brand { background: var(--brand-soft); color: var(--brand); border-color: #c7d2fe; }
    ul.files { margin: 4px 0 0; padding-left: 16px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: var(--muted); max-height: 220px; overflow-y: auto; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Edge Foundation — Architecture Health</h1>
      <p class="sub">Generated ${model.generatedAt} (${model.elapsedMs} ms) · Zero-dependency live source graph</p>
    </div>
    <span class="score ${statusClass}">${model.healthScore}/100 · ${model.healthStatus}</span>
  </header>

  <main class="wrap">
    <div class="stats" id="stats"></div>
    <div class="checks" id="checks"></div>

    <div class="main-grid">
      <section class="panel">
        <div class="panel-head">
          <span>Layered Dependency Graph (click a node to inspect)</span>
          <div class="filters" id="layerFilters"></div>
        </div>
        <div id="graphWrap"></div>
      </section>

      <aside class="panel">
        <div class="panel-head"><span>Node Inspector</span></div>
        <div class="inspector-body" id="inspector">
          <p style="color:var(--muted);margin:0;">Select any node in the graph to view inbound/outbound dependencies, linked tasks, and source files.</p>
        </div>
      </aside>
    </div>
  </main>

  <script>
    const MODEL = ${safeJson};
    const LAYERS = ['frontend', 'edge', 'platform', 'domain', 'crates'];
    const LAYER_LABEL = {
      frontend: 'Frontend',
      edge: 'Edge',
      platform: 'Packages',
      domain: 'Domain API',
      crates: 'Rust Crates'
    };
    let activeLayer = 'all';
    let selectedId = null;

    function el(tag, attrs = {}, children = []) {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'text') node.textContent = String(v);
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, String(v));
      }
      for (const c of children) {
        if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
      return node;
    }

    function svgEl(tag, attrs = {}) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    }

    function renderStats() {
      const s = MODEL.stats;
      const box = document.getElementById('stats');
      box.innerHTML = '';
      const rows = [
        ['Modules', s.totalModules],
        ['Source / Test Files', s.sourceFiles + ' / ' + s.testFiles],
        ['Dependency Edges', s.totalEdges],
        ['Cycles (Pairs / SCC)', s.circularPairs + ' / ' + s.sccCount],
        ['Max DAG Depth', s.maxDagDepth],
        ['Coupling Density', s.densityPercent + '%']
      ];
      for (const [k, v] of rows) {
        box.appendChild(el('div', { class: 'stat' }, [
          el('div', { class: 'k', text: k }),
          el('div', { class: 'v', text: v })
        ]));
      }
    }

    function renderChecks() {
      const box = document.getElementById('checks');
      box.innerHTML = '';
      for (const c of MODEL.checks) {
        box.appendChild(el('div', { class: 'chk' }, [
          el('div', { class: 'chk-top' }, [
            el('span', { text: c.label }),
            el('span', { class: 'pill ' + (c.pass ? 'pass' : 'fail'), text: c.pass ? 'PASS' : 'FAIL' })
          ]),
          el('div', { class: 'chk-detail', text: c.detail })
        ]));
      }
    }

    function renderFilters() {
      const box = document.getElementById('layerFilters');
      box.innerHTML = '';
      const allBtn = el('button', {
        class: 'fbtn ' + (activeLayer === 'all' ? 'active' : ''),
        text: 'All',
        onclick: () => { activeLayer = 'all'; renderGraph(); renderFilters(); }
      });
      box.appendChild(allBtn);
      for (const layer of LAYERS) {
        box.appendChild(el('button', {
          class: 'fbtn ' + (activeLayer === layer ? 'active' : ''),
          text: LAYER_LABEL[layer],
          onclick: () => { activeLayer = layer; renderGraph(); renderFilters(); }
        }));
      }
    }

    function renderInspector(node) {
      const box = document.getElementById('inspector');
      box.innerHTML = '';
      if (!node) return;
      const outEdges = MODEL.edges.filter((e) => e.source === node.id);
      const inEdges = MODEL.edges.filter((e) => e.target === node.id);

      box.appendChild(el('div', {}, [
        el('div', { style: 'font-size:14px;font-weight:700;', text: node.label }),
        el('div', { class: 'chip brand', text: node.id }),
        el('div', { style: 'color:var(--muted);margin-top:4px;', text: 'Layer: ' + node.layer + ' · ' + node.sourceCount + ' src / ' + node.testCount + ' test' }),
        el('div', { style: 'color:var(--muted);', text: 'Tasks: ' + node.tasks.open + ' open / ' + node.tasks.done + ' done' })
      ]));

      box.appendChild(el('div', {}, [
        el('strong', { text: 'Depends On (' + outEdges.length + ')' }),
        el('div', {}, outEdges.length ? outEdges.map((e) => el('span', { class: 'chip', text: e.target + ' (' + e.weight + ')' })) : [el('div', { style: 'color:var(--muted);', text: 'None' })])
      ]));

      box.appendChild(el('div', {}, [
        el('strong', { text: 'Used By (' + inEdges.length + ')' }),
        el('div', {}, inEdges.length ? inEdges.map((e) => el('span', { class: 'chip', text: e.source + ' (' + e.weight + ')' })) : [el('div', { style: 'color:var(--muted);', text: 'None' })])
      ]));

      box.appendChild(el('div', {}, [
        el('strong', { text: 'Files (' + node.files.length + ')' }),
        el('ul', { class: 'files' }, node.files.map((f) => el('li', { text: f })))
      ]));
    }

    function renderGraph() {
      const wrap = document.getElementById('graphWrap');
      wrap.innerHTML = '';

      const colW = 195;
      const nodeW = 162;
      const nodeH = 54;
      const gapY = 20;
      const padX = 24;
      const padY = 44;

      const byLayer = LAYERS.map((l) => MODEL.nodes.filter((n) => n.layer === l));
      const maxRows = Math.max(1, ...byLayer.map((arr) => arr.length));
      const width = padX * 2 + LAYERS.length * colW - (colW - nodeW);
      const height = padY + maxRows * (nodeH + gapY) + 20;

      const svg = svgEl('svg', { viewBox: '0 0 ' + width + ' ' + height });
      const defs = svgEl('defs');
      const marker = svgEl('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' });
      marker.appendChild(svgEl('path', { d: 'M 0 1 L 8 5 L 0 9 z', fill: '#94a3b8' }));
      const markerHi = svgEl('marker', { id: 'arrow-hi', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' });
      markerHi.appendChild(svgEl('path', { d: 'M 0 1 L 8 5 L 0 9 z', fill: '#4f46e5' }));
      defs.appendChild(marker);
      defs.appendChild(markerHi);
      svg.appendChild(defs);

      const pos = new Map();
      LAYERS.forEach((layer, colIdx) => {
        const x = padX + colIdx * colW;
        const title = svgEl('text', { x: x + nodeW / 2, y: 24, 'text-anchor': 'middle', fill: '#64748b', 'font-size': '11', 'font-weight': '700' });
        title.textContent = LAYER_LABEL[layer].toUpperCase();
        svg.appendChild(title);
        byLayer[colIdx].forEach((node, rowIdx) => {
          const y = padY + rowIdx * (nodeH + gapY);
          pos.set(node.id, { x, y, node });
        });
      });

      const edgeLayer = svgEl('g');
      for (const e of MODEL.edges) {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        if (!a || !b) continue;
        const x1 = a.x + nodeW;
        const y1 = a.y + nodeH / 2;
        const x2 = b.x;
        const y2 = b.y + nodeH / 2;
        const sameCol = a.x === b.x;
        const d = sameCol
          ? 'M ' + (a.x + nodeW / 2) + ' ' + (a.y + nodeH) + ' Q ' + (a.x + nodeW + 18) + ' ' + ((y1 + y2) / 2) + ' ' + (b.x + nodeW / 2) + ' ' + b.y
          : 'M ' + x1 + ' ' + y1 + ' C ' + ((x1 + x2) / 2) + ' ' + y1 + ', ' + ((x1 + x2) / 2) + ' ' + y2 + ', ' + x2 + ' ' + y2;

        const touchesSelected = selectedId && (e.source === selectedId || e.target === selectedId);
        const matchesLayer = activeLayer === 'all' || a.node.layer === activeLayer || b.node.layer === activeLayer;
        const path = svgEl('path', {
          d,
          fill: 'none',
          class: 'edge-line',
          stroke: touchesSelected ? '#4f46e5' : '#cbd5e1',
          'stroke-width': touchesSelected ? '2.2' : '1.3',
          opacity: selectedId ? (touchesSelected ? '1' : '0.18') : (matchesLayer ? '0.85' : '0.15'),
          'marker-end': touchesSelected ? 'url(#arrow-hi)' : 'url(#arrow)'
        });
        edgeLayer.appendChild(path);
      }
      svg.appendChild(edgeLayer);

      for (const { x, y, node } of pos.values()) {
        const isSel = selectedId === node.id;
        const isConnected = selectedId && MODEL.edges.some((e) => (e.source === selectedId && e.target === node.id) || (e.target === selectedId && e.source === node.id));
        const dimmed = (activeLayer !== 'all' && node.layer !== activeLayer && !isSel) || (selectedId && !isSel && !isConnected);
        const g = svgEl('g', { class: 'node-group', opacity: dimmed ? '0.35' : '1' });
        g.addEventListener('click', () => {
          selectedId = selectedId === node.id ? null : node.id;
          renderGraph();
          renderInspector(selectedId ? node : null);
        });
        g.appendChild(svgEl('rect', {
          x, y, width: nodeW, height: nodeH, rx: '10',
          class: 'node-rect',
          fill: isSel ? '#eef2ff' : '#ffffff',
          stroke: isSel ? '#4f46e5' : '#cbd5e1',
          'stroke-width': isSel ? '2' : '1.2'
        }));
        const label = svgEl('text', { x: x + 10, y: y + 21, fill: '#0f172a', 'font-size': '11.5', 'font-weight': '700' });
        label.textContent = node.label.length > 21 ? node.label.slice(0, 20) + '…' : node.label;
        g.appendChild(label);

        const meta = svgEl('text', { x: x + 10, y: y + 39, fill: '#64748b', 'font-size': '10' });
        meta.textContent = 'in:' + node.inbound + ' out:' + node.outbound + ' · ' + node.sourceCount + 'f';
        g.appendChild(meta);

        if (node.tasks.open > 0) {
          const badge = svgEl('rect', { x: x + nodeW - 44, y: y + 28, width: 34, height: 16, rx: '8', fill: '#fffbeb', stroke: '#fde68a' });
          g.appendChild(badge);
          const btxt = svgEl('text', { x: x + nodeW - 27, y: y + 39.5, 'text-anchor': 'middle', fill: '#b45309', 'font-size': '9.5', 'font-weight': '700' });
          btxt.textContent = node.tasks.open + ' open';
          g.appendChild(btxt);
        }

        svg.appendChild(g);
      }

      wrap.appendChild(svg);
    }

    renderStats();
    renderChecks();
    renderFilters();
    renderGraph();
  </script>
</body>
</html>
`;
}
