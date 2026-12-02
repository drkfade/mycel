'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const { compileProgram, makeResolver, renderDiagnostics } = require('../dist/src/modules.js');
const { prune } = require('../dist/src/types.js');

const unsupported = (n, why) => {
  const p = n?.span?.src?.pos(n.span.start);
  throw new Error(`${p ? `${n.span.src.name}:${p.line}:${p.col}: ` : ''}${why} is not supported by --native yet`);
};

function cStrLit(s) {
  let out = '"';
  const buf = Buffer.from(s, 'utf8');
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 0x22) out += '\\"';
    else if (b === 0x5c) out += '\\\\';
    else if (b === 0x0a) out += '\\n';
    else if (b === 0x0d) out += '\\r';
    else if (b === 0x09) out += '\\t';
    else if (b >= 0x20 && b < 0x7f) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, '0')}`;
  }
  return out + '"';
}

function safeIdent(s) {
  return String(s || 'x').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 24);
}

function lower(program, entryName) {
  const userMods = program.modules;
  const preludeMod = program.modules.find(m => m.name === 'prelude');

  const fnDeclByInfo = new Map();
  for (const m of userMods) {
    if (!m.ast) continue;
    for (const d of m.ast.decls) {
      if (d.k === 'fn') {
        const infos = m.fns.get(d.fn.name) || [];
        const fi = infos.find(x => x.span === d.fn.span) || infos[0];
        if (fi) fnDeclByInfo.set(fi, d.fn);
      } else if (d.k === 'class' || d.k === 'interface') {
        const td = m.types.get(d.name);
        if (!td) continue;
        for (const mdecl of d.methods || []) {
          const infos = mdecl.isInit ? td.ctors : (mdecl.accessor === 'get' ? [td.getters.get(mdecl.name)] : mdecl.accessor === 'set' ? [td.setters.get(mdecl.name)] : td.methods.get(mdecl.name) || td.statics.get(mdecl.name) || []);
          const fi = infos.find(x => x && (x.decl === mdecl || x.span === mdecl.span)) || infos[0];
          if (fi) fnDeclByInfo.set(fi, mdecl);
        }
      }
    }
  }

  let tmpId = 0;
  const fresh = (pfx = 't') => `_mx_${pfx}_${++tmpId}`;

  // Assign unique IDs to TypeDecls, FnInfos, GlobalInfos
  const typeIds = new Map();
  let nextTypeId = 1;
  const getTypeId = (decl) => {
    if (!decl) return 0;
    if (decl.name === 'Result' && decl.kind === 'enum') return 0x7FFFFFFF;
    if (!typeIds.has(decl)) typeIds.set(decl, nextTypeId++);
    return typeIds.get(decl);
  };

  const fnNames = new Map();
  const getFnCName = (info) => {
    if (!fnNames.has(info)) fnNames.set(info, `mxfn_${info.id}_${safeIdent(info.name)}`);
    return fnNames.get(info);
  };

  const globNames = new Map();
  let nextGlobId = 1;
  const getGlobCName = (g) => {
    if (!globNames.has(g)) globNames.set(g, `mxglob_${nextGlobId++}_${safeIdent(g.name)}`);
    return globNames.get(g);
  };

  // Pre-register prelude types (Error, Result, InMatch, etc.)
  if (preludeMod) {
    for (const [, td] of preludeMod.types) getTypeId(td);
  }
  for (const m of userMods) {
    for (const [, td] of m.types) getTypeId(td);
  }

  // Detect pure numeric/bool functions for unboxed fast-path (keeps fib at C speed)
  const unboxedFns = new Set();
  const primName = (t) => {
    if (!t) return null;
    t = prune(t);
    return t.k === 'prim' ? t.name : null;
  };
  const isUnboxPrim = (t) => ['Int', 'Float', 'Bool', 'Void'].includes(primName(t));
  const cPrimType = (t) => ({ Int: 'int64_t', Float: 'double', Bool: 'bool', Void: 'void' })[primName(t)];

  function isPureUnboxedBody(node) {
    if (!node || typeof node !== 'object') return true;
    switch (node.k) {
      case 'block': return node.stmts.every(isPureUnboxedBody);
      case 'let': return node.pat?.k === 'bind' && !node.pat.sub && node.init && isUnboxPrim(node.pat.ty) && isPureUnboxedBody(node.init);
      case 'expr': return isPureUnboxedBody(node.expr);
      case 'return': return !node.value || isPureUnboxedBody(node.value);
      case 'if': return !node.cond.pat && !node.cond.matches?.length && isPureUnboxedBody(node.cond.expr) && isPureUnboxedBody(node.then) && (!node.else || isPureUnboxedBody(node.else));
      case 'while': return !node.cond.pat && !node.label && isPureUnboxedBody(node.cond.expr) && isPureUnboxedBody(node.body);
      case 'break': case 'continue': return !node.label;
      case 'int': return node.value >= 0n && node.value <= 9223372036854775807n;
      case 'float': case 'bool': return true;
      case 'id': return node.sym?.k === 'local';
      case 'unary': return ['-', '!', 'not'].includes(node.op) && isUnboxPrim(node.ty) && isPureUnboxedBody(node.operand);
      case 'binary':
        return ['+', '-', '*', '//', '%', '<', '<=', '>', '>=', '==', '!=', 'and', 'or', '&&', '||'].includes(node.op)
          && isUnboxPrim(node.ty) && isUnboxPrim(node.left.ty) && isUnboxPrim(node.right.ty)
          && isPureUnboxedBody(node.left) && isPureUnboxedBody(node.right);
      case 'assign':
        return node.op === '=' && node.target?.k === 'id' && node.target.sym?.k === 'local' && isUnboxPrim(node.ty) && isPureUnboxedBody(node.value);
      case 'call':
        if (node.callee?.k !== 'id' || node.args.some(a => a.name)) return false;
        if (!node.call?.fn || !unboxedFns.has(node.call.fn)) return false;
        return node.args.every(a => isPureUnboxedBody(a.value));
      default: return false;
    }
  }

  // Two-pass discovery of unboxed functions (supports self-recursion)
  const allFnDecls = [];
  for (const m of userMods) {
    if (!m.ast) continue;
    for (const d of m.ast.decls) {
      if (d.k !== 'fn') continue;
      const infos = m.fns.get(d.fn.name) || [];
      const info = infos.find(fi => fi.decl === d.fn) || infos[0];
      if (!info) continue;
      allFnDecls.push({ m, d, info });
      if (!info.owner && !info.async && !info.gen && !info.native && info.name !== 'main'
          && d.fn.typeParams.length === 0 && d.fn.body && d.fn.body.k === 'block'
          && !d.fn.params.some(p => p.default || p.variadic || p.pat)
          && info.params.every(p => isUnboxPrim(p.ty) && primName(p.ty) !== 'Void')
          && isUnboxPrim(info.ret)) {
        unboxedFns.add(info);
      }
    }
  }
  // Prune any that fail body check
  let changed = true;
  while (changed) {
    changed = false;
    for (const { d, info } of allFnDecls) {
      if (unboxedFns.has(info) && !isPureUnboxedBody(d.fn.body)) {
        unboxedFns.delete(info);
        changed = true;
      }
    }
  }

  // ---- Code buffers ----
  const fwdDecls = [];
  const typeDefs = [];
  const fnDefs = [];
  const globalDecls = [];
  const globalInits = [];
  const liftedFns = [];
  const wrappedUnboxed = new Set();

  const symKey = (s) => (s && s.span && s.name) ? `${s.span.src?.name || ''}:${s.span.start}:${s.span.end}:${s.name}` : s;

  // ---- Capture analysis for lambdas / local fns ----
  function findParamInfos(bodyNode, astParams) {
    if (!astParams || !astParams.length) return [];
    const result = astParams.map(p => p);
    const bySpan = new Map();
    for (let i = 0; i < astParams.length; i++) {
      const sp = astParams[i]?.span;
      if (sp) bySpan.set(`${sp.start}:${sp.end}`, i);
    }
    const seen = new Set();
    const visit = (n) => {
      if (!n || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      if (n.k === 'id' && n.sym?.k === 'local' && n.sym.info?.kind === 'param' && n.sym.info.span) {
        const sp = n.sym.info.span;
        const idx = bySpan.get(`${sp.start}:${sp.end}`);
        if (idx !== undefined && astParams[idx]?.span?.src === sp.src) result[idx] = n.sym.info;
      }
      for (const [k, v] of Object.entries(n)) {
        if (k === 'ty' || k === 'sym' || k === 'call' || k === 'span' || k === 'info' || k === 'type' || k === 'src' || k === 'mres' || k === 'decl' || k === 'resolved' || k === 'inst' || k === 'scope' || k === 'owner') continue;
        if (Array.isArray(v)) v.forEach(visit);
        else if (v && typeof v === 'object') visit(v);
      }
    };
    visit(bodyNode);
    return result;
  }

  function addPatLocals(pat, localSet) {
    if (!pat || typeof pat !== 'object') return;
    if (pat.k === 'bind') {
      localSet.add(symKey(pat.info || pat.sym || pat));
      if (pat.sub) addPatLocals(pat.sub, localSet);
    } else if (pat.k === 'tuple' || pat.k === 'array') {
      (pat.elems || []).forEach(e => addPatLocals(e, localSet));
      if (pat.rest) localSet.add(symKey(pat.rest.info || pat.rest.sym || pat.rest));
    } else if (pat.k === 'variant') {
      (pat.args || []).forEach(a => addPatLocals(a, localSet));
    } else if (pat.k === 'object') {
      (pat.fields || []).forEach(f => {
        if (f.pat) addPatLocals(f.pat, localSet);
        else localSet.add(symKey(f.info || f));
      });
    } else if (pat.k === 'is' && pat.bind) {
      localSet.add(symKey(pat.info || pat.sym || pat));
    } else if (pat.k === 'or') {
      (pat.alts || []).forEach(a => addPatLocals(a, localSet));
    }
  }

  function findCaptures(node, localSet, outMap, seen = new Set()) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.k === 'lambda' || (node.k === 'fn' && node.decl)) {
      const inner = new Set(localSet);
      const params = node.k === 'lambda' ? node.params : node.decl.params;
      const body = node.k === 'lambda' ? node.body : node.decl.body;
      findParamInfos(body, params).forEach(p => inner.add(symKey(p)));
      params.forEach(p => { if (p.pat) addPatLocals(p.pat, inner); });
      findCaptures(body, inner, outMap, seen);
      return;
    }
    if (node.k === 'id' && node.sym?.k === 'local') {
      const k = symKey(node.sym.info);
      if (!localSet.has(k) && !outMap.has(k)) outMap.set(k, node.sym.info);
    }
    if (node.k === 'let' && node.pat) addPatLocals(node.pat, localSet);
    if (node.k === 'for' && node.pat) addPatLocals(node.pat, localSet);
    if (node.k === 'arm' && node.pat) addPatLocals(node.pat, localSet);
    if (node.k === 'catch' && node.pat) addPatLocals(node.pat, localSet);
    for (const [k, v] of Object.entries(node)) {
      if (k === 'ty' || k === 'sym' || k === 'call' || k === 'span' || k === 'info' || k === 'type' || k === 'src' || k === 'mres' || k === 'decl' || k === 'resolved' || k === 'inst' || k === 'scope' || k === 'owner') continue;
      if (Array.isArray(v)) v.forEach(x => findCaptures(x, localSet, outMap, seen));
      else if (v && typeof v === 'object') findCaptures(v, localSet, outMap, seen);
    }
  }

  // Mark mutable captured locals so they are boxed in MxCell
  const boxedLocals = new Set();
  function scanMutableCaptures(node, declaredInScope, seen = new Set()) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.k === 'lambda' || (node.k === 'fn' && node.decl)) {
      const inner = new Set();
      const params = node.k === 'lambda' ? node.params : node.decl.params;
      const body = node.k === 'lambda' ? node.body : node.decl.body;
      findParamInfos(body, params).forEach(p => inner.add(symKey(p)));
      params.forEach(p => { if (p.pat) addPatLocals(p.pat, inner); });
      const caps = new Map();
      findCaptures(body, inner, caps);
      for (const [, c] of caps) {
        if (c.mutable) boxedLocals.add(c);
      }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'ty' || k === 'sym' || k === 'call' || k === 'span' || k === 'info' || k === 'type' || k === 'src' || k === 'mres' || k === 'decl' || k === 'resolved' || k === 'inst' || k === 'scope' || k === 'owner') continue;
      if (Array.isArray(v)) v.forEach(x => scanMutableCaptures(x, declaredInScope, seen));
      else if (v && typeof v === 'object') scanMutableCaptures(v, declaredInScope, seen);
    }
  }
  for (const m of userMods) {
    if (m.ast) scanMutableCaptures(m.ast, new Set());
  }

  // ---- Unboxed Emitter ----
  function emitUnboxedFn(info, decl) {
    const cname = getFnCName(info);
    const retC = cPrimType(info.ret);
    const localMap = new Map();
    const loc = (symInfo) => {
      const k = symKey(symInfo);
      if (!localMap.has(k)) localMap.set(k, `u_${localMap.size}_${safeIdent(symInfo.name)}`);
      return localMap.get(k);
    };
    const paramSyms = findParamInfos(decl.body, decl.params);
    const params = info.params.map((p, i) => {
      const sym = paramSyms[i] || p;
      return `${cPrimType(p.ty)} ${loc(sym)}`;
    }).join(', ') || 'void';
    const sig = `${retC} ${cname}(${params})`;
    fwdDecls.push(`${sig};`);

    const ex = (e) => {
      switch (e.k) {
        case 'int': return `INT64_C(${e.value})`;
        case 'float': return `(${Number.isFinite(e.value) ? JSON.stringify(e.value) : (Number.isNaN(e.value) ? 'NAN' : (e.value > 0 ? 'INFINITY' : '-INFINITY'))})`;
        case 'bool': return e.value ? 'true' : 'false';
        case 'id': return loc(e.sym.info);
        case 'unary':
          if (e.op === '-') return primName(e.ty) === 'Int' ? `mx_neg(${ex(e.operand)})` : `(-${ex(e.operand)})`;
          return `(!${ex(e.operand)})`;
        case 'binary': {
          const op = e.op;
          const lt = primName(e.left.ty), rt = primName(e.right.ty);
          const a = ex(e.left), b = ex(e.right);
          if (lt === 'Int' && rt === 'Int') {
            if (op === '+') return `mx_add(${a},${b})`;
            if (op === '-') return `mx_sub(${a},${b})`;
            if (op === '*') return `mx_mul(${a},${b})`;
            if (op === '//') return `mx_idiv(${a},${b})`;
            if (op === '%') return `mx_imod(${a},${b})`;
          }
          if (['+', '-', '*', '//', '%'].includes(op)) {
            if (op === '//') return `mx_fidiv((double)${a},(double)${b})`;
            if (op === '%') return `mx_fmod((double)${a},(double)${b})`;
            return `((double)${a} ${op} (double)${b})`;
          }
          return `(${a} ${{ and: '&&', or: '||' }[op] || op} ${b})`;
        }
        case 'assign': return `(${loc(e.target.sym.info)} = ${ex(e.value)})`;
        case 'call': return `${getFnCName(e.call.fn)}(${e.args.map(a => ex(a.value)).join(', ')})`;
      }
    };
    const st = (s) => {
      switch (s.k) {
        case 'let': return `${cPrimType(s.pat.ty)} ${loc(s.pat.info || s.pat.sym || s.pat)} = ${ex(s.init)};`;
        case 'expr': return `${ex(s.expr)};`;
        case 'return': return `return${s.value ? ' ' + ex(s.value) : ''};`;
        case 'if': return `if (${ex(s.cond.expr)}) ${blk(s.then)}${s.else ? ' else ' + st(s.else) : ''}`;
        case 'while': return `while (${ex(s.cond.expr)}) ${blk(s.body)}`;
        case 'break': case 'continue': return `${s.k};`;
        case 'block': return blk(s);
      }
    };
    const blk = (b) => `{\n${b.stmts.map(st).join('\n')}\n}`;
    fnDefs.push(`${sig} ${blk(decl.body)}`);
  }

  function ensureUnboxedWrapper(info) {
    const wname = `mxwrap_${info.id}`;
    if (wrappedUnboxed.has(info)) return wname;
    wrappedUnboxed.add(info);
    const cname = getFnCName(info);
    const args = info.params.map((p, i) => {
      const pn = primName(p.ty);
      if (pn === 'Int') return `argv[${i}].as.i`;
      if (pn === 'Float') return `(argv[${i}].kind == MX_INT ? (double)argv[${i}].as.i : argv[${i}].as.f)`;
      return `argv[${i}].as.b`;
    }).join(', ');
    const rn = primName(info.ret);
    let body;
    if (rn === 'Void') body = `${cname}(${args}); return mx_nil();`;
    else if (rn === 'Int') body = `return mx_int(${cname}(${args}));`;
    else if (rn === 'Float') body = `return mx_float(${cname}(${args}));`;
    else body = `return mx_bool(${cname}(${args}));`;
    fwdDecls.push(`static MxVal ${wname}(MxVal* env, size_t argc, MxVal* argv);`);
    fnDefs.push(`static MxVal ${wname}(MxVal* env, size_t argc, MxVal* argv) { (void)env; (void)argc; ${body} }`);
    return wname;
  }

  const wrappedBoxed = new Set();
  function ensureBoxedWrapper(info) {
    const wname = `mxbwrap_${info.id}`;
    if (wrappedBoxed.has(info)) return wname;
    wrappedBoxed.add(info);
    const cname = getFnCName(info);
    const args = info.params.map((_, i) => `(${i} < argc ? mx_retain(argv[${i}]) : mx_nil())`).join(', ');
    fwdDecls.push(`static MxVal ${wname}(MxVal* env, size_t argc, MxVal* argv);`);
    fnDefs.push(`static MxVal ${wname}(MxVal* env, size_t argc, MxVal* argv) { (void)env; (void)argc; (void)argv; return ${cname}(${args}); }`);
    return wname;
  }

  // ---- Boxed (MxVal) Emitter ----
  function emitBoxedBody(paramsList, bodyNode, extra) {
    // extra: { isMethod, ownerDecl, fnRetTy, envLocals, localMap }
    const out = [];
    const localMap = extra?.localMap || new Map();
    const envLocals = extra?.envLocals || new Map(); // LocalInfo -> env index
    const scopeStack = []; // each entry: { cleanupTopVar, label?, contLabel?, brkLabel? }
    let fnCleanupBase = fresh('fn_cbase');
    out.push(`MxCleanupNode* ${fnCleanupBase} = mx_cleanup_top;`);

    const pushScope = (label) => {
      const v = fresh('sc_base');
      out.push(`MxCleanupNode* ${v} = mx_cleanup_top;`);
      const sc = { baseVar: v, label: label || null, brkLabel: null, contLabel: null };
      scopeStack.push(sc);
      return sc;
    };
    const popScope = (sc) => {
      out.push(`while (mx_cleanup_top != ${sc.baseVar}) { MxCleanupNode* _n = mx_cleanup_top; mx_cleanup_pop(_n); }`);
      scopeStack.pop();
    };
    const unwindTo = (baseVar) => {
      out.push(`while (mx_cleanup_top != ${baseVar}) { MxCleanupNode* _n = mx_cleanup_top; mx_cleanup_pop(_n); }`);
    };

    const declLocal = (symInfo, initExprCode) => {
      const k = symKey(symInfo);
      let cname = localMap.get(k);
      if (!cname) {
        cname = `v_${localMap.size}_${safeIdent(symInfo?.name || 'v')}`;
        localMap.set(k, cname);
      }
      const cn = fresh('cn');
      out.push(`MxVal ${cname} = ${initExprCode || 'mx_nil()'}; MxCleanupNode ${cn}; mx_cleanup_push(&${cn}, &${cname});`);
      return cname;
    };

    const allocTemp = (exprCode) => {
      const t = fresh('tmp');
      const cn = fresh('tcn');
      out.push(`MxVal ${t} = ${exprCode}; MxCleanupNode ${cn}; mx_cleanup_push(&${cn}, &${t});`);
      return t;
    };

    const getLocalVar = (symInfo) => {
      const k = symKey(symInfo);
      if (envLocals.has(k)) return `env[${envLocals.get(k)}]`;
      if (!localMap.has(k)) localMap.set(k, `v_${localMap.size}_${safeIdent(symInfo?.name || 'v')}`);
      return localMap.get(k);
    };

    // Declare params
    for (const p of paramsList) {
      const pv = p.isCell ? declLocal(p.sym, `mx_cell_new(${p.initCode})`) : declLocal(p.sym, p.initCode);
      if (p.pat) emitPatBind(p.pat, pv);
    }

    const boxExpr = (code, ty) => {
      const pn = primName(ty);
      if (pn === 'Int') return `mx_int(${code})`;
      if (pn === 'Float') return `mx_float(${code})`;
      if (pn === 'Bool') return `mx_bool(${code})`;
      return code;
    };

    const unboxToC = (valCode, ty) => {
      const pn = primName(ty);
      if (pn === 'Int') return `(${valCode}).as.i`;
      if (pn === 'Float') return `((${valCode}).kind == MX_INT ? (double)(${valCode}).as.i : (${valCode}).as.f)`;
      if (pn === 'Bool') return `(${valCode}).as.b`;
      return valCode;
    };

    const isTruthy = (v) => {
      // Used for Bool or try-as-Bool!
      return `((${v}).kind == MX_BOOL ? (${v}).as.b : ((${v}).kind == MX_ENUM ? mx_is_ok(${v}) : (${v}).kind != MX_NIL))`;
    };

    // Emit pattern check (returns C bool expression)
    function emitPatCond(pat, valVar) {
      switch (pat.k) {
        case 'wild': return 'true';
        case 'bind': return pat.sub ? emitPatCond(pat.sub, valVar) : 'true';
        case 'lit': {
          const lv = allocTemp(emitExpr(pat.value));
          return `mx_eq(${valVar}, ${lv})`;
        }
        case 'range': {
          const lo = pat.lo ? allocTemp(emitExpr(pat.lo)) : null;
          const hi = pat.hi ? allocTemp(emitExpr(pat.hi)) : null;
          const c1 = lo ? `(mx_cmp(${valVar}, ${lo}) >= 0)` : 'true';
          const c2 = hi ? `(mx_cmp(${valVar}, ${hi}) ${pat.inclusive ? '<=' : '<'} 0)` : 'true';
          return `(${c1} && ${c2})`;
        }
        case 'tuple': {
          const conds = [`(${valVar}.kind == MX_TUPLE && ((MxTuple*)${valVar}.as.ptr)->len == ${pat.elems.length})`];
          for (let i = 0; i < pat.elems.length; i++) {
            const ev = allocTemp(`mx_tuple_get(${valVar}, ${i})`);
            conds.push(emitPatCond(pat.elems[i], ev));
          }
          return `(${conds.join(' && ')})`;
        }
        case 'array': {
          const ri = pat.restIndex;
          const hasRest = ri >= 0;
          const minLen = hasRest ? pat.elems.length : pat.elems.length;
          const lenCheck = hasRest
            ? `(${valVar}.kind == MX_ARR && ((MxArr*)${valVar}.as.ptr)->len >= ${minLen})`
            : `(${valVar}.kind == MX_ARR && ((MxArr*)${valVar}.as.ptr)->len == ${minLen})`;
          const conds = [lenCheck];
          for (let i = 0; i < pat.elems.length; i++) {
            const idxExpr = (hasRest && i >= ri)
              ? `((int64_t)((MxArr*)${valVar}.as.ptr)->len - ${pat.elems.length - i})`
              : `${i}`;
            const ev = allocTemp(`mx_arr_get(${valVar}, ${idxExpr})`);
            conds.push(emitPatCond(pat.elems[i], ev));
          }
          return `(${conds.join(' && ')})`;
        }
        case 'variant': {
          const vname = pat.path[pat.path.length - 1];
          const tid = pat.decl ? getTypeId(pat.decl) : 0;
          const tagCheck = tid
            ? `(${valVar}.kind == MX_ENUM && ((MxEnum*)${valVar}.as.ptr)->hdr.type_id == ${tid}U && strcmp(((MxEnum*)${valVar}.as.ptr)->tag_name, ${cStrLit(vname)}) == 0)`
            : `(${valVar}.kind == MX_ENUM && strcmp(((MxEnum*)${valVar}.as.ptr)->tag_name, ${cStrLit(vname)}) == 0)`;
          const conds = [tagCheck];
          const needArgs = pat.args.some(a => a.k !== 'bind' && a.k !== 'wild');
          if (needArgs) {
            const okVar = fresh('vok');
            out.push(`bool ${okVar} = ${tagCheck};`);
            out.push(`if (${okVar}) {`);
            const vsc = pushScope();
            for (let i = 0; i < pat.args.length; i++) {
              if (pat.args[i].k === 'bind' || pat.args[i].k === 'wild') continue;
              const av = allocTemp(`mx_retain(((MxEnum*)${valVar}.as.ptr)->args[${i}])`);
              out.push(`if (${okVar}) ${okVar} = ${emitPatCond(pat.args[i], av)};`);
            }
            popScope(vsc);
            out.push(`}`);
            return okVar;
          }
          return tagCheck;
        }
        case 'object': {
          const needFields = pat.fields.some(f => f.pat && f.pat.k !== 'bind' && f.pat.k !== 'wild');
          if (!needFields) return `(${valVar}.kind == MX_OBJ)`;
          const okVar = fresh('ook');
          out.push(`bool ${okVar} = (${valVar}.kind == MX_OBJ);`);
          out.push(`if (${okVar}) {`);
          const osc = pushScope();
          for (const f of pat.fields) {
            if (!f.pat || f.pat.k === 'bind' || f.pat.k === 'wild') continue;
            const fv = allocTemp(`mx_get_prop(${valVar}, ${cStrLit(f.name)})`);
            out.push(`if (${okVar}) ${okVar} = ${emitPatCond(f.pat, fv)};`);
          }
          popScope(osc);
          out.push(`}`);
          return okVar;
        }
        case 'is': {
          const t = pat.resolvedTy || pat.type?.resolved;
          return emitTypeTest(valVar, t);
        }
        case 'or': return `(${pat.alts.map(a => emitPatCond(a, valVar)).join(' || ')})`;
        default: return 'false';
      }
    }

    function emitPatBind(pat, valVar) {
      switch (pat.k) {
        case 'wild': break;
        case 'bind': {
          const sym = pat.info || pat.sym || pat;
          const init = boxedLocals.has(sym) ? `mx_cell_new(mx_retain(${valVar}))` : `mx_retain(${valVar})`;
          declLocal(sym, init);
          if (pat.sub) emitPatBind(pat.sub, valVar);
          break;
        }
        case 'tuple':
          for (let i = 0; i < pat.elems.length; i++) {
            const ev = allocTemp(`mx_tuple_get(${valVar}, ${i})`);
            emitPatBind(pat.elems[i], ev);
          }
          break;
        case 'array': {
          const ri = pat.restIndex;
          const hasRest = ri >= 0;
          const findRestSym = (rest) => {
            if (rest.info) return rest.info;
            if (rest.sym) return rest.sym;
            let found = null;
            const seenR = new Set();
            const walkR = (n) => {
              if (!n || typeof n !== 'object' || seenR.has(n) || found) return;
              seenR.add(n);
              if (n.k === 'id' && n.sym?.k === 'local' && n.sym.info?.name === rest.name && (!pat.span || (n.sym.info?.span?.start === pat.span.start && n.sym.info?.span?.end === pat.span.end))) {
                found = n.sym.info; return;
              }
              for (const [k, v] of Object.entries(n)) {
                if (k === 'ty' || k === 'sym' || k === 'call' || k === 'span' || k === 'info' || k === 'type' || k === 'src' || k === 'mres' || k === 'decl' || k === 'resolved' || k === 'inst' || k === 'scope' || k === 'owner') continue;
                if (Array.isArray(v)) v.forEach(walkR);
                else if (v && typeof v === 'object') walkR(v);
              }
            };
            walkR(bodyNode);
            return found || rest;
          };
          for (let i = 0; i < pat.elems.length; i++) {
            if (hasRest && i === ri && pat.rest?.name) {
              const rsym = findRestSym(pat.rest);
              const rv = allocTemp(`mx_arr_slice(${valVar}, mx_range_new(true, ${ri}, true, (int64_t)((MxArr*)${valVar}.as.ptr)->len - ${pat.elems.length - ri}, false))`);
              declLocal(rsym, boxedLocals.has(rsym) ? `mx_cell_new(mx_retain(${rv}))` : `mx_retain(${rv})`);
            }
            const idxExpr = (hasRest && i >= ri)
              ? `((int64_t)((MxArr*)${valVar}.as.ptr)->len - ${pat.elems.length - i})`
              : `${i}`;
            const ev = allocTemp(`mx_arr_get(${valVar}, ${idxExpr})`);
            emitPatBind(pat.elems[i], ev);
          }
          if (hasRest && ri === pat.elems.length && pat.rest?.name) {
            const rsym = findRestSym(pat.rest);
            const rv = allocTemp(`mx_arr_slice(${valVar}, mx_range_new(true, ${ri}, false, 0, false))`);
            declLocal(rsym, boxedLocals.has(rsym) ? `mx_cell_new(mx_retain(${rv}))` : `mx_retain(${rv})`);
          }
          break;
        }
        case 'variant':
          for (let i = 0; i < pat.args.length; i++) {
            const av = allocTemp(`mx_retain(((MxEnum*)${valVar}.as.ptr)->args[${i}])`);
            emitPatBind(pat.args[i], av);
          }
          break;
        case 'object':
          for (const f of pat.fields) {
            const fv = allocTemp(`mx_get_prop(${valVar}, ${cStrLit(f.name)})`);
            if (f.pat) emitPatBind(f.pat, fv);
            else declLocal(f.info || f, `mx_retain(${fv})`);
          }
          break;
        case 'is':
          if (pat.bind) {
            const sym = pat.info || pat.sym || pat;
            declLocal(sym, `mx_retain(${valVar})`);
          }
          break;
        case 'or': break;
      }
    }

    function emitTypeTest(valVar, t) {
      if (!t) return 'false';
      t = prune(t);
      if (t.k === 'prim') {
        if (t.name === 'Int') return `(${valVar}.kind == MX_INT)`;
        if (t.name === 'Float') return `(${valVar}.kind == MX_FLOAT)`;
        if (t.name === 'Bool') return `(${valVar}.kind == MX_BOOL)`;
        if (t.name === 'String') return `(${valVar}.kind == MX_STR)`;
        if (t.name === 'Char') return `(${valVar}.kind == MX_CHAR)`;
        if (t.name === 'Any') return 'true';
      }
      if (t.k === 'nil') return `(${valVar}.kind == MX_NIL)`;
      if (t.k === 'app') {
        if (t.decl.kind === 'interface') return `mx_implements(${valVar}, ${getTypeId(t.decl)}U)`;
        if (t.decl.builtin && t.decl.name === 'Array') return `(${valVar}.kind == MX_ARR)`;
        if (t.decl.builtin && t.decl.name === 'Map') return `(${valVar}.kind == MX_MAP)`;
        if (t.decl.builtin && t.decl.name === 'Set') return `(${valVar}.kind == MX_SET)`;
        return `(${valVar}.kind == MX_OBJ && ((MxObj*)${valVar}.as.ptr)->vt->type_id == ${getTypeId(t.decl)}U)`;
      }
      return 'false';
    }

    function emitCallArgs(params, args, fnInfo) {
      // Map named/positional/default args into ordered MxVal array
      const result = new Array(params.length).fill(null);
      let posIdx = 0;
      let variadicItems = [];
      const hasVar = params.length > 0 && params[params.length - 1].variadic;
      for (const a of args) {
        if (a.name) {
          const idx = params.findIndex(p => p.name === a.name);
          if (idx >= 0) result[idx] = allocTemp(emitExpr(a.value));
        } else if (hasVar && posIdx >= params.length - 1) {
          variadicItems.push(allocTemp(emitExpr(a.value)));
        } else {
          result[posIdx++] = allocTemp(emitExpr(a.value));
        }
      }
      if (hasVar) {
        const va = allocTemp(`mx_arr_new(${variadicItems.length})`);
        for (const vi of variadicItems) out.push(`mx_arr_push(${va}, mx_retain(${vi}));`);
        result[params.length - 1] = va;
      }
      const decl = fnInfo ? fnDeclByInfo.get(fnInfo) : null;
      for (let i = 0; i < params.length; i++) {
        if (result[i] === null) {
          const def = decl?.params?.[i]?.default || params[i].default;
          if (def) result[i] = allocTemp(emitExpr(def));
          else result[i] = allocTemp('mx_nil()');
        }
      }
      return result;
    }

    function emitExternCall(fnInfo, args) {
      const nat = fnInfo.native.replace(/^std\./, '');
      const argVals = args.map(a => allocTemp(emitExpr(a.value)));
      const retainArg = (i) => argVals[i] ? `mx_retain(${argVals[i]})` : 'mx_nil()';
      if (nat === 'print' || nat === 'write') {
        const fn = nat === 'print' ? 'mx_print' : 'mx_write';
        if (argVals.length === 0) {
          if (nat === 'print') out.push(`putchar('\\n');`);
          return 'mx_nil()';
        }
        if (argVals.length === 1) {
          out.push(`${fn}(${argVals[0]});`);
          return 'mx_nil()';
        }
        for (let i = 0; i < argVals.length; i++) {
          if (i > 0) out.push(`putchar(' ');`);
          out.push(`mx_write(${argVals[i]});`);
        }
        if (nat === 'print') out.push(`putchar('\\n');`);
        return 'mx_nil()';
      }
      if (nat === 'input') return `mx_input(${argVals[0] || 'mx_nil()'})`;
      if (nat === 'panic') {
        out.push(`mx_panic("%s", ((MxStr*)(${argVals[0]}).as.ptr)->data);`);
        return 'mx_nil()';
      }
      if (nat === 'assert') {
        out.push(`mx_assert(${isTruthy(argVals[0])}, ${argVals[1] || 'mx_nil()'});`);
        return 'mx_nil()';
      }
      if (nat === 'test.assertEq') {
        out.push(`mx_assert_eq(${argVals[0]}, ${argVals[1]}, ${argVals[2] || 'mx_nil()'});`);
        return 'mx_nil()';
      }
      if (nat === 'test.assertNe') {
        out.push(`if (mx_eq(${argVals[0]}, ${argVals[1]})) mx_panic("assertion failed: values are equal");`);
        return 'mx_nil()';
      }
      if (nat === 'len') return `mx_int(mx_len(${argVals[0]}))`;
      if (nat === 'str') return `mx_display(${argVals[0]}, false)`;
      if (nat === 'repr') return `mx_std_repr(${argVals[0]})`;
      if (nat === 'typeName') return `mx_std_typeName(${argVals[0]})`;
      if (nat === 'round') return `mx_float(mx_std_round((double)(${argVals[0]}.kind == MX_INT ? ${argVals[0]}.as.i : ${argVals[0]}.as.f), ${argVals[1] ? argVals[1] + '.as.i' : '0'}))`;
      if (nat === 'int') return `mx_to_int(${argVals[0]})`;
      if (nat === 'float') return `mx_to_float(${argVals[0]})`;
      if (nat === 'abs') return `mx_abs(${argVals[0]})`;
      if (nat === 'min') return `mx_min(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'max') return `mx_max(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'sum') return `mx_sum(${argVals[0]})`;
      if (nat === 'sorted') return `mx_sorted(${argVals[0]})`;
      if (nat === 'reversed') return `mx_reversed(${argVals[0]})`;
      if (nat === 'enumerate') return `mx_enumerate(${argVals[0]})`;
      if (nat === 'zip') return `mx_zip(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'any') return `mx_bool(mx_any(${argVals[0]}))`;
      if (nat === 'all') return `mx_bool(mx_all(${argVals[0]}))`;
      if (nat === 'chr') return `mx_chr(${argVals[0]}.as.i)`;
      if (nat === 'ord') return `mx_int(mx_ord(${argVals[0]}))`;
      if (nat === 'range') {
        if (argVals.length === 1) return `mx_range_new(true, 0, true, ${argVals[0]}.as.i, false)`;
        return `mx_range_new(true, ${argVals[0]}.as.i, true, ${argVals[1]}.as.i, false)`;
      }
      // std.math
      const math1 = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'log', 'log2', 'log10', 'sqrt'];
      for (const mf of math1) {
        if (nat === `math.${mf}` || nat === mf) {
          const x = `(${argVals[0]}.kind == MX_INT ? (double)${argVals[0]}.as.i : ${argVals[0]}.as.f)`;
          return `mx_float(mx_std_${mf}(${x}))`;
        }
      }
      if (nat === 'math.atan2') return `mx_float(mx_std_atan2(${argVals[0]}.as.f, ${argVals[1]}.as.f))`;
      if (nat === 'math.pow') return `mx_float(mx_std_pow(${argVals[0]}.as.f, ${argVals[1]}.as.f))`;
      if (nat === 'math.random') return `mx_float(mx_std_random())`;
      if (nat === 'math.randomInt') return `mx_int(mx_std_randomInt(${argVals[0]}.as.i, ${argVals[1]}.as.i))`;
      // std.env
      if (nat === 'env.args') return `mx_std_env_args()`;
      if (nat === 'env.get') return `mx_std_env_get(${argVals[0]})`;
      if (nat === 'env.platform') return `mx_std_env_platform()`;
      // std.fs
      if (nat === 'fs.readText') return `mx_std_fs_readText(${argVals[0]})`;
      if (nat === 'fs.writeText') return `mx_std_fs_writeText(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'fs.appendText') return `mx_std_fs_appendText(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'fs.exists') return `mx_std_fs_exists(${argVals[0]})`;
      if (nat === 'fs.isDir') return `mx_std_fs_isDir(${argVals[0]})`;
      if (nat === 'fs.list') return `mx_std_fs_list(${argVals[0]})`;
      if (nat === 'fs.mkdirs') return `mx_std_fs_mkdirs(${argVals[0]})`;
      if (nat === 'fs.remove') return `mx_std_fs_remove(${argVals[0]})`;
      if (nat === 'fs.size') return `mx_std_fs_size(${argVals[0]})`;
      if (nat === 'fs.join') return `mx_std_fs_join(${argVals[0]}, ${argVals[1]})`;
      if (nat === 'fs.dirname') return `mx_std_fs_dirname(${argVals[0]})`;
      if (nat === 'fs.basename') return `mx_std_fs_basename(${argVals[0]})`;
      // std.json
      if (nat === 'json.parse') {
        const jmod = program.modules.find(m => m.name === 'std.json');
        const jtid = jmod ? getTypeId(jmod.types.get('Json')) : 0;
        return `mx_std_json_parse(${argVals[0]}, ${jtid}U)`;
      }
      if (nat === 'json.stringify') return `mx_std_json_stringify(${argVals[0]})`;
      if (nat === 'json.pretty') return `mx_std_json_pretty(${argVals[0]})`;
      if (nat === 'json.encode') return `mx_std_json_encode(${argVals[0]})`;
      // std.time
      if (nat === 'time.nowMs') return `mx_int(mx_std_time_nowMs())`;
      if (nat === 'time.monotonicMs') return `mx_float(mx_std_time_monotonicMs())`;
      if (nat === 'time.iso') return `mx_std_time_iso(${argVals[0]}.as.i)`;
      // Ok / Err
      if (nat === 'Ok') return `mx_ok(${retainArg(0)})`;
      if (nat === 'Err') return `mx_err(${retainArg(0)})`;
      if (nat === 'Int.parse') return `mx_int_parse(${argVals[0]})`;
      if (nat === 'Float.parse') return `mx_float_parse(${argVals[0]})`;
      if (nat === 'Set.init') {
        if (argVals.length === 0) return `mx_set_new()`;
        if (argVals.length === 1) return `mx_set_from_arr(${argVals[0]})`;
        return `mx_set_from(${argVals.length}${argVals.map(a => `, mx_retain(${a})`).join('')})`;
      }
      if (nat === 'Map.init') return `mx_map_new()`;
      unsupported(null, `extern fn ${nat}`);
    }

    function emitExpr(e) {
      if (!e) return 'mx_nil()';
      switch (e.k) {
        case 'int':
          if (e.value > 9223372036854775807n || e.value < -9223372036854775808n) unsupported(e, 'integer literal outside signed 64-bit');
          if (e.value === -9223372036854775808n) return `mx_int(INT64_MIN)`;
          return `mx_int(INT64_C(${e.value.toString()}))`;
        case 'float':
          if (Number.isNaN(e.value)) return `mx_float(NAN)`;
          if (!Number.isFinite(e.value)) return `mx_float(${e.value > 0 ? 'INFINITY' : '-INFINITY'})`;
          return `mx_float(${JSON.stringify(e.value)})`;
        case 'bool': return `mx_bool(${e.value ? 'true' : 'false'})`;
        case 'char': return `mx_char(${e.value.codePointAt(0) ?? 0}U)`;
        case 'nil': return `mx_nil()`;
        case 'self': return `mx_retain(v_self)`;
        case 'str': {
          if (e.parts.length === 0) return `mx_str_lit("", 0)`;
          if (e.parts.length === 1 && typeof e.parts[0] === 'string') {
            const b = Buffer.from(e.parts[0], 'utf8');
            return `mx_str_lit(${cStrLit(e.parts[0])}, ${b.length})`;
          }
          let acc = null;
          for (const part of e.parts) {
            let pv;
            if (typeof part === 'string') {
              const b = Buffer.from(part, 'utf8');
              pv = allocTemp(`mx_str_lit(${cStrLit(part)}, ${b.length})`);
            } else {
              const ev = allocTemp(emitExpr(part));
              pv = allocTemp(`mx_display(${ev}, false)`);
            }
            acc = acc ? allocTemp(`mx_str_concat(${acc}, ${pv})`) : pv;
          }
          return `mx_retain(${acc})`;
        }
        case 'fmtx': {
          const ev = allocTemp(emitExpr(e.e));
          return `mx_fmt_spec(${ev}, ${cStrLit(e.spec || '')}, ${e.debug ? 'true' : 'false'})`;
        }
        case 'id': {
          const sym = e.sym;
          if (!sym) return 'mx_nil()';
          if (sym.k === 'local') {
            const v = getLocalVar(sym.info);
            return boxedLocals.has(sym.info) ? `mx_cell_get(${v})` : `mx_retain(${v})`;
          }
          if (sym.k === 'global') return `mx_retain(${getGlobCName(sym.g)})`;
          if (sym.k === 'variant') {
            const tid = getTypeId(sym.decl);
            if (sym.v.fields.length === 0) {
              return `mx_enum_new(${tid}U, ${sym.v.index}, ${cStrLit(sym.decl.name)}, ${cStrLit(sym.v.name)}, NULL, 0)`;
            }
            unsupported(e, 'variant as value');
          }
          if (sym.k === 'fn') {
            const fi = sym.fns[0];
            if (unboxedFns.has(fi)) return `mx_fn_new(${ensureUnboxedWrapper(fi)}, 0)`;
            return `mx_fn_new(${ensureBoxedWrapper(fi)}, 0)`;
          }
          return 'mx_nil()';
        }
        case 'implicit': {
          const td = e.decl || (e.ty && prune(e.ty).decl);
          const tid = getTypeId(td);
          const v = td?.variants?.find(x => x.name === e.name);
          const tag = v ? v.index : 0;
          const args = e.args ? e.args.map(a => allocTemp(emitExpr(a.value))) : [];
          const retains = args.map(a => `, mx_retain(${a})`).join('');
          return `mx_enum_new(${tid}U, ${tag}, ${cStrLit(td?.name || '')}, ${cStrLit(e.name)}, NULL, ${args.length}${retains})`;
        }
        case 'array': {
          const arr = allocTemp(`mx_arr_new(${e.elems.length})`);
          for (const el of e.elems) {
            const ev = allocTemp(emitExpr(el));
            out.push(`mx_arr_push(${arr}, mx_retain(${ev}));`);
          }
          return `mx_retain(${arr})`;
        }
        case 'tuple': {
          const els = e.elems.map(el => allocTemp(emitExpr(el)));
          const retains = els.map(x => `, mx_retain(${x})`).join('');
          return `mx_tuple_new(${els.length}${retains})`;
        }
        case 'set': {
          const st = allocTemp(`mx_set_new()`);
          for (const el of e.elems) {
            const ev = allocTemp(emitExpr(el));
            out.push(`mx_set_add(${st}, ${ev});`);
          }
          return `mx_retain(${st})`;
        }
        case 'map': {
          const mp = allocTemp(`mx_map_new()`);
          for (const ent of e.entries) {
            const kv = allocTemp(emitExpr(ent.key));
            const vv = allocTemp(emitExpr(ent.value));
            out.push(`mx_map_set(${mp}, ${kv}, ${vv});`);
          }
          return `mx_retain(${mp})`;
        }
        case 'range': {
          const hasLo = !!e.lo, hasHi = !!e.hi;
          const lo = hasLo ? `${allocTemp(emitExpr(e.lo))}.as.i` : '0';
          const hi = hasHi ? `${allocTemp(emitExpr(e.hi))}.as.i` : '0';
          return `mx_range_new(${hasLo}, ${lo}, ${hasHi}, ${hi}, ${e.inclusive ? 'true' : 'false'})`;
        }
        case 'comp': {
          const isMap = e.kind === 'map';
          const res = allocTemp(isMap ? 'mx_map_new()' : 'mx_arr_new(8)');
          const emitClauses = (idx) => {
            if (idx >= e.clauses.length) {
              if (isMap) {
                const kv = allocTemp(emitExpr(e.key));
                const vv = allocTemp(emitExpr(e.elem));
                out.push(`mx_map_set(${res}, ${kv}, ${vv});`);
              } else {
                const ev = allocTemp(emitExpr(e.elem));
                out.push(`mx_arr_push(${res}, mx_retain(${ev}));`);
              }
              return;
            }
            const cl = e.clauses[idx];
            if (cl.k === 'if') {
              const cv = allocTemp(emitExpr(cl.cond));
              out.push(`if (${isTruthy(cv)}) {`);
              const sc = pushScope();
              emitClauses(idx + 1);
              popScope(sc);
              out.push(`}`);
            } else {
              const itv = allocTemp(`mx_iter_to_arr(${allocTemp(emitExpr(cl.iter))})`);
              const iVar = fresh('ci');
              out.push(`for (size_t ${iVar} = 0; ${iVar} < ((MxArr*)${itv}.as.ptr)->len; ${iVar}++) {`);
              const sc = pushScope();
              const itemV = allocTemp(`mx_retain(((MxArr*)${itv}.as.ptr)->items[${iVar}])`);
              emitPatBind(cl.pat, itemV);
              emitClauses(idx + 1);
              popScope(sc);
              out.push(`}`);
            }
          };
          emitClauses(0);
          return `mx_retain(${res})`;
        }
        case 'unary': {
          const xv = allocTemp(emitExpr(e.operand));
          if (e.op === '-') return `mx_val_neg(${xv})`;
          if (e.op === '!' || e.op === 'not') return `mx_bool(!${isTruthy(xv)})`;
          if (e.op === '~') return `mx_int(~(${xv}.as.i))`;
          unsupported(e, `unary ${e.op}`);
        }
        case 'binary': {
          const op = e.op;
          if (op === 'and' || op === '&&') {
            const av = allocTemp(emitExpr(e.left));
            const res = allocTemp(`mx_bool(false)`);
            out.push(`if (${isTruthy(av)}) {`);
            const sc = pushScope();
            const bv = allocTemp(emitExpr(e.right));
            out.push(`${res} = mx_bool(${isTruthy(bv)});`);
            popScope(sc);
            out.push(`}`);
            return `mx_retain(${res})`;
          }
          if (op === 'or' || op === '||') {
            const av = allocTemp(emitExpr(e.left));
            const res = allocTemp(`mx_bool(true)`);
            out.push(`if (!${isTruthy(av)}) {`);
            const sc = pushScope();
            const bv = allocTemp(emitExpr(e.right));
            out.push(`${res} = mx_bool(${isTruthy(bv)});`);
            popScope(sc);
            out.push(`}`);
            return `mx_retain(${res})`;
          }
          if (op === '??' || op === 'else') {
            const av = allocTemp(emitExpr(e.left));
            const res = allocTemp(`mx_retain(${av})`);
            out.push(`if (${av}.kind == MX_NIL) {`);
            const sc = pushScope();
            const bv = allocTemp(emitExpr(e.right));
            out.push(`mx_release(${res}); ${res} = mx_retain(${bv});`);
            popScope(sc);
            out.push(`}`);
            return `mx_retain(${res})`;
          }
          const av = allocTemp(emitExpr(e.left));
          const bv = allocTemp(emitExpr(e.right));
          if (op === '+') return `mx_val_add(${av}, ${bv})`;
          if (op === '-') return `mx_val_sub(${av}, ${bv})`;
          if (op === '*') return `mx_val_mul(${av}, ${bv})`;
          if (op === '/') return `mx_val_div(${av}, ${bv})`;
          if (op === '*%') return `mx_val_pct_of(${av}, ${bv})`;
          if (op === '//') return `mx_val_idiv(${av}, ${bv})`;
          if (op === '%') return `mx_val_mod(${av}, ${bv})`;
          if (op === '**') return `mx_val_pow(${av}, ${bv})`;
          if (op === '<<') return `mx_int(mx_shl(${av}.as.i, ${bv}.as.i))`;
          if (op === '>>') return `mx_int(mx_shr(${av}.as.i, ${bv}.as.i))`;
          if (op === '&') return `(${av}.kind == MX_SET ? mx_set_intersect(${av}, ${bv}) : mx_int(${av}.as.i & ${bv}.as.i))`;
          if (op === '|') return `(${av}.kind == MX_SET ? mx_set_union(${av}, ${bv}) : mx_int(${av}.as.i | ${bv}.as.i))`;
          if (op === '^') return `mx_int(${av}.as.i ^ ${bv}.as.i)`;
          if (op === '==') return `mx_bool(mx_eq(${av}, ${bv}))`;
          if (op === '!=') return `mx_bool(!mx_eq(${av}, ${bv}))`;
          if (op === '<') return `mx_bool(mx_cmp(${av}, ${bv}) < 0)`;
          if (op === '<=') return `mx_bool(mx_cmp(${av}, ${bv}) <= 0)`;
          if (op === '>') return `mx_bool(mx_cmp(${av}, ${bv}) > 0)`;
          if (op === '>=') return `mx_bool(mx_cmp(${av}, ${bv}) >= 0)`;
          unsupported(e, `operator ${op}`);
        }
        case 'in': {
          const lv = allocTemp(emitExpr(e.left));
          if (!e.group) {
            const rv = allocTemp(emitExpr(e.options[0].expr));
            const res = `mx_in(${lv}, ${rv})`;
            return `mx_bool(${e.negated ? '!' : ''}${res})`;
          }
          const isAny = e.group === 'any';
          const res = allocTemp(`mx_bool(${isAny ? 'false' : 'true'})`);
          for (const opt of e.options) {
            const rv = allocTemp(emitExpr(opt.expr));
            const hit = `mx_in(${lv}, ${rv})`;
            out.push(isAny ? `if (${hit}) { ${res} = mx_bool(true); }` : `if (!${hit}) { ${res} = mx_bool(false); }`);
          }
          return `mx_bool(${e.negated ? '!' : ''}${res}.as.b)`;
        }
        case 'assign': {
          const op = e.op;
          const applyOp = (cur, rhs) => {
            if (op === '=') return `mx_retain(${rhs})`;
            if (op === '+=') return `mx_val_add(${cur}, ${rhs})`;
            if (op === '-=') return `mx_val_sub(${cur}, ${rhs})`;
            if (op === '*=') return `mx_val_mul(${cur}, ${rhs})`;
            if (op === '/=') return `mx_val_div(${cur}, ${rhs})`;
            if (op === '//=') return `mx_val_idiv(${cur}, ${rhs})`;
            if (op === '%=') return `mx_val_mod(${cur}, ${rhs})`;
            unsupported(e, `assign op ${op}`);
          };
          const rhs = allocTemp(emitExpr(e.value));
          if (e.target.k === 'id') {
            const sym = e.target.sym;
            if (sym?.k === 'local') {
              const v = getLocalVar(sym.info);
              if (boxedLocals.has(sym.info)) {
                const cur = allocTemp(`mx_cell_get(${v})`);
                const nv = allocTemp(applyOp(cur, rhs));
                out.push(`mx_cell_set(${v}, mx_retain(${nv}));`);
                return `mx_retain(${nv})`;
              }
              const nv = allocTemp(applyOp(v, rhs));
              out.push(`mx_release(${v}); ${v} = mx_retain(${nv});`);
              return `mx_retain(${nv})`;
            }
            if (sym?.k === 'global') {
              const g = getGlobCName(sym.g);
              const nv = allocTemp(applyOp(g, rhs));
              out.push(`mx_release(${g}); ${g} = mx_retain(${nv});`);
              return `mx_retain(${nv})`;
            }
          }
          if (e.target.k === 'index') {
            const obj = allocTemp(emitExpr(e.target.obj));
            const idx = allocTemp(emitExpr(e.target.index));
            if (obj === undefined) break;
            out.push(`if (${obj}.kind == MX_MAP) {`);
            const sc1 = pushScope();
            if (op === '=') {
              out.push(`  mx_map_set(${obj}, ${idx}, ${rhs});`);
            } else {
              const cur = allocTemp(`mx_map_get(${obj}, ${idx})`);
              const nv = allocTemp(applyOp(cur, rhs));
              out.push(`  mx_map_set(${obj}, ${idx}, ${nv});`);
            }
            popScope(sc1);
            out.push(`} else {`);
            const sc2 = pushScope();
            if (op === '=') {
              out.push(`  mx_arr_set(${obj}, ${idx}.as.i, mx_retain(${rhs}));`);
            } else {
              const cur = allocTemp(`mx_arr_get(${obj}, ${idx}.as.i)`);
              const nv = allocTemp(applyOp(cur, rhs));
              out.push(`  mx_arr_set(${obj}, ${idx}.as.i, mx_retain(${nv}));`);
            }
            popScope(sc2);
            out.push(`}`);
            return `mx_retain(${rhs})`;
          }
          if (e.target.k === 'member') {
            if (e.target.obj.k === 'id' && e.target.obj.sym?.k === 'type') {
              const gname = `mxstat_${getTypeId(e.target.obj.sym.decl)}_${safeIdent(e.target.name)}`;
              const nv = allocTemp(applyOp(gname, rhs));
              out.push(`mx_release(${gname}); ${gname} = mx_retain(${nv});`);
              return `mx_retain(${nv})`;
            }
            const obj = allocTemp(emitExpr(e.target.obj));
            if (op === '=') {
              out.push(`mx_set_prop(${obj}, ${cStrLit(e.target.name)}, mx_retain(${rhs}));`);
              return `mx_retain(${rhs})`;
            }
            const cur = allocTemp(`mx_get_prop(${obj}, ${cStrLit(e.target.name)})`);
            const nv = allocTemp(applyOp(cur, rhs));
            out.push(`mx_set_prop(${obj}, ${cStrLit(e.target.name)}, mx_retain(${nv}));`);
            return `mx_retain(${nv})`;
          }
          unsupported(e, 'assignment target');
        }
        case 'member': {
          if (e.obj.k === 'id' && e.obj.sym?.k === 'type') {
            const td = e.obj.sym.decl;
            if (td.name === 'Float' && (e.name === 'infinity' || e.name === 'inf')) return `mx_float(INFINITY)`;
            if (td.name === 'Float' && e.name === 'nan') return `mx_float(NAN)`;
            if (td.name === 'Int' && e.name === 'max') return `mx_int(INT64_MAX)`;
            if (td.name === 'Int' && e.name === 'min') return `mx_int(INT64_MIN)`;
            if (td.kind === 'enum') {
              const v = td.variants?.find(x => x.name === e.name);
              if (v) return `mx_enum_new(${getTypeId(td)}U, ${v.index}, ${cStrLit(td.name)}, ${cStrLit(v.name)}, NULL, 0)`;
            }
            return `mx_retain(mxstat_${getTypeId(td)}_${safeIdent(e.name)})`;
          }
          if (e.obj.k === 'id' && e.obj.sym?.k === 'module') {
            const mod = e.obj.sym.mod;
            const g = mod.globals.get(e.name);
            if (g) return `mx_retain(${getGlobCName(g)})`;
          }
          const obj = allocTemp(emitExpr(e.obj));
          if (e.optional) {
            const res = allocTemp('mx_nil()');
            out.push(`if (${obj}.kind != MX_NIL) {`);
            const sc = pushScope();
            out.push(`${res} = mx_get_prop(${obj}, ${cStrLit(e.name)});`);
            popScope(sc);
            out.push(`}`);
            return `mx_retain(${res})`;
          }
          if (/^\d+$/.test(e.name)) return `mx_tuple_get(${obj}, ${e.name})`;
          return `mx_get_prop(${obj}, ${cStrLit(e.name)})`;
        }
        case 'index': {
          const obj = allocTemp(emitExpr(e.obj));
          const idx = allocTemp(emitExpr(e.index));
          const res = allocTemp('mx_nil()');
          if (e.optional) {
            out.push(`if (${obj}.kind != MX_NIL) {`);
          }
          out.push(`if (${idx}.kind == MX_RANGE) {`);
          out.push(`  ${res} = (${obj}.kind == MX_STR ? mx_str_slice(${obj}, ${idx}) : mx_arr_slice(${obj}, ${idx}));`);
          out.push(`} else if (${obj}.kind == MX_MAP) {`);
          out.push(`  ${res} = mx_map_get(${obj}, ${idx});`);
          out.push(`} else if (${obj}.kind == MX_STR) {`);
          out.push(`  ${res} = mx_str_index(${obj}, ${idx}.as.i);`);
          out.push(`} else if (${obj}.kind == MX_ENUM) {`);
          out.push(`  ${res} = mx_json_index(${obj}, ${idx});`);
          out.push(`} else {`);
          out.push(`  ${res} = mx_arr_get(${obj}, ${idx}.as.i);`);
          out.push(`}`);
          if (e.optional) out.push(`}`);
          return `mx_retain(${res})`;
        }
        case 'force': {
          const ov = allocTemp(emitExpr(e.operand));
          return `mx_retain(mx_force_unwrap(${ov}))`;
        }
        case 'propagate': {
          const ov = allocTemp(emitExpr(e.operand));
          const res = allocTemp('mx_nil()');
          out.push(`if (${ov}.kind == MX_NIL) {`);
          unwindTo(fnCleanupBase);
          out.push(`  return mx_nil();`);
          out.push(`} else if (${ov}.kind == MX_ENUM && ((MxEnum*)${ov}.as.ptr)->hdr.type_id == 0x7FFFFFFFU) {`);
          out.push(`  if (mx_is_err(${ov})) { MxVal _er = mx_retain(${ov});`);
          unwindTo(fnCleanupBase);
          out.push(`    return _er; }`);
          out.push(`  ${res} = mx_result_val(${ov});`);
          out.push(`} else { ${res} = mx_retain(${ov}); }`);
          return `mx_retain(${res})`;
        }
        case 'cast': {
          const ov = allocTemp(emitExpr(e.operand));
          const t = e.castTy || e.type?.resolved;
          if (e.safe) {
            return `(${emitTypeTest(ov, t)} ? mx_retain(${ov}) : mx_nil())`;
          }
          out.push(`if (!(${emitTypeTest(ov, t)})) mx_panic("cast failed");`);
          return `mx_retain(${ov})`;
        }
        case 'is': {
          const ov = allocTemp(emitExpr(e.operand));
          return `mx_bool(${emitTypeTest(ov, e.castTy || e.type?.resolved)})`;
        }
        case 'ternary': {
          const cv = allocTemp(emitExpr(e.cond));
          const res = allocTemp('mx_nil()');
          out.push(`if (${isTruthy(cv)}) {`);
          const sc1 = pushScope();
          const tv = allocTemp(emitExpr(e.then));
          out.push(`${res} = mx_retain(${tv});`);
          popScope(sc1);
          out.push(`} else {`);
          const sc2 = pushScope();
          const fv = allocTemp(emitExpr(e.else));
          out.push(`${res} = mx_retain(${fv});`);
          popScope(sc2);
          out.push(`}`);
          return `mx_retain(${res})`;
        }
        case 'pipe': return emitExpr(e.rewritten);
        case 'try': {
          const res = allocTemp('mx_nil()');
          const tf = fresh('tf');
          out.push(`MxTryFrame ${tf}; mx_try_push(&${tf});`);
          out.push(`if (setjmp(${tf}.env) == 0) {`);
          const sc = pushScope();
          if (e.body) {
            const stmts = e.body.stmts;
            const last = stmts[stmts.length - 1];
            const retLast = last && last.k === 'expr' && primName(last.expr.ty) !== 'Void';
            for (let i = 0; i < (retLast ? stmts.length - 1 : stmts.length); i++) emitStmt(stmts[i]);
            if (retLast) {
              const lv = allocTemp(emitExpr(last.expr));
              out.push(`${res} = mx_ok(mx_retain(${lv}));`);
            } else {
              out.push(`${res} = mx_ok(mx_nil());`);
            }
          } else {
            const ov = allocTemp(emitExpr(e.operand));
            out.push(`${res} = mx_ok(mx_retain(${ov}));`);
          }
          popScope(sc);
          out.push(`mx_try_pop(&${tf});`);
          out.push(`} else {`);
          out.push(`${res} = mx_err(mx_retain(${tf}.thrown));`);
          out.push(`mx_try_pop(&${tf});`);
          out.push(`}`);
          return `mx_retain(${res})`;
        }
        case 'match': {
          const sv = allocTemp(emitExpr(e.subject));
          const res = allocTemp('mx_nil()');
          const endLab = fresh('mend');
          for (const arm of e.arms) {
            out.push(`{`);
            const sc = pushScope();
            const cond = emitPatCond(arm.pat, sv);
            out.push(`if (${cond}) {`);
            const scArm = pushScope();
            emitPatBind(arm.pat, sv);
            let runBody = () => {
              if (arm.body.k === 'block') {
                const stmts = arm.body.stmts;
                const last = stmts[stmts.length - 1];
                const retLast = last && last.k === 'expr';
                for (let i = 0; i < (retLast ? stmts.length - 1 : stmts.length); i++) emitStmt(stmts[i]);
                if (retLast) {
                  const lv = allocTemp(emitExpr(last.expr));
                  out.push(`${res} = mx_retain(${lv});`);
                }
              } else {
                const bv = allocTemp(emitExpr(arm.body));
                out.push(`${res} = mx_retain(${bv});`);
              }
              unwindTo(sc.baseVar);
              out.push(`goto ${endLab};`);
            };
            if (arm.guard) {
              const gv = allocTemp(emitExpr(arm.guard));
              out.push(`if (${isTruthy(gv)}) {`);
              runBody();
              out.push(`}`);
            } else {
              runBody();
            }
            popScope(scArm);
            out.push(`}`);
            popScope(sc);
            out.push(`}`);
          }
          out.push(`mx_panic("no match arm handled the value");`);
          out.push(`${endLab}:;`);
          return `mx_retain(${res})`;
        }
        case 'lambda': {
          const lParamInfos = findParamInfos(e.body, e.params);
          const inner = new Set(lParamInfos.map(symKey));
          e.params.forEach(p => { if (p.pat) addPatLocals(p.pat, inner); });
          const capsMap = new Map();
          findCaptures(e.body, inner, capsMap);
          const caps = [...capsMap.values()];
          const lfn = fresh('lam');
          const lEnv = new Map();
          caps.forEach((c, idx) => lEnv.set(symKey(c), idx));
          const lParams = e.params.map((p, i) => {
            const sym = lParamInfos[i] || p;
            return {
              sym,
              pat: p.pat,
              isCell: boxedLocals.has(sym),
              initCode: `(${i} < argc ? mx_retain(argv[${i}]) : mx_nil())`,
            };
          });
          const lBody = e.body.k === 'block' ? e.body : { k: 'block', stmts: [{ k: 'return', value: e.body, span: e.body.span }], span: e.body.span };
          const lCode = emitBoxedBody(lParams, lBody, { envLocals: lEnv, isLambda: true });
          fwdDecls.push(`static MxVal ${lfn}(MxVal* env, size_t argc, MxVal* argv);`);
          liftedFns.push(`static MxVal ${lfn}(MxVal* env, size_t argc, MxVal* argv) {\n(void)env; (void)argc; (void)argv;\n${lCode}\nreturn mx_nil();\n}`);
          const capArgs = caps.map(c => `, mx_retain(${getLocalVar(c)})`).join('');
          return `mx_fn_new(${lfn}, ${caps.length}${capArgs})`;
        }
        case 'call': {
          if (e.extract) {
            const recv = allocTemp(emitExpr(e.callee.obj));
            const filt = e.extract.filter ? allocTemp(emitExpr(e.extract.filter)) : 'mx_nil()';
            const pieceDecl = preludeMod?.types.get('Piece');
            const pieceTid = pieceDecl ? getTypeId(pieceDecl) : 0;
            const karr = `((const char*[]){${e.extract.kinds.map(k => cStrLit(k)).join(', ')}})`;
            return `mx_str_extract(${recv}, ${e.extract.kinds.length}, ${karr}, ${filt}, ${pieceTid}U)`;
          }
          // 1. Instance method call (including extern methods like Array.push, String.lower, Map.get)
          const isStaticOrModMember = e.callee.k === 'member' && e.callee.obj.k === 'id' && (e.callee.obj.sym?.k === 'module' || e.callee.obj.sym?.k === 'type');
          if (e.callee.k === 'member' && !isStaticOrModMember && e.callee.obj.k !== 'super') {
            if (e.callee.name === 'with' && e.args.every(a => a.name)) {
              const recv = allocTemp(emitExpr(e.callee.obj));
              const names = e.args.map(a => cStrLit(a.name));
              const vals = e.args.map(a => allocTemp(emitExpr(a.value)));
              const narr = names.length ? `((const char*[]){${names.join(', ')}})` : 'NULL';
              const varr = vals.length ? `((MxVal[]){${vals.join(', ')}})` : 'NULL';
              return `mx_obj_with(${recv}, ${names.length}, ${narr}, ${varr})`;
            }
            const recv = allocTemp(emitExpr(e.callee.obj));
            const fi = e.call?.fn;
            const args = fi ? emitCallArgs(fi.params, e.args, fi) : e.args.map(a => allocTemp(emitExpr(a.value)));
            const arr = args.length ? `((MxVal[]){${args.map(a => `mx_retain(${a})`).join(', ')}})` : 'NULL';
            if (e.callee.optional) {
              const res = allocTemp('mx_nil()');
              out.push(`if (${recv}.kind != MX_NIL) { ${res} = mx_method(${recv}, ${cStrLit(e.callee.name)}, ${args.length}, ${arr}); }`);
              return `mx_retain(${res})`;
            }
            return `mx_method(${recv}, ${cStrLit(e.callee.name)}, ${args.length}, ${arr})`;
          }
          // 2. Extern fn (top-level, std.*, or static/init like Set.init, Int.parse)
          if (e.call?.fn?.native) return emitExternCall(e.call.fn, e.args);
          // 3. Constructor
          if (e.callee.k === 'id' && e.callee.sym?.k === 'type') {
            const td = e.callee.sym.decl;
            const ctorFn = e.call?.fn;
            const args = (ctorFn && (e.args.length > 0 || ctorFn.decl)) ? emitCallArgs(ctorFn.params, e.args, ctorFn) : e.args.map(a => allocTemp(emitExpr(a.value)));
            const arr = args.length ? `((MxVal[]){${args.map(a => `mx_retain(${a})`).join(', ')}})` : 'NULL';
            return `mxctor_${getTypeId(td)}(${args.length}, ${arr})`;
          }
          // 4. Variant constructor: Enum.Variant(...) or Variant(...)
          if (e.callee.k === 'id' && e.callee.sym?.k === 'variant') {
            const v = e.callee.sym.v;
            const td = e.callee.sym.decl;
            const args = e.args.map(a => allocTemp(emitExpr(a.value)));
            const retains = args.map(a => `, mx_retain(${a})`).join('');
            return `mx_enum_new(${getTypeId(td)}U, ${v.index}, ${cStrLit(td.name)}, ${cStrLit(v.name)}, NULL, ${args.length}${retains})`;
          }
          if (e.callee.k === 'member' && e.callee.obj.k === 'id' && e.callee.obj.sym?.k === 'type') {
            const td = e.callee.obj.sym.decl;
            if (td.kind === 'enum') {
              const v = td.variants?.find(x => x.name === e.callee.name);
              const args = e.args.map(a => allocTemp(emitExpr(a.value)));
              const retains = args.map(a => `, mx_retain(${a})`).join('');
              return `mx_enum_new(${getTypeId(td)}U, ${v ? v.index : 0}, ${cStrLit(td.name)}, ${cStrLit(e.callee.name)}, NULL, ${args.length}${retains})`;
            }
            // Static method call
            const fi = e.call?.fn;
            if (fi) {
              const args = emitCallArgs(fi.params, e.args, fi);
              return `${getFnCName(fi)}(${args.map(a => `mx_retain(${a})`).join(', ')})`;
            }
          }
          // 5. Direct module-level function call
          if (e.call?.fn && !e.call.fn.owner && e.callee.k !== 'member') {
            const fi = e.call.fn;
            if (unboxedFns.has(fi)) {
              const args = e.args.map((a, i) => unboxToC(allocTemp(emitExpr(a.value)), fi.params[i].ty));
              return boxExpr(`${getFnCName(fi)}(${args.join(', ')})`, fi.ret);
            }
            const args = emitCallArgs(fi.params, e.args, fi);
            return `${getFnCName(fi)}(${args.map(a => `mx_retain(${a})`).join(', ')})`;
          }
          // 6. Module-qualified function call (e.g. math.gcd, files.read)
          if (e.callee.k === 'member' && e.callee.obj.k === 'id' && e.callee.obj.sym?.k === 'module') {
            const fi = e.call?.fn;
            if (fi) {
              if (fi.native) return emitExternCall(fi, e.args);
              if (unboxedFns.has(fi)) {
                const args = e.args.map((a, i) => unboxToC(allocTemp(emitExpr(a.value)), fi.params[i].ty));
                return boxExpr(`${getFnCName(fi)}(${args.join(', ')})`, fi.ret);
              }
              const args = emitCallArgs(fi.params, e.args, fi);
              return `${getFnCName(fi)}(${args.map(a => `mx_retain(${a})`).join(', ')})`;
            }
          }
          // 7. parent.init(...) or super.method(...)
          if (e.callee.k === 'member' && e.callee.obj.k === 'super') {
            const fi = e.call?.fn;
            if (fi) {
              const args = emitCallArgs(fi.params, e.args, fi);
              return `${getFnCName(fi)}(mx_retain(v_self)${args.map(a => `, mx_retain(${a})`).join('')})`;
            }
          }
          // 7. Method call on receiver
          if (e.callee.k === 'member') {
            const recv = allocTemp(emitExpr(e.callee.obj));
            const fi = e.call?.fn;
            const args = fi ? emitCallArgs(fi.params, e.args) : e.args.map(a => allocTemp(emitExpr(a.value)));
            const arr = args.length ? `((MxVal[]){${args.map(a => `mx_retain(${a})`).join(', ')}})` : 'NULL';
            if (e.callee.optional) {
              const res = allocTemp('mx_nil()');
              out.push(`if (${recv}.kind != MX_NIL) { ${res} = mx_method(${recv}, ${cStrLit(e.callee.name)}, ${args.length}, ${arr}); }`);
              return `mx_retain(${res})`;
            }
            return `mx_method(${recv}, ${cStrLit(e.callee.name)}, ${args.length}, ${arr})`;
          }
          // 8. Indirect closure call
          const fnv = allocTemp(emitExpr(e.callee));
          const args = e.args.map(a => allocTemp(emitExpr(a.value)));
          const arr = args.length ? `((MxVal[]){${args.map(a => `mx_retain(${a})`).join(', ')}})` : 'NULL';
          return `mx_fn_call(${fnv}, ${args.length}, ${arr})`;
        }
        default: unsupported(e, `expression ${e.k}`);
      }
    }

    function emitStmt(s) {
      if (!s) return;
      switch (s.k) {
        case 'let': {
          const val = s.init ? allocTemp(emitExpr(s.init)) : allocTemp('mx_nil()');
          emitPatBind(s.pat, val);
          break;
        }
        case 'expr': {
          allocTemp(emitExpr(s.expr));
          break;
        }
        case 'return': {
          if (s.value) {
            const rv = allocTemp(emitExpr(s.value));
            out.push(`{ MxVal _ret = mx_retain(${rv});`);
            unwindTo(fnCleanupBase);
            out.push(`return _ret; }`);
          } else {
            unwindTo(fnCleanupBase);
            out.push(`return mx_nil();`);
          }
          break;
        }
        case 'block': {
          out.push(`{`);
          const sc = pushScope();
          for (const st of s.stmts) emitStmt(st);
          popScope(sc);
          out.push(`}`);
          break;
        }
        case 'if': {
          out.push(`{`);
          const sc = pushScope();
          const cv = allocTemp(emitExpr(s.cond.expr));
          if (s.cond.pat) {
            out.push(`if (${cv}.kind != MX_NIL && ${emitPatCond(s.cond.pat, cv)}) {`);
            const sc1 = pushScope();
            emitPatBind(s.cond.pat, cv);
            for (const st of s.then.stmts) emitStmt(st);
            popScope(sc1);
          } else {
            out.push(`if (${isTruthy(cv)}) {`);
            const sc1 = pushScope();
            for (const st of s.then.stmts) emitStmt(st);
            popScope(sc1);
          }
          if (s.else) {
            out.push(`} else {`);
            const sc2 = pushScope();
            if (s.else.k === 'block') { for (const st of s.else.stmts) emitStmt(st); }
            else emitStmt(s.else);
            popScope(sc2);
          }
          out.push(`}`);
          popScope(sc);
          out.push(`}`);
          break;
        }
        case 'while': {
          const brk = fresh('wbrk'), cont = fresh('wcont');
          out.push(`for (;;) {`);
          const sc = pushScope(s.label);
          sc.brkLabel = brk; sc.contLabel = cont;
          const cv = allocTemp(emitExpr(s.cond.expr));
          if (s.cond.pat) {
            out.push(`if (${cv}.kind == MX_NIL || !(${emitPatCond(s.cond.pat, cv)})) { while (mx_cleanup_top != ${sc.baseVar}) { MxCleanupNode* _n = mx_cleanup_top; mx_cleanup_pop(_n); } break; }`);
            emitPatBind(s.cond.pat, cv);
          } else {
            out.push(`if (!(${isTruthy(cv)})) { while (mx_cleanup_top != ${sc.baseVar}) { MxCleanupNode* _n = mx_cleanup_top; mx_cleanup_pop(_n); } break; }`);
          }
          for (const st of s.body.stmts) emitStmt(st);
          out.push(`${cont}:;`);
          popScope(sc);
          out.push(`}`);
          out.push(`${brk}:;`);
          break;
        }
        case 'repeat': {
          const brk = fresh('rbrk'), cont = fresh('rcont');
          const cntV = allocTemp(emitExpr(s.count));
          const iVar = fresh('ri');
          out.push(`for (int64_t ${iVar} = 0, _n = ${cntV}.as.i; ${iVar} < _n; ${iVar}++) {`);
          const sc = pushScope(s.label);
          sc.brkLabel = brk; sc.contLabel = cont;
          for (const st of s.body.stmts) emitStmt(st);
          out.push(`${cont}:;`);
          popScope(sc);
          out.push(`}`);
          out.push(`${brk}:;`);
          break;
        }
        case 'for': {
          const brk = fresh('fbrk'), cont = fresh('fcont');
          const itRaw = allocTemp(emitExpr(s.iter));
          const itArr = allocTemp(`mx_iter_to_arr(${itRaw})`);
          const iVar = fresh('fi');
          out.push(`for (size_t ${iVar} = 0; ${iVar} < ((MxArr*)${itArr}.as.ptr)->len; ${iVar}++) {`);
          const sc = pushScope(s.label);
          sc.brkLabel = brk; sc.contLabel = cont;
          const itemV = allocTemp(`mx_retain(((MxArr*)${itArr}.as.ptr)->items[${iVar}])`);
          emitPatBind(s.pat, itemV);
          for (const st of s.body.stmts) emitStmt(st);
          out.push(`${cont}:;`);
          popScope(sc);
          out.push(`}`);
          out.push(`${brk}:;`);
          break;
        }
        case 'break': case 'continue': {
          let target = null;
          for (let i = scopeStack.length - 1; i >= 0; i--) {
            if (scopeStack[i].brkLabel && (!s.label || scopeStack[i].label === s.label)) { target = scopeStack[i]; break; }
          }
          if (!target) unsupported(s, `${s.k} outside loop`);
          unwindTo(target.baseVar);
          out.push(`goto ${s.k === 'break' ? target.brkLabel : target.contLabel};`);
          break;
        }
        case 'match': {
          const sv = allocTemp(emitExpr(s.subject));
          const endLab = fresh('msend');
          for (const arm of s.arms) {
            out.push(`{`);
            const sc = pushScope();
            const cond = emitPatCond(arm.pat, sv);
            out.push(`if (${cond}) {`);
            const scArm = pushScope();
            emitPatBind(arm.pat, sv);
            const run = () => {
              if (arm.body.k === 'block') { for (const st of arm.body.stmts) emitStmt(st); }
              else { allocTemp(emitExpr(arm.body)); }
              unwindTo(sc.baseVar);
              out.push(`goto ${endLab};`);
            };
            if (arm.guard) {
              const gv = allocTemp(emitExpr(arm.guard));
              out.push(`if (${isTruthy(gv)}) {`);
              run();
              out.push(`}`);
            } else run();
            popScope(scArm);
            out.push(`}`);
            popScope(sc);
            out.push(`}`);
          }
          out.push(`${endLab}:;`);
          break;
        }
        case 'throw': {
          const ev = allocTemp(emitExpr(s.value));
          out.push(`mx_throw(mx_retain(${ev}));`);
          break;
        }
        case 'show': {
          const v = allocTemp(emitExpr(s.value));
          out.push(`printf("%s = ", ${cStrLit(s.raw)}); mx_print(${v});`);
          break;
        }
        case 'try': {
          const tf = fresh('tf');
          const hasFin = !!s.finally;
          const rethrow = allocTemp('mx_nil()');
          const hasRethrow = fresh('hr');
          out.push(`bool ${hasRethrow} = false;`);
          out.push(`MxTryFrame ${tf}; mx_try_push(&${tf});`);
          out.push(`if (setjmp(${tf}.env) == 0) {`);
          const sc = pushScope();
          for (const st of s.body.stmts) emitStmt(st);
          popScope(sc);
          out.push(`mx_try_pop(&${tf});`);
          out.push(`} else {`);
          out.push(`MxVal _err = mx_retain(${tf}.thrown);`);
          out.push(`mx_try_pop(&${tf});`);
          if (s.catches.length) {
            let first = true;
            for (const c of s.catches) {
              const cty = c.ty ? prune(c.ty) : null;
              const cond = (cty && cty.k === 'app') ? emitTypeTest('_err', cty) : 'true';
              out.push(`${first ? '' : 'else '}if (${cond}) {`);
              first = false;
              const csc = pushScope();
              if (c.name) declLocal(c.sym || c, `mx_retain(_err)`);
              for (const st of c.body.stmts) emitStmt(st);
              popScope(csc);
              out.push(`}`);
            }
            out.push(`else { ${rethrow} = mx_retain(_err); ${hasRethrow} = true; }`);
          } else {
            out.push(`${rethrow} = mx_retain(_err); ${hasRethrow} = true;`);
          }
          out.push(`mx_release(_err);`);
          out.push(`}`);
          if (hasFin) {
            const fsc = pushScope();
            for (const st of s.finally.stmts) emitStmt(st);
            popScope(fsc);
          }
          out.push(`if (${hasRethrow}) mx_throw(mx_retain(${rethrow}));`);
          break;
        }
        case 'fn': {
          // Local function: lift like lambda and bind to local name
          const d = s.decl;
          const lParamInfos = findParamInfos(d.body, d.params);
          const inner = new Set(lParamInfos.map(symKey));
          d.params.forEach(p => { if (p.pat) addPatLocals(p.pat, inner); });
          const capsMap = new Map();
          findCaptures(d.body, inner, capsMap);
          const caps = [...capsMap.values()];
          const lfn = fresh('locfn');
          const lEnv = new Map();
          caps.forEach((c, idx) => lEnv.set(symKey(c), idx));
          const lParams = d.params.map((p, i) => {
            const sym = lParamInfos[i] || p;
            return {
              sym,
              pat: p.pat,
              isCell: boxedLocals.has(sym),
              initCode: `(${i} < argc ? mx_retain(argv[${i}]) : mx_nil())`,
            };
          });
          const lBody = d.body.k === 'block' ? d.body : { k: 'block', stmts: [{ k: 'return', value: d.body, span: d.body.span }], span: d.body.span };
          const lCode = emitBoxedBody(lParams, lBody, { envLocals: lEnv });
          fwdDecls.push(`static MxVal ${lfn}(MxVal* env, size_t argc, MxVal* argv);`);
          liftedFns.push(`static MxVal ${lfn}(MxVal* env, size_t argc, MxVal* argv) {\n(void)env; (void)argc; (void)argv;\n${lCode}\nreturn mx_nil();\n}`);
          const capArgs = caps.map(c => `, mx_retain(${getLocalVar(c)})`).join('');
          const sym = s.sym || d.sym || d;
          declLocal(sym, `mx_fn_new(${lfn}, ${caps.length}${capArgs})`);
          break;
        }
        default: unsupported(s, `statement ${s.k}`);
      }
    }

    if (bodyNode.k === 'block') {
      for (const st of bodyNode.stmts) emitStmt(st);
    } else {
      const rv = allocTemp(emitExpr(bodyNode));
      out.push(`{ MxVal _ret = mx_retain(${rv});`);
      unwindTo(fnCleanupBase);
      out.push(`return _ret; }`);
    }
    unwindTo(fnCleanupBase);
    return out.join('\n');
  }

  // ---- Emit Classes / Structs / Enums ----
  for (const m of userMods) {
    if (!m.ast) continue;
    for (const d of m.ast.decls) {
      if (d.k === 'class') {
        const td = m.types.get(d.name);
        if (!td) continue;
        const tid = getTypeId(td);
        // Collect all instance fields (including base class)
        const chain = [];
        let cur = td;
        while (cur) { chain.unshift(cur); cur = cur.base ? cur.base.decl : null; }
        const allFields = [];
        for (const ctd of chain) {
          for (const [fname, finfo] of ctd.fields) {
            if (!finfo.static) allFields.push({ name: fname, finfo });
          }
        }
        // Static fields
        for (const [fname, finfo] of td.fields) {
          if (finfo.static) {
            const sn = `mxstat_${tid}_${safeIdent(fname)}`;
            globalDecls.push(`static MxVal ${sn} = { MX_NIL, { .i = 0 } };`);
            const fdecl = (td.ast?.fields || []).find(x => x.name === fname);
            if (fdecl?.init) {
              const initCode = emitBoxedBody([], { k: 'block', stmts: [{ k: 'return', value: fdecl.init, span: fdecl.span }], span: fdecl.span });
              const fn = fresh('sinit');
              fwdDecls.push(`static MxVal ${fn}(void);`);
              fnDefs.push(`static MxVal ${fn}(void) {\n${initCode}\nreturn mx_nil();\n}`);
              globalInits.push(`${sn} = ${fn}();`);
            }
          }
        }
        // Emit methods
        const allMethods = new Map();
        const allGetters = new Map();
        const allSetters = new Map();
        for (const ctd of chain) {
          for (const iface of (ctd.ifaces || [])) {
            const itd = iface.decl;
            if (!itd) continue;
            for (const [mname, mlist] of itd.methods) if (mlist[0]?.decl?.body) allMethods.set(mname, mlist[0]);
            for (const [gname, gfn] of itd.getters) if (gfn?.decl?.body) allGetters.set(gname, gfn);
            for (const [sname, sfn] of itd.setters) if (sfn?.decl?.body) allSetters.set(sname, sfn);
          }
          for (const [mname, mlist] of ctd.methods) allMethods.set(mname, mlist[0]);
          for (const [gname, gfn] of ctd.getters) allGetters.set(gname, gfn);
          for (const [sname, sfn] of ctd.setters) allSetters.set(sname, sfn);
        }
        // Also emit methods declared directly in td (in case of override)
        for (const mdecl of d.methods) {
          const infos = mdecl.isInit ? td.ctors : (mdecl.accessor === 'get' ? [td.getters.get(mdecl.name)] : mdecl.accessor === 'set' ? [td.setters.get(mdecl.name)] : td.methods.get(mdecl.name) || td.statics.get(mdecl.name) || []);
          const fi = infos.find(x => x && x.decl === mdecl) || infos[0];
          if (!fi || !mdecl.body) continue;
          const cname = getFnCName(fi);
          const params = [];
          if (!mdecl.static) params.push({ sym: { name: 'self' }, isCell: false, initCode: 'mx_retain(v_self)' });
          const cParams = (!mdecl.static ? ['MxVal v_self'] : []);
          const mParamInfos = findParamInfos(mdecl.body, mdecl.params);
          mdecl.params.forEach((p, i) => {
            const pn = `p_${i}_${safeIdent(p.name)}`;
            cParams.push(`MxVal ${pn}`);
            const sym = mParamInfos[i] || fi.params[i];
            params.push({ sym, isCell: boxedLocals.has(sym), initCode: `mx_retain(${pn})` });
          });
          // Note: inside methods, `self` is `v_self` directly!
          const sig = `static MxVal ${cname}(${cParams.join(', ') || 'void'})`;
          fwdDecls.push(`${sig};`);
          const bodyCode = emitBoxedBody(params.slice(mdecl.static ? 0 : 1), mdecl.body, {});
          fnDefs.push(`${sig} {\n${bodyCode}\nreturn mx_nil();\n}`);
        }
        // VTable & Ctor
        const fnamesArr = allFields.length ? `static const char* const mxfn_names_${tid}[] = { ${allFields.map(f => cStrLit(f.name)).join(', ')} };` : '';
        if (fnamesArr) typeDefs.push(fnamesArr);
        const ifacesArr = td.ifaces.length ? `static const uint32_t mxif_${tid}[] = { ${td.ifaces.map(i => `${getTypeId(i.decl)}U`).join(', ')} };` : '';
        if (ifacesArr) typeDefs.push(ifacesArr);

        const dispFn = `mxdisp_${tid}`;
        const getFn = `mxget_${tid}`;
        const setFn = `mxset_${tid}`;
        const vtName = `mxvt_${tid}`;
        const ctorName = `mxctor_${tid}`;
        fwdDecls.push(`static MxVal ${dispFn}(MxVal self, const char* method, size_t argc, MxVal* argv);`);
        fwdDecls.push(`static MxVal ${getFn}(MxVal self, const char* prop);`);
        fwdDecls.push(`static void ${setFn}(MxVal self, const char* prop, MxVal val);`);
        fwdDecls.push(`static MxVal ${ctorName}(size_t argc, MxVal* argv);`);

        typeDefs.push(`static const MxVTable ${vtName} = {
  .type_id = ${tid}U,
  .parent_id = ${td.base ? getTypeId(td.base.decl) : 0}U,
  .name = ${cStrLit(td.name)},
  .kind = ${cStrLit(td.kind)},
  .field_count = ${allFields.length},
  .field_names = ${allFields.length ? `mxfn_names_${tid}` : 'NULL'},
  .ifaces = ${td.ifaces.length ? `mxif_${tid}` : 'NULL'},
  .iface_count = ${td.ifaces.length},
  .dispatch = ${dispFn},
  .get_prop = ${getFn},
  .set_prop = ${setFn},
  .has_toString = ${allMethods.has('toString') ? 'true' : 'false'}
};`);

        // Dispatch
        const dispCases = [];
        for (const [mname, fi] of allMethods) {
          if (!fi || fi.abstract || !fi.decl?.body) continue;
          const margs = fi.params.map((_, i) => `, (${i} < argc ? mx_retain(argv[${i}]) : mx_nil())`).join('');
          dispCases.push(`  if (strcmp(method, ${cStrLit(mname)}) == 0) return ${getFnCName(fi)}(mx_retain(self)${margs});`);
        }
        fnDefs.push(`static MxVal ${dispFn}(MxVal self, const char* method, size_t argc, MxVal* argv) {
  (void)argc; (void)argv;
${dispCases.join('\n')}
  if (strcmp(method, "toString") == 0) return mx_display(self, false);
  mx_panic("%s has no method %s", ${cStrLit(td.name)}, method);
}`);
        // Getters
        const getCases = [];
        for (const [gname, gfn] of allGetters) {
          if (gfn?.decl?.body) getCases.push(`  if (strcmp(prop, ${cStrLit(gname)}) == 0) return ${getFnCName(gfn)}(mx_retain(self));`);
        }
        allFields.forEach((f, idx) => {
          getCases.push(`  if (strcmp(prop, ${cStrLit(f.name)}) == 0) return mx_retain(((MxObj*)self.as.ptr)->fields[${idx}]);`);
        });
        fnDefs.push(`static MxVal ${getFn}(MxVal self, const char* prop) {
${getCases.join('\n')}
  mx_panic("%s has no property %s", ${cStrLit(td.name)}, prop);
}`);
        // Setters
        const setCases = [];
        for (const [sname, sfn] of allSetters) {
          if (sfn?.decl?.body) setCases.push(`  if (strcmp(prop, ${cStrLit(sname)}) == 0) { ${getFnCName(sfn)}(mx_retain(self), val); return; }`);
        }
        allFields.forEach((f, idx) => {
          setCases.push(`  if (strcmp(prop, ${cStrLit(f.name)}) == 0) { MxObj* _o = (MxObj*)self.as.ptr; mx_release(_o->fields[${idx}]); _o->fields[${idx}] = val; return; }`);
        });
        fnDefs.push(`static void ${setFn}(MxVal self, const char* prop, MxVal val) {
${setCases.join('\n')}
  mx_panic("cannot set property %s on %s", prop, ${cStrLit(td.name)});
}`);
        // Field default initializers
        const fieldInits = new Map();
        for (const ctd of chain) {
          for (const fdecl of (ctd.ast?.fields || [])) {
            if (!fdecl.static && fdecl.init) {
              const initCode = emitBoxedBody([], { k: 'block', stmts: [{ k: 'return', value: fdecl.init, span: fdecl.span }], span: fdecl.span });
              const fn = fresh('finit');
              fwdDecls.push(`static MxVal ${fn}(void);`);
              fnDefs.push(`static MxVal ${fn}(void) {\n${initCode}\nreturn mx_nil();\n}`);
              fieldInits.set(fdecl.name, fn);
            }
          }
        }
        // Constructor
        let initFn = null;
        for (let ci = chain.length - 1; ci >= 0; ci--) {
          const c = chain[ci].ctors[0];
          if (c && (chain[ci].ast?.methods || []).some(m => m.isInit && m.body)) { initFn = c; break; }
        }
        let ctorBody = `  MxVal obj = mx_obj_new(&${vtName});\n`;
        for (let i = 0; i < allFields.length; i++) {
          const fn = fieldInits.get(allFields[i].name);
          if (fn) ctorBody += `  ((MxObj*)obj.as.ptr)->fields[${i}] = ${fn}();\n`;
        }
        if (initFn && initFn.decl?.body) {
          const iargs = initFn.params.map((_, i) => `, (${i} < argc ? mx_retain(argv[${i}]) : mx_nil())`).join('');
          ctorBody += `  mx_release(${getFnCName(initFn)}(mx_retain(obj)${iargs}));\n`;
        } else {
          for (let i = 0; i < allFields.length; i++) {
            if (fieldInits.has(allFields[i].name)) {
              ctorBody += `  if (${i} < argc && argv[${i}].kind != MX_NIL) { mx_release(((MxObj*)obj.as.ptr)->fields[${i}]); ((MxObj*)obj.as.ptr)->fields[${i}] = mx_retain(argv[${i}]); }\n`;
            } else {
              ctorBody += `  if (${i} < argc) ((MxObj*)obj.as.ptr)->fields[${i}] = mx_retain(argv[${i}]);\n`;
            }
          }
        }
        ctorBody += `  for (size_t i = 0; i < argc; i++) mx_release(argv[i]);\n  return obj;`;
        fnDefs.push(`static MxVal ${ctorName}(size_t argc, MxVal* argv) {\n(void)argc; (void)argv;\n${ctorBody}\n}`);
      } else if (d.k === 'interface') {
        const td = m.types.get(d.name);
        if (!td) continue;
        for (const mdecl of d.methods || []) {
          const infos = mdecl.accessor === 'get' ? [td.getters.get(mdecl.name)] : mdecl.accessor === 'set' ? [td.setters.get(mdecl.name)] : td.methods.get(mdecl.name) || [];
          const fi = infos.find(x => x && x.decl === mdecl) || infos[0];
          if (!fi || !mdecl.body) continue;
          const cname = getFnCName(fi);
          const params = [];
          if (!mdecl.static) params.push({ sym: { name: 'self' }, isCell: false, initCode: 'mx_retain(v_self)' });
          const cParams = (!mdecl.static ? ['MxVal v_self'] : []);
          const mParamInfos = findParamInfos(mdecl.body, mdecl.params);
          mdecl.params.forEach((p, i) => {
            const pn = `p_${i}_${safeIdent(p.name)}`;
            cParams.push(`MxVal ${pn}`);
            const sym = mParamInfos[i] || fi.params[i];
            params.push({ sym, isCell: boxedLocals.has(sym), initCode: `mx_retain(${pn})` });
          });
          const sig = `static MxVal ${cname}(${cParams.join(', ') || 'void'})`;
          fwdDecls.push(`${sig};`);
          const bodyCode = emitBoxedBody(params.slice(mdecl.static ? 0 : 1), mdecl.body, {});
          fnDefs.push(`${sig} {\n${bodyCode}\nreturn mx_nil();\n}`);
        }
      }
    }
  }

  // ---- Emit Top-level Globals & Functions ----
  for (const m of userMods) {
    if (!m.ast) continue;
    for (const d of m.ast.decls) {
      if (d.k === 'let') {
        const g = m.globals.get(d.stmt.pat.name);
        if (!g) continue;
        const gname = getGlobCName(g);
        globalDecls.push(`static MxVal ${gname} = { MX_NIL, { .i = 0 } };`);
        if (d.stmt.init) {
          const fn = fresh('ginit');
          const bodyCode = emitBoxedBody([], { k: 'block', stmts: [{ k: 'return', value: d.stmt.init, span: d.span }], span: d.span });
          fwdDecls.push(`static MxVal ${fn}(void);`);
          fnDefs.push(`static MxVal ${fn}(void) {\n${bodyCode}\nreturn mx_nil();\n}`);
          globalInits.push(`${gname} = ${fn}();`);
        }
      }
    }
  }

  for (const { d, info } of allFnDecls) {
    if (unboxedFns.has(info)) {
      emitUnboxedFn(info, d.fn);
      continue;
    }
    if (!d.fn.body || d.fn.native || info.async || info.gen) continue;
    const cname = getFnCName(info);
    const cParams = info.params.map((p, i) => `MxVal p_${i}_${safeIdent(p.name)}`);
    const sig = `static MxVal ${cname}(${cParams.join(', ') || 'void'})`;
    fwdDecls.push(`${sig};`);
    const fnParamInfos = findParamInfos(d.fn.body, d.fn.params);
    const fixedParams = info.params.map((p, i) => {
      const sym = fnParamInfos[i] || p;
      const pn = `p_${i}_${safeIdent(p.name)}`;
      return { sym, pat: d.fn.params[i]?.pat, isCell: boxedLocals.has(sym), initCode: pn };
    });
    const fixedBody = emitBoxedBody(fixedParams, d.fn.body, {});
    fnDefs.push(`${sig} {\n${fixedBody}\nreturn mx_nil();\n}`);
  }

  // Entry main
  const entryMod = userMods.find(m => m.name === entryName);
  const mainInfos = entryMod?.fns.get('main') || [];
  const mainFn = mainInfos[0];

  const cSource = [
    `#include "runtime.h"`,
    `#include "runtime_std.h"`,
    `#include <math.h>`,
    `#include <stdio.h>`,
    `#include <stdlib.h>`,
    `#include <string.h>`,
    ``,
    `// ---- Forward Declarations ----`,
    ...fwdDecls,
    ``,
    `// ---- Globals & VTables ----`,
    ...globalDecls,
    ...typeDefs,
    ``,
    `// ---- Lifted Closures ----`,
    ...liftedFns,
    ``,
    `// ---- Functions ----`,
    ...fnDefs,
    ``,
    `static void mx_init_globals(void) {`,
    ...globalInits.map(x => `  ${x}`),
    `}`,
    `static void mx_free_globals(void) {`,
    ...[...globNames.values()].map(g => `  mx_release(${g}); ${g} = mx_nil();`),
    `}`,
    `int main(int argc, char** argv) {`,
    `  mx_argc = argc; mx_argv = argv;`,
    `  mx_init_globals();`,
    mainFn ? `  mx_release(${getFnCName(mainFn)}());` : ``,
    `  mx_free_globals();`,
    `  return 0;`,
    `}`,
    ``,
  ].join('\n');

  return { cSource };
}

function findProjectRoots(file) {
  let d = path.dirname(path.resolve(file));
  while (d !== path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'ply.json'))) {
      const roots = [d];
      if (fs.existsSync(path.join(d, 'src'))) roots.push(path.join(d, 'src'));
      if (fs.existsSync(path.join(d, 'packages'))) roots.push(path.join(d, 'packages'));
      roots.push(path.dirname(path.resolve(file)));
      return roots;
    }
    d = path.dirname(d);
  }
  return [path.dirname(path.resolve(file))];
}

function build(file, out, opts = {}) {
  file = path.resolve(file);
  out = path.resolve(out);
  const roots = opts.roots || findProjectRoots(file);
  const program = compileProgram({
    entry: { name: 'main', file, text: fs.readFileSync(file, 'utf8') },
    resolve: makeResolver({ roots }),
  });
  if (!program.ok) throw new Error(renderDiagnostics(program.diagnostics));
  const { cSource } = lower(program, 'main');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-native-'));
  try {
    const source = path.join(dir, 'program.c');
    fs.writeFileSync(source, cSource);
    const rtDir = path.join(__dirname, 'runtime');
    const args = [
      '-std=c99', '-O2',
      ...(opts.asan || process.env.OLX_NATIVE_ASAN === '1' ? ['-fsanitize=address', '-g'] : []),
      '-I', rtDir,
      source,
      path.join(rtDir, 'runtime.c'),
      path.join(rtDir, 'runtime_std.c'),
      '-lm',
      '-o', out,
    ];
    const r = cp.spawnSync('clang', args, { encoding: 'utf8' });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`C compiler failed:\n${r.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { build, lower };

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('usage: node lang/native/compiler.cjs file.myc output');
    build(process.argv[2], process.argv[3]);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
