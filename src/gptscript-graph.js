/* Deterministic, XSS-safe SVG Tool Graph renderer for parsed GPTScript ASTs.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptGraph) and Node (CommonJS). */
(() => {
  const Language = typeof module !== 'undefined' && module.exports ? require('./gptscript-language.js') : globalThis.GPTScriptLanguage;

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

  const SUBTITLE_CHARS = 34;
  const INTERPRETER_CHARS = 14;
  const localId = tool => `local:${tool.index}`;

  /** The graph node of a tool the script defines. */
  function localNode(tool) {
    const paramCount = Object.keys(tool.params).length;
    const badges = [
      tool.index === 0 && 'Entry',
      tool.chat && 'Chat',
      tool.jsonResponse && 'JSON',
      Language.shebangLabel(tool.kind) ?? (tool.kind === 'unsupported' && '#!' + truncate(tool.interpreter || 'cli', INTERPRETER_CHARS)),
      paramCount > 0 && `${paramCount} param${paramCount === 1 ? '' : 's'}`,
    ];
    return {
      id: localId(tool),
      label: tool.displayName,
      subtitle: truncate(tool.description || tool.body || 'Prompt tool', SUBTITLE_CHARS),
      kind: tool.kind,
      isEntry: tool.index === 0,
      line: tool.startLine,
      badges: badges.filter(Boolean),
    };
  }

  // How to show a referenced tool that the script does not define, by the reference's kind.
  const OUTSIDE = {
    sys: { kind: 'sys', subtitle: 'Built-in system tool', badges: ['sys.*'] },
    external: { kind: 'external', subtitle: 'External CLI tool', badges: ['CLI'] },
    local: { kind: 'missing', subtitle: 'Undefined local tool', badges: ['Missing'] },
  };

  function buildGraphModel(parsed) {
    if (!parsed?.tools?.length) return { nodes: [], edges: [] };
    const nodes = new Map(parsed.tools.map(tool => [localId(tool), localNode(tool)]));
    const edges = [];

    function targetId(ref) {
      const target = ref.kind === 'local' && parsed.byName.get(ref.target.toLowerCase());
      if (target) return localId(target);
      const id = `${ref.kind}:${ref.target.toLowerCase()}`;
      if (!nodes.has(id)) nodes.set(id, { id, label: ref.target, isEntry: false, line: ref.line, ...OUTSIDE[ref.kind] });
      return id;
    }

    for (const tool of parsed.tools) {
      for (const { field, kind, gives, label } of Language.RELATIONS) {
        for (const ref of tool[field]) {
          edges.push({
            from: localId(tool),
            to: targetId(ref),
            kind,
            context: gives === 'context',
            label: ref.alias === ref.target ? label : `as ${ref.alias}`,
          });
        }
      }
    }
    return { nodes: [...nodes.values()], edges };
  }

  // Sizes in SVG units.
  const NODE_W = 228;
  const NODE_H = 82;
  const H_GAP = 32;
  const V_GAP = 56;
  const PAD_X = 36;
  const PAD_Y = 32;
  const LEGEND_H = 24;
  const MIN_SIZE = { width: 440, height: 220 };
  const EMPTY_SIZE = { width: 480, height: 220 };

  const CONTEXT_COLOR = '#157f6e';
  const TOOL_COLOR = '#4a5a7a';

  function svgText({ x, y, size, fill, weight, middle }, text) {
    const attributes = [
      `x="${x}" y="${y}"`,
      middle && 'text-anchor="middle"',
      `font-family="Inter,system-ui,sans-serif" font-size="${size}"`,
      weight && `font-weight="${weight}"`,
      `fill="${fill}"`,
    ];
    return `<text ${attributes.filter(Boolean).join(' ')}>${esc(text)}</text>`;
  }

  function svgOpen({ width, height }, label) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${label}">`;
  }

  /** The nodes in rows, by how many references away from the entry tool they are; unreachable ones come last. */
  function rowsByDistance(nodes, edges) {
    const distance = new Map([[nodes[0].id, 0]]);
    for (const [id, depth] of distance) {
      for (const { from, to } of edges) if (from === id && !distance.has(to)) distance.set(to, depth + 1);
    }
    const last = Math.max(...distance.values()) + 1;
    const rows = Array.from({ length: last + 1 }, () => []);
    for (const node of nodes) rows[distance.get(node.id) ?? last].push(node);
    return rows.filter(row => row.length);
  }

  /** Where each node goes, centered in its row, and the size of the whole graph. */
  function layOut(rows, { minWidth, minHeight }) {
    const rowWidth = row => row.length * NODE_W + (row.length - 1) * H_GAP;
    const width = Math.max(minWidth, Math.max(...rows.map(rowWidth)) + PAD_X * 2);
    const height = Math.max(minHeight, rows.length * NODE_H + (rows.length - 1) * V_GAP + PAD_Y * 2 + LEGEND_H);
    const positions = new Map(rows.flatMap((row, rowIndex) => {
      const startX = (width - rowWidth(row)) / 2;
      const y = PAD_Y + rowIndex * (NODE_H + V_GAP);
      return row.map((node, column) => [node.id, { x: Math.round(startX + column * (NODE_W + H_GAP)), y, node }]);
    }));
    return { width, height, positions };
  }

  // An edge's path and the place for its label: a loop beside the node, a curve down, or one that bends aside to go up.
  const LOOP = { top: 24, bottom: 18, bulge: 34, slope: 10, label: 30 };
  const BEND = 40;
  const ARROW_GAP = 2;
  const LABEL_LIFT = 4;

  function loopPath({ x, y }) {
    const side = x + NODE_W;
    const start = y + LOOP.top;
    const end = y + NODE_H - LOOP.bottom;
    const out = side + LOOP.bulge;
    return { d: `M ${side} ${start} C ${out} ${start - LOOP.slope}, ${out} ${end + LOOP.slope}, ${side} ${end}`, x: side + LOOP.label, y: y + NODE_H / 2 };
  }

  function edgePath(from, to) {
    if (from === to) return loopPath(from);
    const startX = Math.round(from.x + NODE_W / 2);
    const endX = Math.round(to.x + NODE_W / 2);
    const middleX = (startX + endX) / 2;
    if (to.y > from.y) {
      const start = from.y + NODE_H;
      const end = to.y - ARROW_GAP;
      const middleY = Math.round((start + end) / 2);
      return { d: `M ${startX} ${start} C ${startX} ${middleY}, ${endX} ${middleY}, ${endX} ${end}`, x: Math.round(middleX), y: middleY - LABEL_LIFT };
    }
    const end = to.y + NODE_H + ARROW_GAP;
    const x = Math.round(middleX + (startX <= endX ? -BEND : BEND));
    const y = Math.round((from.y + end) / 2);
    return { d: `M ${startX} ${from.y} Q ${x} ${y} ${endX} ${end}`, x, y };
  }

  const EDGE_LABEL = { size: 10.5, weight: 600, middle: true, maxChars: 18 };

  function drawEdge(edge, positions) {
    const { d, x, y } = edgePath(positions.get(edge.from), positions.get(edge.to));
    const [stroke, dash, marker] = edge.context ? [CONTEXT_COLOR, ' stroke-dasharray="5 4"', 'gpt-arrow-ctx'] : [TOOL_COLOR, '', 'gpt-arrow'];
    const path = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.8"${dash} marker-end="url(#${marker})"/>`;
    return edge.label ? path + svgText({ ...EDGE_LABEL, x, y, fill: stroke }, truncate(edge.label, EDGE_LABEL.maxChars)) : path;
  }

  // Inside a node, from its top left corner.
  const HEADER = { height: 27, radius: 10, textX: 11, textY: 18, size: 12.5, weight: 700, maxChars: 24 };
  const SUBTITLE = { textX: 11, textY: 46, size: 11, fill: '#465570', maxChars: 33 };
  const BADGE = { x: 10, y: 56, height: 18, textY: 68.5, size: 10, weight: 600, gap: 6, minWidth: 36, charWidth: 6.4, padding: 12, maxChars: 12, most: 3, margin: 8 };

  function drawBadges({ x, y, node }, { badge, badgeText }) {
    const parts = [];
    let left = x + BADGE.x;
    for (const text of node.badges.slice(0, BADGE.most).map(label => truncate(label, BADGE.maxChars))) {
      const width = Math.max(BADGE.minWidth, text.length * BADGE.charWidth + BADGE.padding);
      if (left + width > x + NODE_W - BADGE.margin) break;
      parts.push(`<rect x="${Math.round(left)}" y="${y + BADGE.y}" width="${Math.round(width)}" height="${BADGE.height}" rx="${BADGE.height / 2}" fill="${badge}"/>`);
      parts.push(svgText({ ...BADGE, x: Math.round(left + width / 2), y: y + BADGE.textY, fill: badgeText, middle: true }, text));
      left += width + BADGE.gap;
    }
    return parts;
  }

  function drawNode(position) {
    const { x, y, node } = position;
    const palette = paletteFor(node);
    const dash = palette.dash ? ` stroke-dasharray="${palette.dash}"` : '';
    const { radius, height } = HEADER;
    const right = x + NODE_W;
    return [
      `<g class="gpt-node" data-line="${Number(node.line) || 1}" data-tool="${esc(node.label)}" style="cursor:pointer">`,
      `<rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="${radius}" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="1.75"${dash}/>`,
      `<path d="M ${x + radius} ${y} H ${right - radius} Q ${right} ${y} ${right} ${y + radius} V ${y + height} H ${x} V ${y + radius} Q ${x} ${y} ${x + radius} ${y} Z" fill="${palette.header}"/>`,
      svgText({ ...HEADER, x: x + HEADER.textX, y: y + HEADER.textY, fill: palette.headerText }, truncate(node.label, HEADER.maxChars)),
      svgText({ ...SUBTITLE, x: x + SUBTITLE.textX, y: y + SUBTITLE.textY }, truncate(node.subtitle, SUBTITLE.maxChars)),
      ...drawBadges(position, palette),
      '</g>',
    ].join('');
  }

  const EMPTY_GRAPH = [
    svgOpen(EMPTY_SIZE, 'Empty GPTScript graph'),
    `<rect width="${EMPTY_SIZE.width}" height="${EMPTY_SIZE.height}" fill="#f8f9fd" rx="12"/>`,
    svgText({ x: 240, y: 106, size: 16, weight: 600, fill: '#3a4a6b', middle: true }, 'Write a GPTScript to visualize its tools'),
    svgText({ x: 240, y: 132, size: 13, fill: '#687694', middle: true }, 'Separate multiple tools with --- on its own line'),
    '</svg>',
  ].join('');

  const arrow = (id, fill) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="${fill}"/></marker>`;
  const LEGEND = { x: PAD_X, size: 10.5, fill: '#6b7894' };
  const LEGEND_BOTTOM = 10;

  function renderToolGraph(parsed, { minWidth = MIN_SIZE.width, minHeight = MIN_SIZE.height } = {}) {
    const { nodes, edges } = buildGraphModel(parsed);
    if (!nodes.length) return { svg: EMPTY_GRAPH, ...EMPTY_SIZE, nodeCount: 0, edgeCount: 0 };
    const { width, height, positions } = layOut(rowsByDistance(nodes, edges), { minWidth, minHeight });
    const svg = [
      svgOpen({ width, height }, 'GPTScript tool graph'),
      '<defs>', arrow('gpt-arrow', TOOL_COLOR), arrow('gpt-arrow-ctx', CONTEXT_COLOR), '</defs>',
      `<rect width="${width}" height="${height}" fill="#f8f9fd"/>`,
      ...edges.map(edge => drawEdge(edge, positions)),
      ...[...positions.values()].map(drawNode),
      svgText({ ...LEGEND, y: height - LEGEND_BOTTOM }, 'Solid: Tools · Dashed: Context · Click any node to jump to source'),
      '</svg>',
    ].join('');
    return { svg, width, height, nodeCount: nodes.length, edgeCount: edges.length };
  }

  const GPTScriptGraph = { buildGraphModel, renderToolGraph };
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptGraph;
  else globalThis.GPTScriptGraph = GPTScriptGraph;
})();
