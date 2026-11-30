/* Deterministic, XSS-safe SVG Tool Graph renderer for parsed GPTScript ASTs.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptGraph) and Node (CommonJS). */
(() => {
  function esc(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function truncate(text, max) {
    const s = String(text ?? '').trim().replace(/\s+/g, ' ');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function paletteFor(node) {
    if (node.isEntry) {
      return { fill: '#eef2ff', stroke: '#2f4cb8', header: '#2f4cb8', headerText: '#ffffff', badge: '#dde5ff', badgeText: '#22388f', dash: '' };
    }
    if (node.kind === 'sys') {
      return { fill: '#edf7f5', stroke: '#157f6e', header: '#157f6e', headerText: '#ffffff', badge: '#d8f1ec', badgeText: '#0f5c50', dash: '' };
    }
    if (node.kind === 'js' || node.kind === 'echo') {
      return { fill: '#f0f7ff', stroke: '#1d6fa5', header: '#1d6fa5', headerText: '#ffffff', badge: '#dceeff', badgeText: '#144f77', dash: '' };
    }
    if (node.kind === 'external' || node.kind === 'missing' || node.kind === 'unsupported') {
      return { fill: '#fff8ec', stroke: '#b86b14', header: '#b86b14', headerText: '#ffffff', badge: '#fdecd0', badgeText: '#834a0a', dash: '6 4' };
    }
    return { fill: '#ffffff', stroke: '#4a5a7a', header: '#4a5a7a', headerText: '#ffffff', badge: '#edf1f7', badgeText: '#33415c', dash: '' };
  }

  function buildGraphModel(parsed) {
    const nodes = new Map();
    const edges = [];

    if (!parsed || !parsed.tools || !parsed.tools.length) {
      return { nodes: [], edges: [] };
    }

    const byName = new Map();
    for (const tool of parsed.tools) {
      const id = `local:${tool.index}`;
      const badges = [];
      if (tool.index === 0) badges.push('Entry');
      if (tool.chat) badges.push('Chat');
      if (tool.jsonResponse) badges.push('JSON');
      if (tool.kind === 'echo') badges.push('#!sys.echo');
      else if (tool.kind === 'js') badges.push('#!node');
      else if (tool.kind === 'unsupported') badges.push('#!' + truncate(tool.interpreter || 'cli', 14));
      const paramCount = Object.keys(tool.params || {}).length;
      if (paramCount) badges.push(`${paramCount} param${paramCount === 1 ? '' : 's'}`);

      const node = {
        id,
        label: tool.displayName || tool.name || '(entry)',
        subtitle: truncate(tool.description || tool.body || 'Prompt tool', 34),
        kind: tool.kind,
        isEntry: tool.index === 0,
        line: tool.startLine,
        badges,
      };
      nodes.set(id, node);
      if (tool.name) byName.set(tool.name.toLowerCase(), id);
    }

    function ensureExternalNode(ref) {
      const id = `${ref.kind}:${ref.target.toLowerCase()}`;
      if (!nodes.has(id)) {
        const isSys = ref.kind === 'sys';
        nodes.set(id, {
          id,
          label: ref.target,
          subtitle: isSys ? 'Built-in system tool' : ref.kind === 'external' ? 'External CLI tool' : 'Undefined local tool',
          kind: ref.kind === 'local' ? 'missing' : ref.kind,
          isEntry: false,
          line: ref.line || 1,
          badges: [isSys ? 'sys.*' : ref.kind === 'external' ? 'CLI' : 'Missing'],
        });
      }
      return id;
    }

    for (const tool of parsed.tools) {
      const fromId = `local:${tool.index}`;
      const groups = [
        [tool.tools, 'tool'],
        [tool.shareTools, 'share-tool'],
        [tool.agents, 'agent'],
        [tool.context, 'context'],
        [tool.shareContext, 'share-context'],
      ];
      for (const [refs, edgeKind] of groups) {
        for (const ref of refs) {
          let toId;
          if (ref.kind === 'local' && byName.has(ref.target.toLowerCase())) {
            toId = byName.get(ref.target.toLowerCase());
          } else {
            toId = ensureExternalNode(ref);
          }
          const edgeLabel = ref.alias && ref.alias !== ref.target
            ? `as ${ref.alias}`
            : edgeKind === 'context' || edgeKind === 'share-context'
              ? 'context'
              : edgeKind === 'share-tool'
                ? 'share'
                : '';
          edges.push({ from: fromId, to: toId, kind: edgeKind, label: edgeLabel });
        }
      }
    }

    return { nodes: [...nodes.values()], edges };
  }

  function renderToolGraph(parsed, options = {}) {
    const { nodes, edges } = buildGraphModel(parsed);
    if (!nodes.length) {
      const emptySvg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 220" width="480" height="220" role="img" aria-label="Empty GPTScript graph">',
        '<rect width="480" height="220" fill="#f8f9fd" rx="12"/>',
        '<text x="240" y="106" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="16" font-weight="600" fill="#3a4a6b">Write a GPTScript to visualize its tools</text>',
        '<text x="240" y="132" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="13" fill="#687694">Separate multiple tools with --- on its own line</text>',
        '</svg>',
      ].join('');
      return { svg: emptySvg, width: 480, height: 220, nodeCount: 0, edgeCount: 0 };
    }

    // BFS layering from entry node
    const adj = new Map(nodes.map(n => [n.id, []]));
    for (const edge of edges) {
      if (adj.has(edge.from) && edge.from !== edge.to) adj.get(edge.from).push(edge.to);
    }

    const level = new Map();
    const queue = [nodes[0].id];
    level.set(nodes[0].id, 0);
    while (queue.length) {
      const current = queue.shift();
      const depth = level.get(current);
      for (const next of adj.get(current) || []) {
        if (!level.has(next)) {
          level.set(next, depth + 1);
          queue.push(next);
        }
      }
    }
    const maxReachable = Math.max(0, ...level.values());
    for (const node of nodes) {
      if (!level.has(node.id)) level.set(node.id, maxReachable + 1);
    }

    const rows = [];
    for (const node of nodes) {
      const r = level.get(node.id);
      if (!rows[r]) rows[r] = [];
      rows[r].push(node);
    }

    const NODE_W = 228;
    const NODE_H = 82;
    const H_GAP = 32;
    const V_GAP = 56;
    const PAD_X = 36;
    const PAD_Y = 32;

    const maxCols = Math.max(1, ...rows.map(r => (r ? r.length : 0)));
    const contentW = maxCols * NODE_W + (maxCols - 1) * H_GAP;
    const width = Math.max(options.minWidth || 440, contentW + PAD_X * 2);
    const nonEmptyRows = rows.filter(Boolean);
    const height = Math.max(options.minHeight || 220, nonEmptyRows.length * NODE_H + (nonEmptyRows.length - 1) * V_GAP + PAD_Y * 2 + 24);

    const pos = new Map();
    nonEmptyRows.forEach((row, rowIdx) => {
      const rowW = row.length * NODE_W + (row.length - 1) * H_GAP;
      const startX = (width - rowW) / 2;
      const y = PAD_Y + rowIdx * (NODE_H + V_GAP);
      row.forEach((node, colIdx) => {
        pos.set(node.id, { x: Math.round(startX + colIdx * (NODE_W + H_GAP)), y: Math.round(y), node });
      });
    });

    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="GPTScript tool graph">`,
      '<defs>',
      '<marker id="gpt-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="#4a5a7a"/></marker>',
      '<marker id="gpt-arrow-ctx" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="#157f6e"/></marker>',
      '</defs>',
      `<rect width="${width}" height="${height}" fill="#f8f9fd"/>`,
    ];

    // Draw edges first
    for (const edge of edges) {
      const from = pos.get(edge.from);
      const to = pos.get(edge.to);
      if (!from || !to) continue;
      const isCtx = edge.kind === 'context' || edge.kind === 'share-context';
      const stroke = isCtx ? '#157f6e' : '#4a5a7a';
      const dash = isCtx ? ' stroke-dasharray="5 4"' : '';
      const marker = isCtx ? 'url(#gpt-arrow-ctx)' : 'url(#gpt-arrow)';

      let pathD, labelX, labelY;
      if (from.node.id === to.node.id) {
        const sx = from.x + NODE_W;
        const sy = from.y + 24;
        const ey = from.y + NODE_H - 18;
        pathD = `M ${sx} ${sy} C ${sx + 34} ${sy - 10}, ${sx + 34} ${ey + 10}, ${sx} ${ey}`;
        labelX = sx + 30;
        labelY = from.y + NODE_H / 2;
      } else if (to.y > from.y) {
        const sx = Math.round(from.x + NODE_W / 2);
        const sy = from.y + NODE_H;
        const ex = Math.round(to.x + NODE_W / 2);
        const ey = to.y - 2;
        const midY = Math.round((sy + ey) / 2);
        pathD = `M ${sx} ${sy} C ${sx} ${midY}, ${ex} ${midY}, ${ex} ${ey}`;
        labelX = Math.round((sx + ex) / 2);
        labelY = midY - 4;
      } else {
        const sx = Math.round(from.x + NODE_W / 2);
        const sy = from.y;
        const ex = Math.round(to.x + NODE_W / 2);
        const ey = to.y + NODE_H + 2;
        const curveX = Math.round((sx + ex) / 2 + (sx <= ex ? -40 : 40));
        const midY = Math.round((sy + ey) / 2);
        pathD = `M ${sx} ${sy} Q ${curveX} ${midY} ${ex} ${ey}`;
        labelX = curveX;
        labelY = midY;
      }

      parts.push(`<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="1.8"${dash} marker-end="${marker}"/>`);
      if (edge.label) {
        parts.push(`<text x="${labelX}" y="${labelY}" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="10.5" font-weight="600" fill="${stroke}">${esc(truncate(edge.label, 18))}</text>`);
      }
    }

    // Draw nodes
    for (const { x, y, node } of pos.values()) {
      const p = paletteFor(node);
      const dashAttr = p.dash ? ` stroke-dasharray="${p.dash}"` : '';
      parts.push(`<g class="gpt-node" data-line="${Number(node.line) || 1}" data-tool="${esc(node.label)}" style="cursor:pointer">`);
      parts.push(`<rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="10" fill="${p.fill}" stroke="${p.stroke}" stroke-width="1.75"${dashAttr}/>`);
      parts.push(`<path d="M ${x + 10} ${y} H ${x + NODE_W - 10} Q ${x + NODE_W} ${y} ${x + NODE_W} ${y + 10} V ${y + 27} H ${x} V ${y + 10} Q ${x} ${y} ${x + 10} ${y} Z" fill="${p.header}"/>`);
      parts.push(`<text x="${x + 11}" y="${y + 18}" font-family="Inter,system-ui,sans-serif" font-size="12.5" font-weight="700" fill="${p.headerText}">${esc(truncate(node.label, 24))}</text>`);
      parts.push(`<text x="${x + 11}" y="${y + 46}" font-family="Inter,system-ui,sans-serif" font-size="11" fill="#465570">${esc(truncate(node.subtitle, 33))}</text>`);

      let bx = x + 10;
      for (const badge of node.badges.slice(0, 3)) {
        const text = truncate(badge, 12);
        const bw = Math.max(36, text.length * 6.4 + 12);
        if (bx + bw > x + NODE_W - 8) break;
        parts.push(`<rect x="${Math.round(bx)}" y="${y + 56}" width="${Math.round(bw)}" height="18" rx="9" fill="${p.badge}"/>`);
        parts.push(`<text x="${Math.round(bx + bw / 2)}" y="${y + 68.5}" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="10" font-weight="600" fill="${p.badgeText}">${esc(text)}</text>`);
        bx += bw + 6;
      }
      parts.push('</g>');
    }

    // Subtle legend footer
    const legendY = height - 10;
    parts.push(`<text x="${PAD_X}" y="${legendY}" font-family="Inter,system-ui,sans-serif" font-size="10.5" fill="#6b7894">Solid: Tools · Dashed: Context · Click any node to jump to source</text>`);
    parts.push('</svg>');

    return { svg: parts.join(''), width, height, nodeCount: nodes.length, edgeCount: edges.length };
  }

  const GPTScriptGraph = { buildGraphModel, renderToolGraph };
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptGraph;
  else globalThis.GPTScriptGraph = GPTScriptGraph;
})();
