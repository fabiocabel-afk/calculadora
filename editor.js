/* MathTouch — documento da conta (árvore), cursor e diagramação na folha
 * A árvore é a "fonte da verdade": a escrita à mão e o teclado alteram a árvore,
 * e a folha é sempre redesenhada a partir dela (tudo alinhado na mesma linha).
 */
(function (root) {
  'use strict';

  const DIG = '0123456789';
  function newRow(parent) { return { t: 'row', items: [], parent: parent || null }; }
  function link(row, parent) {
    row.parent = parent || null;
    row.items.forEach(it => {
      it.parentRow = row;
      if (it.t === 'frac') { link(it.num, it); link(it.den, it); }
      else if (it.t === 'sqrt') { link(it.body, it); if (it.idx) link(it.idx, it); }
      else if (it.t === 'sup') link(it.body, it);
    });
    return row;
  }
  function rowsOf(n) { return n.t === 'frac' ? [n.num, n.den] : n.t === 'sqrt' ? (n.idx ? [n.idx, n.body] : [n.body]) : n.t === 'sup' ? [n.body] : []; }

  function serialize(row) {
    return row.items.map(it => {
      if (it.t === 'ch') return it.fixed ? { t: 'ch', c: it.c, fixed: it.fixed } : { t: 'ch', c: it.c };
      if (it.t === 'frac') return { t: 'frac', num: serialize(it.num), den: serialize(it.den) };
      if (it.t === 'sqrt') return { t: 'sqrt', body: serialize(it.body), idx: it.idx ? serialize(it.idx) : null };
      return { t: 'sup', body: serialize(it.body) };
    });
  }
  function deserialize(arr) {
    const row = newRow(null);
    (Array.isArray(arr) ? arr : []).forEach(o => {
      if (!o || typeof o !== 'object') return;
      if (o.t === 'ch' && typeof o.c === 'string') { const n = { t: 'ch', c: o.c }; if (o.fixed) n.fixed = o.fixed; row.items.push(n); }
      else if (o.t === 'frac') row.items.push({ t: 'frac', num: deserialize(o.num), den: deserialize(o.den) });
      else if (o.t === 'sqrt') row.items.push({ t: 'sqrt', body: deserialize(o.body), idx: o.idx ? deserialize(o.idx) : null });
      else if (o.t === 'sup') row.items.push({ t: 'sup', body: deserialize(o.body) });
    });
    return row;
  }
  // árvore -> itens do motor de cálculo
  function toItems(row) {
    return row.items.map(it => {
      if (it.t === 'ch') return { k: 'ch', c: it.c, sym: it._sym || { cls: it.c, x: 0, y: 0, w: 1, h: 1, fixed: it.fixed } };
      if (it.t === 'frac') return { k: 'frac', num: toItems(it.num), den: toItems(it.den) };
      if (it.t === 'sqrt') return { k: 'sqrt', body: toItems(it.body), idx: it.idx && it.idx.items.length ? toItems(it.idx) : null, empty: false };
      return { k: 'sup', body: toItems(it.body) };
    });
  }

  // opções de exibição (valem para todas as folhas)
  const OPC = { milhar: true };
  function Editor() { this.reset(); }
  Editor.prototype = {
    reset() { this.root = newRow(null); this.cur = { row: this.root, idx: 0 }; },
    isEmpty() { return this.root.items.length === 0; },
    toJSON() { return serialize(this.root); },
    load(arr) { this.root = link(deserialize(arr), null); this.cur = { row: this.root, idx: this.root.items.length }; },
    items() { return toItems(this.root); },
    setCursorAfter(node) { const r = node.parentRow; this.cur = { row: r, idx: r.items.indexOf(node) + 1 }; },
    setCursorIn(row, idx) { this.cur = { row, idx: idx == null ? row.items.length : idx }; },
    insertNode(node) { node.parentRow = this.cur.row; this.cur.row.items.splice(this.cur.idx, 0, node); this.cur.idx++; },
    insertAt(row, idx, node) { node.parentRow = row; row.items.splice(idx, 0, node); rowsOf(node).forEach(r => link(r, node)); return node; },
    // remove um nó; estruturas "se desfazem" mantendo o conteúdo
    removeNode(node) {
      const row = node.parentRow; if (!row) return;
      const i = row.items.indexOf(node); if (i < 0) return;
      const content = node.t === 'ch' ? [] : [].concat(...rowsOf(node).map(r => r.items));
      content.forEach(m => { m.parentRow = row; });
      row.items.splice(i, 1, ...content);
      if (this.cur.row === row && this.cur.idx > i) this.cur.idx = Math.max(i, this.cur.idx - 1 + content.length);
      if (!this.contains(this.cur.row)) this.cur = { row: this.root, idx: this.root.items.length };
      if (this.cur.idx > this.cur.row.items.length) this.cur.idx = this.cur.row.items.length;
    },
    contains(row) { let r = row; for (let i = 0; i < 200 && r; i++) { if (r === this.root) return true; const p = r.parent; if (!p) return false; r = p.parentRow; } return false; },
    // apaga potências vazias que não estão em uso
    cleanup() {
      const walk = row => {
        row.items = row.items.filter(it => !(it.t === 'sup' && it.body.items.length === 0 && this.cur.row !== it.body));
        row.items.forEach(it => { if (it.t === 'sqrt' && it.idx && it.idx.items.length === 0 && this.cur.row !== it.idx) it.idx = null; });
        row.items.forEach(it => rowsOf(it).forEach(walk));
      };
      walk(this.root);
      if (this.cur.idx > this.cur.row.items.length) this.cur.idx = this.cur.row.items.length;
    },
    key(k) {
      const c = this.cur;
      if (k === 'sqrt') {
        const n = { t: 'sqrt', idx: null }; n.body = newRow(n);
        this.insertNode(n); this.cur = { row: n.body, idx: 0 }; return;
      }
      if (k === 'nroot') { // raiz com índice (cúbica etc.): cursor começa no índice
        const n = { t: 'sqrt' }; n.body = newRow(n); n.idx = newRow(n);
        this.insertNode(n); this.cur = { row: n.idx, idx: 0 }; return;
      }
      if (k === 'pow' || k === 'sq') {
        const n = { t: 'sup' }; n.body = newRow(n);
        this.insertNode(n);
        if (k === 'sq') { const ch = { t: 'ch', c: '2', parentRow: n.body }; n.body.items.push(ch); return; }
        this.cur = { row: n.body, idx: 0 }; return;
      }
      if (k === 'frac') {
        const n = { t: 'frac' }; n.num = newRow(n); n.den = newRow(n);
        let j = c.idx;
        while (j > 0) { const it = c.row.items[j - 1]; if (it.t === 'ch' && (DIG.includes(it.c) || it.c === ',' || it.c === '.')) j--; else break; }
        const moved = c.row.items.splice(j, c.idx - j);
        c.idx = j;
        moved.forEach(m => { m.parentRow = n.num; n.num.items.push(m); });
        this.insertNode(n);
        this.cur = moved.length ? { row: n.den, idx: 0 } : { row: n.num, idx: 0 };
        return;
      }
      if (k === 'next') { this.moveRight(true); return; }
      if (k === 'right') { this.moveRight(false); return; }
      if (k === 'left') { this.moveLeft(); return; }
      if (k === 'back') { this.backspace(); return; }
      const n = { t: 'ch', c: k };
      if (k === 'x') n.fixed = 'var';
      this.insertNode(n);
    },
    exitTo(node) { const pr = node.parentRow; this.cur = { row: pr, idx: pr.items.indexOf(node) + 1 }; },
    moveRight(jump) {
      const c = this.cur;
      const p = c.row.parent;
      if (jump || c.idx >= c.row.items.length) {
        if (!p) { c.idx = c.row.items.length; return; }
        if (p.t === 'frac' && c.row === p.num) { this.cur = { row: p.den, idx: 0 }; return; }
        if (p.t === 'sqrt' && c.row === p.idx) { this.cur = { row: p.body, idx: 0 }; return; }
        this.exitTo(p); return;
      }
      const it = c.row.items[c.idx];
      if (it.t !== 'ch') { const r = it.t === 'frac' ? it.num : it.body; this.cur = { row: r, idx: 0 }; return; }
      c.idx++;
    },
    moveLeft() {
      const c = this.cur;
      if (c.idx > 0) {
        const it = c.row.items[c.idx - 1];
        if (it.t !== 'ch') { const r = it.t === 'frac' ? it.den : it.body; this.cur = { row: r, idx: r.items.length }; return; }
        c.idx--; return;
      }
      const p = c.row.parent;
      if (!p) return;
      if (p.t === 'frac' && c.row === p.den) { this.cur = { row: p.num, idx: p.num.items.length }; return; }
      const pr = p.parentRow; this.cur = { row: pr, idx: pr.items.indexOf(p) };
    },
    backspace() {
      const c = this.cur;
      if (c.idx > 0) {
        const it = c.row.items[c.idx - 1];
        if (it.t === 'ch') { c.row.items.splice(c.idx - 1, 1); c.idx--; return; }
        const rows = rowsOf(it);
        if (rows.every(r => r.items.length === 0)) { c.row.items.splice(c.idx - 1, 1); c.idx--; return; }
        const r = it.t === 'frac' ? (it.den.items.length ? it.den : it.num) : it.body;
        this.cur = { row: r, idx: r.items.length }; return;
      }
      const p = c.row.parent;
      if (!p) return;
      if (p.t === 'frac' && c.row === p.den) { this.cur = { row: p.num, idx: p.num.items.length }; return; }
      const pr = p.parentRow, pi = pr.items.indexOf(p);
      this.removeNode(p);
      this.cur = { row: pr, idx: pi };
    },

    // ---------- diagramação ----------
    /** posiciona tudo em (x0, baseline). Retorna { symbols, holes, caret, w, asc, desc } */
    layout(x0, baseline, size) {
      const out = { symbols: [], holes: [], caret: null };
      const box = this.measureRow(this.root, size);
      this.placeRow(this.root, box, x0, baseline, out);
      out.w = box.w; out.asc = box.asc; out.desc = box.desc;
      return out;
    },
    measure(size) { const b = this.measureRow(this.root, size); return { w: b.w, asc: b.asc, desc: b.desc }; },
    chMetrics(c, s) {
      const gap = 0.09 * s;
      if (DIG.includes(c)) return { w: 0.5 * s, asc: 0.72 * s, desc: 0, gap };
      if (c === 'x') return { w: 0.46 * s, asc: 0.5 * s, desc: 0, gap };
      if (c === '(' || c === ')') return { w: 0.26 * s, asc: 0.82 * s, desc: 0.18 * s, gap };
      if (c === '.' || c === ',') return { w: 0.12 * s, asc: 0.12 * s, desc: c === ',' ? 0.1 * s : 0, gap: 0.05 * s };
      if (c === '·') return { w: 0.14 * s, asc: 0.43 * s, desc: 0, gap: 0.12 * s };
      if (c === '%') return { w: 0.62 * s, asc: 0.72 * s, desc: 0, gap };
      if (c === '/') return { w: 0.34 * s, asc: 0.8 * s, desc: 0.1 * s, gap };
      return { w: 0.5 * s, asc: 0.62 * s, desc: 0, gap: 0.17 * s }; // + − × ÷ = :
    },
    measureRow(row, s) {
      const parts = []; let w = 0, asc = 0.72 * s, desc = 0; let prevAsc = 0.72 * s;
      // a linha "ativa" (com o cursor) ganha um espaço extra à direita para continuar escrevendo
      // (numerador/denominador não ganham: ficam centralizados no traço)
      const extra = (this.cur.row === row && row !== this.root && row.items.length && !(row.parent && row.parent.t === 'frac')) ? 0.55 * s : 0;
      if (!row.items.length) return { w: 0.62 * s, asc: 0.72 * s, desc: 0, parts, empty: true, s, extra: 0 };
      // separador de milhar (só na tela): depois de quais algarismos da parte inteira vai um pontinho
      const sepDepois = new Set();
      if (OPC.milhar) {
        let i = 0; const its = row.items;
        while (i < its.length) {
          if (!(its[i].t === 'ch' && DIG.includes(its[i].c))) { i++; continue; }
          let j = i; while (j < its.length && its[j].t === 'ch' && DIG.includes(its[j].c)) j++;
          const depoisDeVirgula = i > 0 && its[i - 1].t === 'ch' && (its[i - 1].c === ',' || its[i - 1].c === '.');
          const n = j - i;
          if (!depoisDeVirgula && n >= 4) for (let k = i; k < j - 1; k++) if ((j - 1 - k) % 3 === 0) sepDepois.add(its[k]);
          i = j;
        }
      }
      for (const it of row.items) {
        let m;
        if (it.t === 'ch') { const cm = this.chMetrics(it.c, s); m = { w: cm.w, asc: cm.asc, desc: cm.desc, padL: cm.gap, padR: cm.gap }; if (sepDepois.has(it)) { m.padR += 0.14 * s; m.sep = true; } }
        else if (it.t === 'frac') {
          const ss = Math.max(14, s * 0.82);
          const n = this.measureRow(it.num, ss), d = this.measureRow(it.den, ss);
          const bw = Math.max(n.w, d.w) + 0.3 * s;
          const axis = 0.34 * s, g = 0.16 * s;
          m = { w: bw, asc: axis + g + n.desc + n.asc, desc: Math.max(0, g + d.asc + d.desc - axis), n, d, axis, g, padL: 0.12 * s, padR: 0.12 * s };
        } else if (it.t === 'sqrt') {
          const b = this.measureRow(it.body, s);
          const ix = it.idx ? this.measureRow(it.idx, Math.max(12, s * 0.5)) : null;
          const lead = 0.6 * s, pre = ix ? Math.max(0, ix.w - 0.25 * s) : 0;
          m = { w: pre + lead + b.w + 0.14 * s, asc: Math.max(b.asc + 0.2 * s, ix ? 0.45 * s + ix.asc + ix.desc : 0), desc: b.desc + 0.06 * s, b, ix, lead, pre, padL: 0.1 * s, padR: 0.1 * s };
        } else if (it.t === 'sup') {
          const ss = Math.max(12, s * 0.6);
          const b = this.measureRow(it.body, ss);
          const raise = Math.max(0.46 * s, prevAsc - 0.3 * s);
          m = { w: b.w, asc: raise + b.asc, desc: 0, b, raise, padL: 0.02 * s, padR: 0.08 * s };
        }
        m.it = it; parts.push(m);
        w += m.padL + m.w + m.padR; asc = Math.max(asc, m.asc); desc = Math.max(desc, m.desc);
        prevAsc = m.asc;
      }
      // parênteses do tamanho do que eles envolvem (fração, raiz...)
      const fitParens = () => {
        const isP = (m, c) => m.it.t === 'ch' && m.it.c === c;
        const fit = (a, b) => {
          let A = 0.72 * s, D = 0;
          for (let k = a + 1; k < b; k++) { A = Math.max(A, parts[k].asc); D = Math.max(D, parts[k].desc); }
          A = Math.max(0.82 * s, A + 0.06 * s); D = Math.max(0.18 * s, D + 0.06 * s);
          const w = Math.min(0.5 * s, 0.26 * s + 0.08 * Math.max(0, A + D - s));
          [a, b].forEach(k => { if (k >= 0 && k < parts.length) { parts[k].asc = A; parts[k].desc = D; parts[k].w = w; } });
        };
        const st = [];
        parts.forEach((m, i) => { if (isP(m, '(')) st.push(i); else if (isP(m, ')')) { const j = st.pop(); fit(j == null ? -1 : j, i); } });
        st.forEach(j => fit(j, parts.length)); // "(" ainda aberto: cobre o resto da linha
        // expoente logo depois de um ")" grande sobe junto
        parts.forEach((m, i) => {
          if (m.it.t !== 'sup' || i === 0) return;
          const pa = parts[i - 1].asc;
          const raise = Math.max(0.46 * s, pa - 0.3 * s);
          m.raise = raise; m.asc = raise + m.b.asc;
        });
        w = 0; asc = 0.72 * s; desc = 0;
        parts.forEach(m => { w += m.padL + m.w + m.padR; asc = Math.max(asc, m.asc); desc = Math.max(desc, m.desc); });
      };
      if (parts.some(m => m.it.t === 'ch' && (m.it.c === '(' || m.it.c === ')'))) fitParens();
      return { w: w + extra, asc, desc, parts, s, extra };
    },
    placeRow(row, box, x, base, out) {
      const s = box.s;
      const caretAt = (cx) => ({ x: cx, top: base - 0.8 * s, bot: base + 0.12 * s });
      row._box = { x, y: base - box.asc, w: box.w, h: box.asc + box.desc, base, s };
      if (box.empty) {
        out.holes.push({ x, y: base - 0.72 * s, w: 0.62 * s, h: 0.72 * s, row });
        if (this.cur.row === row) out.caret = caretAt(x + 0.31 * s);
        return;
      }
      let cx = x;
      if (this.cur.row === row && this.cur.idx === 0) out.caret = caretAt(cx);
      box.parts.forEach((m, i) => {
        cx += m.padL;
        const it = m.it;
        it._box = { x: cx, y: base - m.asc, w: m.w, h: m.asc + m.desc, s, base };
        if (it.t === 'ch') {
          this.emitChar(it, cx, base, s, m, out);
          if (m.sep) (out.seps = out.seps || []).push({ x: cx + m.w + m.padR / 2 - 0.035 * s, y: base - 0.07 * s, r: 0.035 * s });
        }
        else if (it.t === 'frac') {
          const barY = base - m.axis;
          out.symbols.push({ cls: '-', x: cx, y: barY - 1, w: m.w, h: 2, node: it, bar: true });
          it._barY = barY;
          this.placeRow(it.num, m.n, cx + (m.w - m.n.w) / 2, barY - m.g - m.n.desc, out);
          this.placeRow(it.den, m.d, cx + (m.w - m.d.w) / 2, barY + m.g + m.d.asc, out);
        } else if (it.t === 'sqrt') {
          const rx = cx + m.pre;
          const top = base - m.b.asc - 0.2 * s, h = m.b.asc + 0.2 * s + m.desc;
          out.symbols.push({ cls: '√', x: rx, y: top, w: m.w - m.pre, h, node: it });
          if (m.ix) this.placeRow(it.idx, m.ix, cx, top + 0.5 * h - m.ix.desc - 0.08 * s, out);
          this.placeRow(it.body, m.b, rx + m.lead, base, out);
        } else if (it.t === 'sup') {
          this.placeRow(it.body, m.b, cx, base - m.raise, out);
        }
        cx += m.w + m.padR;
        if (this.cur.row === row && this.cur.idx === i + 1) out.caret = caretAt(cx - m.padR / 2);
      });
    },
    emitChar(it, x, base, s, m, out) {
      const c = it.c;
      let sym;
      if (c === '-') sym = { cls: '-', x, y: base - 0.36 * s - 1, w: m.w, h: 2 };
      else if (c === '=') sym = { cls: '=', x, y: base - 0.48 * s, w: m.w, h: 0.24 * s };
      else if (c === '+' || c === '×' || c === '÷' || c === ':') sym = { cls: c, x: x + 0.04 * s, y: base - 0.6 * s, w: m.w - 0.08 * s, h: 0.48 * s };
      else if (c === '·') sym = { cls: c, x, y: base - 0.43 * s, w: m.w, h: 0.14 * s };
      else sym = { cls: c, x, y: base - m.asc, w: m.w, h: m.asc + m.desc };
      if (it.fixed) sym.fixed = it.fixed;
      sym.node = it; it._sym = sym;
      out.symbols.push(sym);
    }
  };

  const API = { Editor, newRow, link, rowsOf, toItems, serialize, deserialize, opcoes: OPC };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CalcEditor = API;
})(typeof window !== 'undefined' ? window : globalThis);
