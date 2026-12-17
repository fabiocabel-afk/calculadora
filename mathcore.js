/* MathTouch — leitura 2D (frações, raízes, potências) e motor de cálculo */
(function (root) {
  'use strict';

  const DIG = '0123456789';
  const isDigit = c => DIG.includes(c);
  const cxOf = s => s.x + s.w / 2, cyOf = s => s.y + s.h / 2;

  function median(a) { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }
  function refHeight(syms) {
    const hs = syms.filter(s => isDigit(s.cls) || s.cls === 'x').map(s => s.h);
    return hs.length ? Math.max(16, median(hs)) : 56;
  }

  // ================= leitura 2D =================
  /**
   * syms: [{id, cls, x, y, w, h, fixed?}]
   * retorna { items, roles }  — items: árvore {k:'ch'|'frac'|'sqrt'|'sup'}
   */
  function layout(syms) {
    const refH = refHeight(syms);
    const roles = {};
    const items = parseRegion(syms.slice(), refH, roles);
    return { items, roles, refH };
  }

  function union(list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of list) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.w); y1 = Math.max(y1, s.y + s.h); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function parseRegion(pool, refH, roles) {
    if (!pool.length) return [];
    // contêineres: barras de fração e raízes — maiores primeiro
    const conts = pool.filter(s => s.cls === '-' || s.cls === '√').sort((a, b) => b.w - a.w);
    for (const c of conts) {
      if (!pool.includes(c)) continue;
      if (c.cls === '-') {
        const tol = 0.12 * c.w + 0.05 * refH;
        const inCol = s => s !== c && !s.isComposite_eq && cxOf(s) > c.x - tol && cxOf(s) < c.x + c.w + tol;
        const ccy = cyOf(c);
        const above = pool.filter(s => inCol(s) && s.y + s.h <= ccy + 0.15 * refH && cyOf(s) < ccy);
        const below = pool.filter(s => inCol(s) && s.y >= ccy - 0.15 * refH && cyOf(s) > ccy);
        if (!above.length || !below.length) continue;
        // símbolos da coluna devem ser no máximo da largura da barra (aprox.)
        const gapA = Math.min(...above.map(s => ccy - (s.y + s.h)));
        const gapB = Math.min(...below.map(s => s.y - ccy));
        if (gapA > 1.3 * refH || gapB > 1.3 * refH) continue;
        const sub = above.concat(below, [c]);
        pool = pool.filter(s => !sub.includes(s));
        const bb = union(sub);
        roles[c.id] = 'frac';
        pool.push(Object.assign(bb, { k: 'frac', comp: true, bar: c, num: parseRegion(above, refH, roles), den: parseRegion(below, refH, roles) }));
      } else {
        const r = c;
        const startX = r.x + Math.min(0.42 * r.h, 0.5 * r.w, 0.9 * refH);
        const body = pool.filter(s => s !== r && cxOf(s) > startX && cxOf(s) < r.x + r.w + 0.1 * refH &&
          cyOf(s) > r.y - 0.1 * r.h && cyOf(s) < r.y + r.h * 1.08);
        const idx = pool.filter(s => s !== r && !body.includes(s) && !s.comp && isDigit(s.cls) &&
          s.x + s.w < r.x + 0.45 * r.h && s.x < r.x + 0.18 * r.h && s.x > r.x - 0.7 * r.h && s.y + s.h < r.y + 0.72 * r.h && s.h < 0.62 * r.h && s.y > r.y - 0.4 * r.h);
        const sub = body.concat(idx, [r]);
        pool = pool.filter(s => !sub.includes(s));
        const bb = union(sub);
        pool.push(Object.assign(bb, { k: 'sqrt', comp: true, rad: r, idx: idx.length ? parseRegion(idx, refH, roles) : null, body: parseRegion(body, refH, roles), empty: !body.length }));
      }
    }
    // linha de base, com expoentes
    pool.sort((a, b) => a.x - b.x);
    const out = [];
    let base = null;
    for (let i = 0; i < pool.length; i++) {
      const it = pool[i];
      if (base && isRaised(it, base, refH)) {
        const run = [it];
        while (i + 1 < pool.length && isRaised(pool[i + 1], base, refH)) run.push(pool[++i]);
        out.push({ k: 'sup', body: parseRegion(run, refH * 0.6, roles) });
        continue;
      }
      out.push(toItem(it));
      base = isOperandEnd(it) ? it : null;
    }
    return out;
  }
  function toItem(s) {
    if (s.comp) return s; // frac / sqrt
    return { k: 'ch', c: s.cls, sym: s };
  }
  function isOperandEnd(s) { return s.comp || isDigit(s.cls) || s.cls === 'x' || s.cls === ')' ; }
  function isRaised(it, base, refH) {
    if (it.cls === '=' || it.cls === '.' || it.cls === ',') return false;
    const top = base.y, h = base.h;
    const hs = base.cls === 'x' ? Math.max(h, 0.8 * refH) : h; // x minúsculo é mais baixo que os dígitos
    if (it.comp) return cyOf(it) < top + 0.3 * h && it.y + it.h < top + 0.9 * h;
    if (it.cls === '-') return cyOf(it) < top + 0.22 * h && it.w < 0.9 * hs;
    return cyOf(it) < top + 0.32 * h && it.y + it.h < top + 0.74 * h && it.h < 0.82 * hs;
  }

  // ================= tokens e análise =================
  // decide papel do "x" (variável ou multiplicação) e monta tokens
  function tokenize(items, ctx) {
    const toks = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.k === 'frac') { toks.push({ t: 'frac', num: it.num, den: it.den }); continue; }
      if (it.k === 'sqrt') { toks.push({ t: 'sqrt', idx: it.idx, body: it.body, empty: it.empty }); continue; }
      if (it.k === 'sup') { toks.push({ t: 'sup', body: it.body }); continue; }
      const c = it.c;
      if (isDigit(c) || ((c === '.' || c === ',') && i + 1 < items.length && items[i + 1].k === 'ch' && isDigit(items[i + 1].c))) {
        let s = '';
        while (i < items.length && items[i].k === 'ch' && (isDigit(items[i].c) || items[i].c === '.' || items[i].c === ',')) { s += items[i].c; i++; }
        i--;
        toks.push({ t: 'num', s });
        continue;
      }
      if (c === 'x') { toks.push({ t: 'x', sym: it.sym }); continue; }
      if (c === '(' || c === ')') { toks.push({ t: c }); continue; }
      if (c === '+') toks.push({ t: '+' });
      else if (c === '-') toks.push({ t: '-' });
      else if (c === '×' || c === '·' || c === '*') toks.push({ t: '*' });
      else if (c === '÷' || c === '/' || c === ':') toks.push({ t: '/' });
      else if (c === '%') toks.push({ t: '%' });
      else if (c === '=') toks.push({ t: '=' });
      else if (c === '√') toks.push({ t: 'sqrt', idx: null, body: [], empty: true });
      else if (c === '.' || c === ',') toks.push({ t: 'num', s: '0' + c }); // ponto solto
    }
    return toks;
  }

  function parseNumber(s) {
    let t = s;
    const nc = (t.match(/,/g) || []).length, np = (t.match(/\./g) || []).length;
    if (nc && np) { t = t.replace(/\./g, '').replace(',', '.'); }
    else if (nc === 1) t = t.replace(',', '.');
    // um ponto só, com 3 algarismos depois e não começando por 0: separador de milhar (564.658 = 564 mil)
    else if (np === 1 && /^[1-9]\d{0,2}\.\d{3}$/.test(t)) t = t.replace('.', '');
    else if (np > 1) t = t.replace(/\./g, '');
    else if (nc > 1) t = t.replace(/,/g, '');
    if (t === '.' || t === '') return NaN;
    if (t.endsWith('.')) t = t.slice(0, -1);
    return parseFloat(t);
  }

  // ---------- polinômios em x ----------
  const P = {
    c: v => [v],
    x: () => [0, 1],
    trim(p) { const q = p.slice(); while (q.length > 1 && Math.abs(q[q.length - 1]) < 1e-12) q.pop(); return q; },
    deg(p) { return P.trim(p).length - 1; },
    isConst(p) { return P.deg(p) === 0; },
    add(a, b) { const n = Math.max(a.length, b.length), r = []; for (let i = 0; i < n; i++) r.push((a[i] || 0) + (b[i] || 0)); return P.trim(r); },
    neg(a) { return a.map(v => -v); },
    sub(a, b) { return P.add(a, P.neg(b)); },
    mul(a, b) { const r = new Array(a.length + b.length - 1).fill(0); for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) r[i + j] += a[i] * b[j]; return P.trim(r); },
    scale(a, k) { return a.map(v => v * k); }
  };

  // ---------- frações com x: valor = v / d (d só existe quando há x no denominador) ----------
  const Dn = o => o.d || [1];
  const cst = o => P.isConst(o.v) && !o.d;
  function rac(v, d, base) {
    // tira o x que está em cima e embaixo ao mesmo tempo (x·2 / x·5 → 2/5); denominador número → divide
    v = P.trim(v); d = P.trim(d);
    while (v.length > 1 && d.length > 1 && Math.abs(v[0]) < 1e-12 && Math.abs(d[0]) < 1e-12) { v = v.slice(1); d = d.slice(1); }
    const o = Object.assign({}, base || {});
    if (P.isConst(d)) { if (Math.abs(d[0]) < 1e-300) throw new CalcError('divisão por zero'); o.v = P.scale(v, 1 / d[0]); delete o.d; }
    else { o.v = v; o.d = d; }
    return o;
  }
  const evalP = (p, x) => p.reduceRight((a, c) => a * x + c, 0);

  class CalcError extends Error { constructor(msg, kind) { super(msg); this.kind = kind || 'erro'; } }

  function Parser(toks, opts) { this.t = toks; this.i = 0; this.opts = opts; }
  Parser.prototype = {
    peek() { return this.t[this.i]; },
    next() { return this.t[this.i++]; },
    startsPrimary(tk) { return tk && (tk.t === 'num' || (tk.t === 'x' && this.opts.xRole(tk) === 'var') || tk.t === '(' || tk.t === 'frac' || tk.t === 'sqrt'); },
    expr() {
      let v = this.term();
      for (;;) {
        const tk = this.peek();
        if (!tk || (tk.t !== '+' && tk.t !== '-')) return v;
        this.next();
        if (!this.peek()) throw new CalcError('incompleta', 'inc');
        const r = this.term();
        if (r.pct) {
          if (!cst(r)) throw new CalcError('percentual com x');
          const f = tk.t === '+' ? 1 + r.v[0] / 100 : 1 - r.v[0] / 100;
          v = { v: P.scale(v.v, f), d: v.d, txt: v.txt + (tk.t === '+' ? ' + ' : ' − ') + r.txt };
        } else if (!v.d && !r.d) {
          v = { v: tk.t === '+' ? P.add(v.v, r.v) : P.sub(v.v, r.v), txt: v.txt + (tk.t === '+' ? ' + ' : ' − ') + r.txt };
        } else {
          const a = P.mul(v.v, Dn(r)), b = P.mul(r.v, Dn(v));
          v = rac(tk.t === '+' ? P.add(a, b) : P.sub(a, b), P.mul(Dn(v), Dn(r)), { txt: v.txt + (tk.t === '+' ? ' + ' : ' − ') + r.txt });
        }
      }
    },
    term() {
      let v = this.unary();
      for (;;) {
        const tk = this.peek();
        let op = null;
        if (tk && (tk.t === '*' || (tk.t === 'x' && this.opts.xRole(tk) === 'mul'))) { op = '*'; this.next(); }
        else if (tk && tk.t === '/') { op = '/'; this.next(); }
        else if (this.startsPrimary(tk)) op = 'imp';
        else return v;
        if (!this.peek()) throw new CalcError('incompleta', 'inc');
        const r = this.unary();
        const rv = r.pct ? P.scale(r.v, 1 / 100) : r.v;
        const lv = v.pct ? P.scale(v.v, 1 / 100) : v.v;
        if (op === '/') {
          if (cst(r)) {
            if (Math.abs(rv[0]) < 1e-300) throw new CalcError('divisão por zero');
            v = { v: P.scale(lv, 1 / rv[0]), d: v.d, txt: v.txt + ' ÷ ' + r.txt };
          } else {
            // x no denominador: guarda o que não pode dar zero
            this.opts.dens.push(rv);
            v = rac(P.mul(lv, Dn(r)), P.mul(Dn(v), rv), { txt: v.txt + ' ÷ ' + r.txt });
          }
        } else {
          const txt = v.txt + (op === '*' ? ' × ' : (needsDot(v.txt, r.txt) ? '·' : '')) + r.txt;
          v = (v.d || r.d) ? rac(P.mul(lv, rv), P.mul(Dn(v), Dn(r)), { txt }) : { v: P.mul(lv, rv), txt };
        }
      }
    },
    unary() {
      const tk = this.peek();
      if (tk && (tk.t === '-' || tk.t === '+')) {
        this.next();
        if (!this.peek()) throw new CalcError('incompleta', 'inc');
        const r = this.unary();
        return tk.t === '-' ? { v: P.neg(r.v), d: r.d, pct: r.pct, txt: '−' + r.txt } : r;
      }
      return this.power();
    },
    power() {
      let b = this.postfix();
      while (this.peek() && this.peek().t === 'sup') {
        const tk = this.next();
        const e = evalItems(tk.body, this.opts.sub());
        b = powV(b, e);
        while (this.peek() && this.peek().t === '%') { this.next(); b = { v: b.v, d: b.d, pct: true, txt: b.txt + '%' }; }
      }
      return b;
    },
    postfix() {
      let v = this.primary();
      while (this.peek() && this.peek().t === '%') { this.next(); v = { v: v.v, d: v.d, pct: true, txt: v.txt + '%' }; }
      return v;
    },
    primary() {
      const tk = this.next();
      if (!tk) throw new CalcError('incompleta', 'inc');
      if (tk.t === 'num') {
        const n = parseNumber(tk.s);
        if (isNaN(n)) throw new CalcError('número inválido');
        return { v: [n], txt: tk.s };
      }
      if (tk.t === 'x') {
        if (this.opts.xRole(tk) !== 'var') throw new CalcError('incompleta', 'inc');
        this.opts.usedX = true;
        return { v: P.x(), txt: 'x' };
      }
      if (tk.t === '(') {
        const v = this.expr();
        const c = this.next();
        const pv = v.pct ? P.scale(v.v, 1 / 100) : v.v;
        if (!c) return { v: pv, d: v.d, txt: '(' + v.txt }; // parêntese não fechado: tolera
        if (c.t !== ')') throw new CalcError('parênteses');
        return { v: pv, d: v.d, txt: '(' + v.txt + ')' };
      }
      if (tk.t === 'frac') {
        const n = evalItems(tk.num, this.opts.sub()), d = evalItems(tk.den, this.opts.sub());
        const txt = wrap(n.txt) + '/' + wrap(d.txt);
        if (cst(d)) {
          if (Math.abs(d.v[0]) < 1e-300) throw new CalcError('divisão por zero');
          return { v: P.scale(n.v, 1 / d.v[0]), d: n.d, txt };
        }
        this.opts.dens.push(d.v);
        return rac(P.mul(n.v, Dn(d)), P.mul(Dn(n), d.v), { txt });
      }
      if (tk.t === 'sqrt') {
        let body;
        if (tk.empty) { const r = this.power(); body = r; }
        else body = evalItems(tk.body, this.opts.sub());
        let n = 2, ntxt = '';
        if (tk.idx) { const iv = evalItems(tk.idx, this.opts.sub()); if (!cst(iv)) throw new CalcError('índice inválido'); n = iv.v[0]; ntxt = iv.txt; }
        if (!cst(body)) throw new CalcError('x dentro da raiz não é suportado');
        const a = body.v[0];
        let r;
        if (a < 0) {
          if (Number.isInteger(n) && n % 2 === 1) r = -Math.pow(-a, 1 / n);
          else throw new CalcError('raiz de número negativo');
        } else r = n === 2 ? Math.sqrt(a) : Math.pow(a, 1 / n);
        const pre = ntxt ? (ntxt === '3' ? '∛' : ntxt === '4' ? '∜' : ntxt + '√') : '√';
        return { v: [r], txt: pre + wrap(body.txt) };
      }
      if (tk.t === ')') throw new CalcError('parênteses');
      if (tk.t === 'sup') throw new CalcError('expoente sem base');
      if (tk.t === '=') throw new CalcError('incompleta', 'inc');
      throw new CalcError('incompleta', 'inc');
    }
  };
  function needsDot(a, b) { return /[0-9]$/.test(a) && /^[0-9]/.test(b); }
  function wrap(t) { return /^[0-9.,x]+$/.test(t) || /^\(.*\)$/.test(t) && balanced(t.slice(1, -1)) ? t : '(' + t + ')'; }
  function balanced(t) { let d = 0; for (const ch of t) { if (ch === '(') d++; else if (ch === ')') { d--; if (d < 0) return false; } } return d === 0; }
  const SUPS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '−': '⁻', 'x': 'ˣ' };
  function supTxt(t) { return /^[−\-]?[0-9x]+$/.test(t) ? t.split('').map(ch => SUPS[ch] || ch).join('') : '^(' + t + ')'; }

  function powV(b, e) {
    if (!cst(e)) throw new CalcError('expoente com x não é suportado');
    const ev = e.v[0];
    const bv = b.pct ? P.scale(b.v, 1 / 100) : b.v;
    const txt = wrapPow(b.txt) + supTxt(e.txt);
    if (b.d) {
      // (a/b)^n
      if (!Number.isInteger(ev) || Math.abs(ev) > 12) throw new CalcError('potência de x não suportada');
      let nu = [1], de = [1];
      for (let k = 0; k < Math.abs(ev); k++) { nu = P.mul(nu, bv); de = P.mul(de, b.d); }
      return ev >= 0 ? rac(nu, de, { txt }) : rac(de, nu, { txt });
    }
    if (P.isConst(bv)) {
      const a = bv[0];
      let r;
      if (a < 0 && !Number.isInteger(ev)) {
        // raiz ímpar de negativo (ex.: (-8)^(1/3))
        const inv = 1 / ev;
        if (Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) r = -Math.pow(-a, ev);
        else throw new CalcError('potência de negativo com expoente fracionário');
      } else r = Math.pow(a, ev);
      if (a === 0 && ev < 0) throw new CalcError('divisão por zero');
      return { v: [r], txt };
    }
    if (!Number.isInteger(ev) || Math.abs(ev) > 12) throw new CalcError('potência de x não suportada');
    let r = [1]; for (let k = 0; k < Math.abs(ev); k++) r = P.mul(r, bv);
    return ev >= 0 ? { v: r, txt } : rac([1], r, { txt }); // x⁻² = 1/x²
  }
  function wrapPow(t) { return /^[0-9.,x]+$/.test(t) || (/^\(.*\)$/.test(t) && balanced(t.slice(1, -1))) ? t : '(' + t + ')'; }

  function evalItems(items, opts) {
    const toks = tokenize(items, opts);
    if (!toks.length) throw new CalcError('incompleta', 'inc');
    const p = new Parser(toks, opts);
    const v = p.expr();
    if (p.i < toks.length) {
      const tk = toks[p.i];
      if (tk.t === ')') throw new CalcError('parênteses');
      throw new CalcError('incompleta', 'inc');
    }
    return { v: v.pct ? P.scale(v.v, 1 / 100) : v.v, d: v.d, txt: v.txt };
  }

  // ---------- raízes de polinômio ----------
  function solvePoly(p) {
    p = P.trim(p);
    const d = p.length - 1;
    if (d === 1) return { kind: 'lin', roots: [-p[0] / p[1]] };
    if (d === 2) {
      const [c, b, a] = p;
      const delta = b * b - 4 * a * c;
      const scale = Math.max(b * b, Math.abs(4 * a * c), 1e-300);
      if (Math.abs(delta) / scale < 1e-12) return { kind: 'quad', a, b, c, delta: 0, roots: [-b / (2 * a)] };
      if (delta > 0) { const s = Math.sqrt(delta); const r1 = (-b + s) / (2 * a), r2 = (-b - s) / (2 * a); return { kind: 'quad', a, b, c, delta, roots: [Math.min(r1, r2), Math.max(r1, r2)] }; }
      const re = -b / (2 * a), im = Math.sqrt(-delta) / (2 * Math.abs(a));
      return { kind: 'quad', a, b, c, delta, roots: [], complex: [re, im] };
    }
    // grau >= 3: Durand–Kerner
    const lead = p[d]; const q = p.map(v => v / lead);
    let z = []; for (let i = 0; i < d; i++) z.push({ re: Math.cos(2 * Math.PI * i / d + 0.4) * 0.9 ** i * 1.5, im: Math.sin(2 * Math.PI * i / d + 0.4) * 0.9 ** i * 1.5 });
    const cm = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
    const cd = (a, b) => { const den = b.re * b.re + b.im * b.im || 1e-300; return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den }; };
    const ev = zz => { let r = { re: 1, im: 0 }; for (let k = d - 1; k >= 0; k--) { r = cm(r, zz); r.re += q[k]; } return r; };
    for (let it = 0; it < 500; it++) {
      let delta = 0;
      z = z.map((zi, i) => {
        let den = { re: 1, im: 0 };
        z.forEach((zj, j) => { if (i !== j) den = cm(den, { re: zi.re - zj.re, im: zi.im - zj.im }); });
        const f = cd(ev(zi), den);
        delta = Math.max(delta, Math.hypot(f.re, f.im));
        return { re: zi.re - f.re, im: zi.im - f.im };
      });
      if (delta < 1e-14) break;
    }
    const real = z.filter(r => Math.abs(r.im) < 1e-7 * Math.max(1, Math.abs(r.re))).map(r => r.re).sort((a, b) => a - b);
    const uniq = []; for (const r of real) if (!uniq.length || Math.abs(uniq[uniq.length - 1] - r) > 1e-7) uniq.push(r);
    return { kind: 'poly', degree: d, roots: uniq };
  }

  // ================= cálculo completo =================
  function xRoleFactory(items, hasEq) {
    // decide se cada "x" é variável ou sinal de vezes
    const flat = items; // nível superior
    const map = new Map();
    function decide(it, prev, next) {
      const s = it.sym;
      if (s.fixed === 'var') return 'var';
      if (s.fixed === 'mul') return 'mul';
      const opndL = prev && (prev.k !== 'ch' || isDigit(prev.c) || prev.c === ')' || prev.c === '%' || prev.c === '.' || prev.c === ',');
      const opndR = next && (next.k === 'frac' || next.k === 'sqrt' || (next.k === 'ch' && (isDigit(next.c) || next.c === '(' || next.c === '√')));
      if (!opndL || !opndR) return 'var';
      // tamanho/posição: × costuma ser menor e centrado
      if (prev && prev.k === 'ch' && prev.sym) {
        const ref = prev.sym;
        const rel = (cyOf(s) - ref.y) / (ref.h || 1);
        const smallCentered = s.h < 0.78 * ref.h && rel > 0.3 && rel < 0.62 && (s.y + s.h) < ref.y + ref.h - 0.1 * ref.h;
        if (smallCentered) return 'mul';
      }
      return hasEq ? 'var' : 'mul';
    }
    function walk(list) {
      list.forEach((it, i) => {
        if (it.k === 'ch' && it.c === 'x') map.set(it.sym, decide(it, list[i - 1], list[i + 1]));
        if (it.k === 'frac') { walk(it.num); walk(it.den); }
        if (it.k === 'sqrt') { walk(it.body); if (it.idx) walk(it.idx); }
        if (it.k === 'sup') walk(it.body);
      });
    }
    walk(flat);
    return map;
  }

  function computeItems(items) {
    if (!items.length) return { status: 'empty' };
    // divide nos "="
    const parts = [[]];
    for (const it of items) { if (it.k === 'ch' && it.c === '=') parts.push([]); else parts[parts.length - 1].push(it); }
    while (parts.length > 1 && parts[parts.length - 1].length === 0) parts.pop();
    const hasEq = parts.length >= 2;
    const roles = xRoleFactory(items, hasEq);
    const mkOpts = () => { const o = { xRole: tk => roles.get(tk.sym) || 'var', usedX: false, dens: [] }; o.sub = () => o; return o; };
    const opts = mkOpts();
    const evals = [];
    for (const part of parts) {
      if (!part.length) return { status: 'inc', msg: 'incompleta', roles };
      try { evals.push(evalItems(part, opts)); }
      catch (e) { return { status: e.kind === 'inc' ? 'inc' : 'err', msg: e.message, roles }; }
    }
    let exprTxt = evals.map(e => e.txt).join(' = ');
    // milhar no texto da conta também (só na parte inteira: nada depois da vírgula)
    if (OPC.milhar) exprTxt = exprTxt.replace(/(^|[^\d,.])(\d{4,})/g, (m, a, d) => a + d.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
    const res = { exprTxt, roles };
    if (!hasEq) {
      const v = evals[0].v;
      if (!cst(evals[0])) return Object.assign(res, { status: 'needEq', msg: 'escreva "= 0" (ou outro valor) para resolver' });
      return Object.assign(res, { status: 'value', value: v[0] });
    }
    if (evals.length > 2) {
      // a = b = c → todas iguais?
      const ok = evals.every(e => cst(e)) && evals.every(e => Math.abs(e.v[0] - evals[0].v[0]) < 1e-9 * Math.max(1, Math.abs(evals[0].v[0])));
      return Object.assign(res, { status: 'check', ok });
    }
    // a/b = c/d  →  a·d − c·b = 0 (os valores de x que zeram um denominador não valem)
    const A0 = evals[0], B0 = evals[1];
    const diff = (A0.d || B0.d) ? P.sub(P.mul(A0.v, Dn(B0)), P.mul(B0.v, Dn(A0))) : P.sub(A0.v, B0.v);
    const proibidos = opts.dens.concat([Dn(A0), Dn(B0)]).filter(p => !P.isConst(p));
    const valeX = x => proibidos.every(p => Math.abs(evalP(p, x)) > 1e-9 * Math.max(1, Math.abs(x)));
    if (P.isConst(diff)) {
      if (opts.usedX) {
        return Object.assign(res, { status: Math.abs(diff[0]) < 1e-9 ? 'allx' : 'nosol' });
      }
      const L = evals[0].v[0], R = evals[1].v[0];
      return Object.assign(res, { status: 'check', ok: Math.abs(L - R) <= 1e-9 * Math.max(1, Math.abs(L), Math.abs(R)), left: L });
    }
    const sol = solvePoly(diff);
    if (proibidos.length && sol.roots) {
      const antes = sol.roots.length;
      sol.roots = sol.roots.filter(valeX);
      sol.excl = antes - sol.roots.length;
      if (!sol.roots.length && antes) return Object.assign(res, { status: 'nosol' });
      if (sol.excl && sol.kind === 'quad') sol.kind = 'lin';
    }
    return Object.assign(res, { status: 'eq', sol, racional: proibidos.length > 0 });
  }

  // ---------- formatação pt-BR ----------
  function clean(n) { if (Math.abs(n) < 1e-13) return 0; const r = parseFloat(n.toPrecision(12)); return Object.is(r, -0) ? 0 : r; }
  const OPC = { milhar: true };
  function fmt(n) {
    if (!isFinite(n)) return n > 0 ? '∞' : n < 0 ? '−∞' : 'indefinido';
    n = clean(n);
    const a = Math.abs(n);
    if (a !== 0 && (a >= 1e15 || a < 1e-9)) {
      const [m, e] = n.toExponential(8).split('e');
      const mm = parseFloat(m).toLocaleString('pt-BR', { maximumFractionDigits: 8 });
      return mm + ' × 10' + supTxt(String(parseInt(e, 10)).replace('-', '−'));
    }
    if (!OPC.milhar) return n.toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false }).replace('-', '−');
    // milhar a partir de 4 algarismos (1.234), igual na folha
    const [int, dec] = Math.abs(n).toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false }).split(',');
    const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (n < 0 ? '−' : '') + g + (dec ? ',' + dec : '');
  }
  // fração aproximada (para mostrar 1/3, 5/8 ...)
  function asFraction(n) {
    if (!isFinite(n) || Number.isInteger(clean(n))) return null;
    const sign = n < 0 ? -1 : 1; let x = Math.abs(n);
    let h1 = 1, h0 = 0, k1 = 0, k0 = 1, b = x;
    for (let i = 0; i < 25; i++) {
      const a = Math.floor(b);
      const h2 = a * h1 + h0, k2 = a * k1 + k0;
      h0 = h1; h1 = h2; k0 = k1; k1 = k2;
      if (Math.abs(x - h1 / k1) < 1e-10 * Math.max(1, x)) break;
      if (b - a < 1e-12) break;
      b = 1 / (b - a);
    }
    if (k1 > 1 && k1 <= 10000 && Math.abs(x - h1 / k1) < 1e-10 * Math.max(1, x)) return (sign < 0 ? '−' : '') + fmt(h1) + '/' + fmt(k1);
    return null;
  }

  function compute(syms) {
    const L = layout(syms);
    const r = computeItems(L.items);
    r.items = L.items;
    return r;
  }

  const API = { layout, compute, computeItems, fmt, asFraction, solvePoly, parseNumber, refHeight, opcoes: OPC };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.MathCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
