/* Calc à Mão — modo teclado: árvore da expressão digitada e posicionamento na folha */
(function (root) {
  'use strict';

  const DIG = '0123456789';
  function newRow(parent) { return { t: 'row', items: [], parent: parent || null }; }

  function Editor() { this.reset(); }
  Editor.prototype = {
    reset() { this.root = newRow(null); this.cur = { row: this.root, idx: 0 }; },
    isEmpty() { return this.root.items.length === 0; },
    insertNode(node) { node.parentRow = this.cur.row; this.cur.row.items.splice(this.cur.idx, 0, node); this.cur.idx++; },
    key(k) {
      const c = this.cur;
      if (k === 'sqrt') {
        const n = { t: 'sqrt' }; n.body = newRow(n);
        this.insertNode(n); this.cur = { row: n.body, idx: 0 }; return;
      }
      if (k === 'pow' || k === 'sq') {
        const n = { t: 'sup' }; n.body = newRow(n);
        this.insertNode(n);
        if (k === 'sq') { const ch = { t: 'ch', c: '2', parentRow: n.body }; n.body.items.push(ch); return; }
        this.cur = { row: n.body, idx: 0 }; return;
      }
      if (k === 'frac') {
        const n = { t: 'frac' }; n.num = newRow(n); n.den = newRow(n);
        // número imediatamente antes do cursor vira numerador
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
      // caractere simples
      this.insertNode({ t: 'ch', c: k });
    },
    exitTo(node) { const pr = node.parentRow; this.cur = { row: pr, idx: pr.items.indexOf(node) + 1 }; },
    moveRight(jump) {
      const c = this.cur;
      if (c.idx < c.row.items.length) {
        const it = c.row.items[c.idx];
        if (!jump && it.t !== 'ch') { // entra na estrutura
          this.cur = { row: it.t === 'frac' ? it.num : it.body, idx: 0 }; return;
        }
        if (jump) { // "próximo": sai da estrutura atual
          const p = c.row.parent;
          if (!p) { c.idx = c.row.items.length; return; }
          if (p.t === 'frac' && c.row === p.num) { this.cur = { row: p.den, idx: 0 }; return; }
          this.exitTo(p); return;
        }
        c.idx++; return;
      }
      const p = c.row.parent;
      if (!p) return;
      if (p.t === 'frac' && c.row === p.num) { this.cur = { row: p.den, idx: 0 }; return; }
      this.exitTo(p);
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
        // estrutura: entra nela pelo fim (se vazia, apaga)
        const rows = it.t === 'frac' ? [it.num, it.den] : [it.body];
        if (rows.every(r => r.items.length === 0)) { c.row.items.splice(c.idx - 1, 1); c.idx--; return; }
        const r = it.t === 'frac' ? (it.den.items.length ? it.den : it.num) : it.body;
        this.cur = { row: r, idx: r.items.length }; return;
      }
      const p = c.row.parent;
      if (!p) return false;
      if (p.t === 'frac' && c.row === p.den) { this.cur = { row: p.num, idx: p.num.items.length }; return; }
      const rows = p.t === 'frac' ? [p.num, p.den] : [p.body];
      const pr = p.parentRow, pi = pr.items.indexOf(p);
      if (rows.every(r => r.items.length === 0)) { pr.items.splice(pi, 1); this.cur = { row: pr, idx: pi }; return; }
      // desfaz a estrutura, mantendo o conteúdo
      const content = [].concat(...rows.map(r => r.items));
      content.forEach(m => { m.parentRow = pr; });
      pr.items.splice(pi, 1, ...content);
      this.cur = { row: pr, idx: pi };
    },

    // ---------- posicionamento ----------
    /** retorna { symbols, holes, caret, w, asc, desc } posicionado em (x0, baseline) */
    layout(x0, baseline, size) {
      const out = { symbols: [], holes: [], caret: null };
      const box = this.measureRow(this.root, size);
      this.placeRow(this.root, box, x0, baseline, out);
      out.w = box.w; out.asc = box.asc; out.desc = box.desc;
      return out;
    },
    chMetrics(c, s) {
      const gap = 0.1 * s;
      if (DIG.includes(c)) return { w: 0.5 * s, asc: 0.72 * s, desc: 0, gap };
      if (c === 'x') return { w: 0.46 * s, asc: 0.5 * s, desc: 0, gap };
      if (c === '(' || c === ')') return { w: 0.26 * s, asc: 0.82 * s, desc: 0.18 * s, gap };
      if (c === '.' || c === ',') return { w: 0.12 * s, asc: 0.12 * s, desc: c === ',' ? 0.1 * s : 0, gap };
      if (c === '%') return { w: 0.62 * s, asc: 0.72 * s, desc: 0, gap };
      return { w: 0.5 * s, asc: 0.62 * s, desc: 0, gap: 0.18 * s, op: true }; // + − × ÷ =
    },
    measureRow(row, s) {
      const parts = []; let w = 0, asc = 0.72 * s, desc = 0; let prevAsc = 0.72 * s;
      if (!row.items.length) return { w: 0.5 * s, asc: 0.72 * s, desc: 0, parts, empty: true, s };
      for (const it of row.items) {
        let m;
        if (it.t === 'ch') { const cm = this.chMetrics(it.c, s); m = { w: cm.w, asc: cm.asc, desc: cm.desc, padL: cm.gap, padR: cm.gap }; }
        else if (it.t === 'frac') {
          const ss = Math.max(16, s * 0.82);
          const n = this.measureRow(it.num, ss), d = this.measureRow(it.den, ss);
          const bw = Math.max(n.w, d.w) + 0.3 * s;
          const axis = 0.34 * s, g = 0.16 * s;
          m = { w: bw, asc: axis + g + n.desc + n.asc, desc: Math.max(0, g + d.asc + d.desc - axis), n, d, axis, g, padL: 0.12 * s, padR: 0.12 * s };
        } else if (it.t === 'sqrt') {
          const b = this.measureRow(it.body, s);
          const lead = 0.6 * s;
          m = { w: lead + b.w + 0.14 * s, asc: b.asc + 0.2 * s, desc: b.desc + 0.06 * s, b, lead, padL: 0.1 * s, padR: 0.1 * s };
        } else if (it.t === 'sup') {
          const ss = Math.max(13, s * 0.6);
          const b = this.measureRow(it.body, ss);
          const raise = Math.max(0.46 * s, prevAsc - 0.3 * s);
          m = { w: b.w, asc: raise + b.asc, desc: 0, b, raise, padL: 0.02 * s, padR: 0.08 * s };
        }
        m.it = it; parts.push(m);
        w += m.padL + m.w + m.padR; asc = Math.max(asc, m.asc); desc = Math.max(desc, m.desc);
        prevAsc = m.asc;
      }
      return { w, asc, desc, parts, s };
    },
    placeRow(row, box, x, base, out) {
      const s = box.s;
      const caretAt = (cx) => ({ x: cx, top: base - 0.8 * s, bot: base + 0.12 * s });
      if (box.empty) {
        out.holes.push({ x, y: base - 0.72 * s, w: 0.5 * s, h: 0.72 * s });
        if (this.cur.row === row) out.caret = caretAt(x + 0.25 * s);
        return;
      }
      let cx = x;
      if (this.cur.row === row && this.cur.idx === 0) out.caret = caretAt(cx);
      box.parts.forEach((m, i) => {
        cx += m.padL;
        const it = m.it;
        if (it.t === 'ch') this.emitChar(it.c, cx, base, s, m, out);
        else if (it.t === 'frac') {
          const barY = base - m.axis;
          out.symbols.push({ cls: '-', x: cx, y: barY - 1, w: m.w, h: 2 });
          this.placeRow(it.num, m.n, cx + (m.w - m.n.w) / 2, barY - m.g - m.n.desc, out);
          this.placeRow(it.den, m.d, cx + (m.w - m.d.w) / 2, barY + m.g + m.d.asc, out);
        } else if (it.t === 'sqrt') {
          const top = base - m.asc, h = m.asc + m.desc;
          out.symbols.push({ cls: '√', x: cx, y: top, w: m.w, h });
          this.placeRow(it.body, m.b, cx + m.lead, base, out);
        } else if (it.t === 'sup') {
          this.placeRow(it.body, m.b, cx, base - m.raise, out);
        }
        cx += m.w + m.padR;
        if (this.cur.row === row && this.cur.idx === i + 1) out.caret = caretAt(cx - m.padR / 2);
      });
    },
    emitChar(c, x, base, s, m, out) {
      let sym;
      if (c === '-') sym = { cls: '-', x, y: base - 0.36 * s - 1, w: m.w, h: 2 };
      else if (c === '=') sym = { cls: '=', x, y: base - 0.48 * s, w: m.w, h: 0.24 * s };
      else if (c === '+' || c === '×' || c === '÷') sym = { cls: c, x: x + 0.04 * s, y: base - 0.6 * s, w: m.w - 0.08 * s, h: 0.48 * s };
      else sym = { cls: c, x, y: base - m.asc, w: m.w, h: m.asc + m.desc };
      if (c === 'x') sym.fixed = 'var';
      out.symbols.push(sym);
    }
  };

  const API = { Editor };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CalcEditor = API;
})(typeof window !== 'undefined' ? window : globalThis);
