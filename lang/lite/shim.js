// Mycel light runtime (M9): the subset of Node's globals and built-in modules that `mycel run` uses, on QuickJS-ng
// (qjs:std / qjs:os, plus the native helpers in host.c as __h). Anything outside this subset makes boot.js hand the
// run to Node before the program starts; calls that still reach a missing piece throw LiteUnsupported.
'use strict';
/* global std, os, __h */

class LiteUnsupported extends Error {
  constructor(what) { super(`${what} is not available in the Mycel light runtime`); this.name = 'LiteUnsupported'; this.what = what; }
}
globalThis.LiteUnsupported = LiteUnsupported;
globalThis.global = globalThis;
// boot.js hooks __onLiteUnsupported: before the program starts, a missing piece hands the run to Node.
const mkUnsupported = (what) => { globalThis.__onLiteUnsupported?.(what); return new LiteUnsupported(what); };
const unsupported = (what) => () => { throw mkUnsupported(what); };

// ---------- events ----------
class EventEmitter {
  constructor() { this._ev = Object.create(null); }
  on(n, f) { (this._ev[n] ??= []).push(f); return this; }
  addListener(n, f) { return this.on(n, f); }
  once(n, f) { const w = (...a) => { this.off(n, w); f.apply(this, a); }; w.listener = f; return this.on(n, w); }
  off(n, f) { const l = this._ev[n]; if (l) { const i = l.findIndex((x) => x === f || x.listener === f); if (i >= 0) l.splice(i, 1); } return this; }
  removeListener(n, f) { return this.off(n, f); }
  removeAllListeners(n) { if (n === undefined) this._ev = Object.create(null); else delete this._ev[n]; return this; }
  emit(n, ...a) { const l = this._ev[n]; if (!l || !l.length) return false; for (const f of [...l]) f.apply(this, a); return true; }
  listenerCount(n) { return this._ev[n]?.length ?? 0; }
}

// ---------- bytes ----------
const hexTab = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64R = (() => { const t = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i; t[45] = 62; t[95] = 63; return t; })();
const utf8 = (s) => new Uint8Array(__h.utf8Encode(String(s)));
// Node decodes invalid UTF-8 as U+FFFD; JS_NewStringLen does the same for malformed sequences.
const unutf8 = (u8, start = 0, end = u8.length) => __h.utf8Decode(u8.buffer, u8.byteOffset + start, Math.max(0, end - start));

class Buffer extends Uint8Array {
  static alloc(n, fill) { const b = new Buffer(n); if (fill !== undefined) b.fill(typeof fill === 'string' ? fill.charCodeAt(0) : fill); return b; }
  static allocUnsafe(n) { return new Buffer(n); }
  static isBuffer(x) { return x instanceof Buffer; }
  static byteLength(s, enc) { return typeof s === 'string' ? Buffer.from(s, enc).length : s.byteLength; }
  static from(x, enc, len) {
    if (typeof x === 'string') {
      switch ((enc ?? 'utf8').toLowerCase()) {
        case 'utf8': case 'utf-8': { const u = utf8(x); return new Buffer(u.buffer, u.byteOffset, u.length); }
        case 'hex': { const n = x.length >> 1, b = new Buffer(n); for (let i = 0; i < n; i++) { const v = parseInt(x.substr(2 * i, 2), 16); if (Number.isNaN(v)) return b.subarray(0, i); b[i] = v; } return b; }
        case 'base64': case 'base64url': {
          const out = []; let acc = 0, bits = 0;
          for (let i = 0; i < x.length; i++) { const c = x.charCodeAt(i); const v = c < 128 ? B64R[c] : -1; if (v < 0) continue; acc = (acc << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); } }
          return Buffer.from(out);
        }
        case 'latin1': case 'binary': case 'ascii': { const b = new Buffer(x.length); for (let i = 0; i < x.length; i++) b[i] = x.charCodeAt(i) & 255; return b; }
        default: throw mkUnsupported(`Buffer encoding ${enc}`);
      }
    }
    if (x instanceof ArrayBuffer) return new Buffer(x, enc ?? 0, len ?? x.byteLength - (enc ?? 0));
    if (ArrayBuffer.isView(x)) { const b = new Buffer(x.byteLength); b.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)); return b; }
    const b = new Buffer(x.length); for (let i = 0; i < x.length; i++) b[i] = x[i] & 255; return b;
  }
  static concat(list, total) {
    total ??= list.reduce((n, b) => n + b.length, 0);
    const out = new Buffer(total); let off = 0;
    for (const b of list) { out.set(b.subarray(0, Math.min(b.length, total - off)), off); off += b.length; if (off >= total) break; }
    return out;
  }
  toString(enc = 'utf8', start = 0, end = this.length) {
    start = Math.max(0, start | 0); end = Math.min(this.length, end);
    switch (String(enc).toLowerCase()) {
      case 'utf8': case 'utf-8': return unutf8(this, start, end);
      case 'hex': { let s = ''; for (let i = start; i < end; i++) s += hexTab[this[i]]; return s; }
      case 'base64': case 'base64url': {
        let s = '';
        for (let i = start; i < end; i += 3) {
          const a = this[i], b = i + 1 < end ? this[i + 1] : 0, c = i + 2 < end ? this[i + 2] : 0;
          s += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < end ? B64[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < end ? B64[c & 63] : '=');
        }
        return enc === 'base64url' ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
      }
      case 'latin1': case 'binary': case 'ascii': { let s = ''; for (let i = start; i < end; i++) s += String.fromCharCode(this[i]); return s; }
      default: throw mkUnsupported(`Buffer encoding ${enc}`);
    }
  }
  equals(o) { if (o.length !== this.length) return false; for (let i = 0; i < this.length; i++) if (o[i] !== this[i]) return false; return true; }
  write(s, off = 0) { const u = utf8(s); this.set(u.subarray(0, this.length - off), off); return Math.min(u.length, this.length - off); }
  slice(a, b) { return this.subarray(a, b); }
  subarray(a, b) { const u = Uint8Array.prototype.subarray.call(this, a, b); return new Buffer(u.buffer, u.byteOffset, u.length); }
  toJSON() { return { type: 'Buffer', data: Array.from(this) }; }
}
globalThis.Buffer = Buffer;

class TextEncoder { get encoding() { return 'utf-8'; } encode(s = '') { return utf8(s); } }
class TextDecoder { constructor(enc = 'utf-8') { this.encoding = enc; } decode(b) { if (!b) return ''; const u = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength); return unutf8(u); } }
globalThis.TextEncoder ??= TextEncoder;
globalThis.TextDecoder ??= TextDecoder;

// ---------- timers (Node-shaped handles over qjs:os) ----------
// unref() is recorded but QuickJS keeps every armed timer alive until it fires (see process.__beforeExit).
const liveTimers = new Set();
class Timeout {
  constructor(fn, ms, args, repeat) { this._fn = fn; this._ms = Math.max(1, Number(ms) || 0); this._args = args; this._repeat = repeat; this._ref = true; this._arm(); }
  _arm() { liveTimers.add(this); this._h = os.setTimeout(() => { if (this._repeat) this._arm(); else liveTimers.delete(this); this._fn(...this._args); }, this._repeat || this._ms === 1 ? this._ms : this._ms); }
  _clear() { liveTimers.delete(this); if (this._h !== undefined) os.clearTimeout(this._h); this._h = undefined; }
  unref() { this._ref = false; return this; }
  ref() { this._ref = true; return this; }
  hasRef() { return this._ref; }
  refresh() { this._clear(); this._arm(); return this; }
  [Symbol.toPrimitive]() { return this._h; }
}
globalThis.setTimeout = (fn, ms, ...args) => new Timeout(fn, ms, args, false);
globalThis.setInterval = (fn, ms, ...args) => new Timeout(fn, ms, args, true);
globalThis.clearTimeout = globalThis.clearInterval = (t) => { if (t instanceof Timeout) t._clear(); };
// setImmediate runs after pending I/O and microtasks: a 0 ms os timer is the closest QuickJS has.
globalThis.setImmediate = (fn, ...args) => { const t = new Timeout(fn, 0, args, false); t._ms = 0; t._clear(); t._h = os.setTimeout(() => { liveTimers.delete(t); fn(...args); }, 0); liveTimers.add(t); return t; };
globalThis.clearImmediate = globalThis.clearTimeout;

// ---------- AbortController / EventTarget (what host.ts needs) ----------
class Event { constructor(type) { this.type = type; } }
class EventTarget {
  constructor() { this._l = Object.create(null); }
  addEventListener(t, f, o) { (this._l[t] ??= []).push({ f, once: !!o?.once }); }
  removeEventListener(t, f) { const l = this._l[t]; if (l) { const i = l.findIndex((x) => x.f === f); if (i >= 0) l.splice(i, 1); } }
  dispatchEvent(e) { for (const x of [...(this._l[e.type] ?? [])]) { if (x.once) this.removeEventListener(e.type, x.f); x.f.call(this, e); } if (typeof this['on' + e.type] === 'function') this['on' + e.type](e); return true; }
}
class AbortSignal extends EventTarget {
  constructor() { super(); this.aborted = false; this.reason = undefined; this.onabort = null; }
  throwIfAborted() { if (this.aborted) throw this.reason; }
  static abort(r) { const c = new AbortController(); c.abort(r); return c.signal; }
  static timeout(ms) { const c = new AbortController(); setTimeout(() => c.abort(new Error('The operation was aborted due to timeout')), ms).unref(); return c.signal; }
  static any(list) { const c = new AbortController(); for (const s of list) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason), { once: true }); } return c.signal; }
}
class AbortController {
  constructor() { this.signal = new AbortSignal(); }
  abort(reason) { const s = this.signal; if (s.aborted) return; s.aborted = true; s.reason = reason ?? Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }); s.dispatchEvent(new Event('abort')); }
}
globalThis.Event ??= Event; globalThis.EventTarget ??= EventTarget;
globalThis.AbortSignal ??= AbortSignal; globalThis.AbortController ??= AbortController;

// ---------- URL / URLSearchParams (http server paths, std.web.decodeForm) ----------
const formDecode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s.replace(/\+/g, ' '); } };
class URLSearchParams {
  constructor(init = '') {
    this._p = [];
    if (typeof init === 'string') {
      for (const part of init.replace(/^\?/, '').split('&')) {
        if (!part) continue;
        const i = part.indexOf('=');
        this._p.push(i < 0 ? [formDecode(part), ''] : [formDecode(part.slice(0, i)), formDecode(part.slice(i + 1))]);
      }
    } else if (init) for (const [k, v] of (init instanceof Map || Array.isArray(init) ? init : Object.entries(init))) this._p.push([String(k), String(v)]);
  }
  get(k) { const e = this._p.find((x) => x[0] === k); return e ? e[1] : null; }
  getAll(k) { return this._p.filter((x) => x[0] === k).map((x) => x[1]); }
  has(k) { return this._p.some((x) => x[0] === k); }
  set(k, v) { this.delete(k); this._p.push([k, String(v)]); }
  append(k, v) { this._p.push([k, String(v)]); }
  delete(k) { this._p = this._p.filter((x) => x[0] !== k); }
  forEach(f) { for (const [k, v] of this._p) f(v, k, this); }
  entries() { return this._p[Symbol.iterator](); }
  [Symbol.iterator]() { return this._p[Symbol.iterator](); }
  toString() { const e = (s) => encodeURIComponent(s).replace(/%20/g, '+'); return this._p.map(([k, v]) => e(k) + '=' + e(v)).join('&'); }
}
class URL {
  constructor(input, base) {
    const m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/.exec(String(input));
    if (!m) {
      if (base === undefined) throw new TypeError(`Invalid URL: ${input}`);
      const b = base instanceof URL ? base : new URL(base);
      const s = String(input);
      const [, p = '', q = '', h = ''] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(s) ?? [];
      const path = p.startsWith('/') ? p : p ? b.pathname.replace(/[^/]*$/, '') + p : b.pathname;
      return new URL(`${b.protocol}//${b.host}${path}${q || (p ? '' : b.search)}${h}`);
    }
    this.protocol = m[1].toLowerCase();
    const auth = m[2].lastIndexOf('@');
    this.host = (auth >= 0 ? m[2].slice(auth + 1) : m[2]).toLowerCase();
    const hp = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(this.host) ?? [this.host, this.host, ''];
    this.hostname = hp[1]; this.port = hp[2] ?? '';
    const segs = []; for (const s of (m[3] || '/').split('/').slice(1)) { if (s === '..') segs.pop(); else if (s !== '.') segs.push(s); }
    this.pathname = '/' + segs.join('/');
    this.search = m[4] && m[4] !== '?' ? m[4] : '';
    this.hash = m[5] && m[5] !== '#' ? m[5] : '';
    this.searchParams = new URLSearchParams(this.search);
  }
  get origin() { return `${this.protocol}//${this.host}`; }
  get href() { return `${this.protocol}//${this.host}${this.pathname}${this.search}${this.hash}`; }
  toString() { return this.href; }
  toJSON() { return this.href; }
}
globalThis.URL ??= URL; globalThis.URLSearchParams ??= URLSearchParams;
globalThis.structuredClone ??= (v) => JSON.parse(JSON.stringify(v));
globalThis.fetch ??= unsupported('fetch (std.http client)');

// ---------- process ----------
const platform = os.platform === 'win32' ? 'win32' : os.platform; // 'darwin', 'linux', ...
const sep = platform === 'win32' ? '\\' : '/';
let flushArmed = false;
const writer = (file, fd) => ({
  fd,
  isTTY: os.isatty(fd),
  get columns() { const s = os.ttyGetWinSize(fd); return s ? s[0] : undefined; },
  write(s, enc, cb) {
    if (typeof s !== 'string') s = s instanceof Uint8Array ? unutf8(s) : String(s);
    if (fd === 2) std.out.flush(); // keep stdout/stderr ordered when both go to one terminal or file
    file.puts(s);
    if (fd === 2) file.flush();
    // stdout stays buffered while the program computes (Node issues one write per call; Python buffers too), and is
    // flushed as soon as the loop goes idle, so a server's "Serving on ..." line shows before it waits.
    else if (!flushArmed) { flushArmed = true; os.setTimeout(() => { flushArmed = false; std.out.flush(); }, 0); }
    if (typeof enc === 'function') enc(); else if (typeof cb === 'function') cb();
    return true;
  },
  on() { return this; }, once() { return this; }, end() {},
});
const envObj = std.getenviron();
const proc = new EventEmitter();
Object.assign(proc, {
  argv: [os.exePath() ?? 'mycel', ...scriptArgs.slice(1)],
  execArgv: [],
  env: envObj,
  platform,
  arch: 'arm64',
  pid: os.getpid(),
  version: 'v0.0.0-lite',
  versions: { mycelLite: '1', quickjs: '0.18.0' },
  execPath: os.exePath() ?? '',
  exitCode: undefined,
  release: { name: 'mycel-lite' },
  stdout: writer(std.out, 1),
  stderr: writer(std.err, 2),
  stdin: { fd: 0, isTTY: os.isatty(0), setRawMode() {}, on() {}, pause() {}, resume() {} },
  cwd() { const [d, e] = os.getcwd(); if (e) throw fsError(e, 'uv_cwd', ''); return d; },
  chdir(d) { const e = os.chdir(d); if (e) throw fsError(e, 'chdir', d); },
  exit(code) { if (code !== undefined) proc.exitCode = code; proc.emit('exit', proc.exitCode ?? 0); std.out.flush(); std.err.flush(); std.exit(Number(proc.exitCode ?? 0)); },
  nextTick(f, ...a) { queueMicrotask(() => f(...a)); },
  hrtime: Object.assign((prev) => { const ns = BigInt(Math.round(os.now() * 1e3)); // os.now() is in microseconds
    const s = [Number(ns / 1000000000n), Number(ns % 1000000000n)]; return prev ? [s[0] - prev[0], s[1] - prev[1]] : s; }, { bigint: () => BigInt(Math.round(os.now() * 1e3)) }),
  memoryUsage: Object.assign(() => ({ rss: __h.heapBytes(), heapUsed: __h.heapBytes(), heapTotal: __h.heapBytes(), external: 0 }), { rss: () => __h.heapBytes() }),
  uptime: () => os.now() / 1e6,
  emitWarning() {},
  umask: () => 0o22,
  kill: (pid, sig) => os.kill(pid, os[sig ?? 'SIGTERM'] ?? os.SIGTERM),
  // host.c hooks
  __pendingRejections: new Map(),
  __rejection(promise, reason, handled) {
    if (handled) {
      if (proc.__pendingRejections.delete(promise)) return;
      proc.emit('rejectionHandled', promise);
      return;
    }
    if (proc.listenerCount('unhandledRejection')) { proc.emit('unhandledRejection', reason, promise); return; }
    // Node: an unhandled rejection with no listener ends the process (exit 1) once the microtasks have drained
    proc.__pendingRejections.set(promise, reason);
    os.setTimeout(() => {
      if (!proc.__pendingRejections.has(promise)) return;
      std.out.flush();
      std.err.puts((reason && reason.stack ? `${reason.name ?? 'Error'}: ${reason.message}\n${reason.stack}` : `Uncaught ${String(reason)}`) + '\n');
      std.err.flush();
      std.exit(1);
    }, 0);
  },
  // Called by host.c when the loop is idle. 0: nothing to do (exit). 1: 'beforeExit' ran and armed a timer.
  // 2: it ran without arming a timer (host.c continues only if it queued promise jobs). An unref'd timer still keeps
  // QuickJS's loop alive until it fires (Mycel's CLI run path arms none; documented in lite/README.md).
  __beforeExit() {
    if (!proc.listenerCount('beforeExit')) return 0;
    proc.emit('beforeExit', proc.exitCode ?? 0);
    return liveTimers.size ? 1 : 2;
  },
  __exitCode() { proc.emit('exit', proc.exitCode ?? 0); std.out.flush(); return Number(proc.exitCode ?? 0); },
});
globalThis.process = proc;

// ---------- console (strings in, Node-like text out) ----------
const inspect = (v, depth = 0, seen = new Set()) => {
  if (typeof v === 'string') return depth ? `'${v}'` : v;
  if (typeof v === 'bigint') return `${v}n`;
  if (typeof v === 'function') return `[Function: ${v.name || '(anonymous)'}]`;
  if (typeof v === 'symbol') return v.toString();
  if (v === null || typeof v !== 'object') return String(v);
  if (v instanceof Error) return v.stack ? `${v.name}: ${v.message}\n${v.stack.replace(/\n$/, '')}` : `${v.name}: ${v.message}`;
  if (seen.has(v) || depth > 2) return Array.isArray(v) ? '[Array]' : '[Object]';
  seen.add(v);
  try {
    if (Array.isArray(v)) return `[ ${v.map((x) => inspect(x, depth + 1, seen)).join(', ')} ]`;
    if (v instanceof Map) return `Map(${v.size}) { ${[...v].map(([k, x]) => `${inspect(k, depth + 1, seen)} => ${inspect(x, depth + 1, seen)}`).join(', ')} }`;
    const keys = Object.keys(v);
    return keys.length ? `{ ${keys.map((k) => `${k}: ${inspect(v[k], depth + 1, seen)}`).join(', ')} }` : '{}';
  } finally { seen.delete(v); }
};
const fmt = (args) => args.map((a) => inspect(a)).join(' ') + '\n';
globalThis.console = {
  log: (...a) => proc.stdout.write(fmt(a)), info: (...a) => proc.stdout.write(fmt(a)), debug: (...a) => proc.stdout.write(fmt(a)),
  error: (...a) => proc.stderr.write(fmt(a)), warn: (...a) => proc.stderr.write(fmt(a)), trace: (...a) => proc.stderr.write(fmt(a)),
  dir: (v) => proc.stdout.write(inspect(v) + '\n'), time() {}, timeEnd() {},
};

// ---------- fs ----------
function fsError(err, syscall, p) {
  const code = __h.errnoName(err);
  const e = new Error(`${code}: ${__h.strerror(err).toLowerCase()}, ${syscall}${p !== undefined ? ` '${p}'` : ''}`);
  e.code = code; e.errno = -Math.abs(err); e.syscall = syscall; if (p !== undefined) e.path = p;
  return e;
}
const S_IFMT = os.S_IFMT, S_IFDIR = os.S_IFDIR, S_IFREG = os.S_IFREG, S_IFLNK = os.S_IFLNK;
class Stats {
  constructor(st) {
    Object.assign(this, st);
    this.mtimeMs = st.mtime; this.atimeMs = st.atime; this.ctimeMs = st.ctime; this.birthtimeMs = st.ctime;
    this.mtime = new Date(st.mtime); this.atime = new Date(st.atime); this.ctime = new Date(st.ctime);
  }
  isDirectory() { return (this.mode & S_IFMT) === S_IFDIR; }
  isFile() { return (this.mode & S_IFMT) === S_IFREG; }
  isSymbolicLink() { return (this.mode & S_IFMT) === S_IFLNK; }
  isFIFO() { return (this.mode & S_IFMT) === os.S_IFIFO; }
  isSocket() { return (this.mode & S_IFMT) === os.S_IFSOCK; }
  isBlockDevice() { return false; } isCharacterDevice() { return (this.mode & S_IFMT) === os.S_IFCHR; }
}
const pathStr = (p) => (p instanceof URL ? p.pathname : String(p));
const statOf = (fn, name) => (p, opts) => {
  p = pathStr(p);
  const [st, err] = fn(p);
  if (err) { if (opts?.throwIfNoEntry === false && __h.errnoName(err) === 'ENOENT') return undefined; throw fsError(err, name, p); }
  return new Stats(st);
};
const statSync = statOf(os.stat, 'stat'), lstatSync = statOf(os.lstat, 'lstat');
const encOf = (o) => (typeof o === 'string' ? o : o?.encoding);
const toBytes = (data, enc) => (typeof data === 'string' ? Buffer.from(data, enc ?? 'utf8') : data instanceof Uint8Array ? data : Buffer.from(String(data)));
function openFd(p, flags, mode = 0o666) {
  const fd = os.open(p, flags | __h.O_BINARY, mode);
  if (fd < 0) throw fsError(-fd, 'open', p);
  return fd;
}
function readAll(fd) {
  const chunks = []; let total = 0;
  for (;;) {
    const ab = new ArrayBuffer(total < 65536 ? 65536 : Math.min(total, 1 << 24));
    const n = os.read(fd, ab, 0, ab.byteLength);
    if (n < 0) throw fsError(-n, 'read');
    if (n === 0) break;
    chunks.push(new Buffer(ab, 0, n)); total += n;
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total);
}
function writeAll(fd, bytes, p) {
  let off = 0;
  while (off < bytes.length) {
    const n = os.write(fd, bytes.buffer, bytes.byteOffset + off, bytes.length - off);
    if (n < 0) throw fsError(-n, 'write', p);
    off += n;
  }
}
const flagsOf = (f, dflt) => {
  switch (f ?? dflt) {
    case 'r': return os.O_RDONLY;
    case 'w': return os.O_WRONLY | os.O_CREAT | os.O_TRUNC;
    case 'wx': return os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_EXCL;
    case 'a': return os.O_WRONLY | os.O_CREAT | os.O_APPEND;
    case 'r+': return os.O_RDWR;
    case 'w+': return os.O_RDWR | os.O_CREAT | os.O_TRUNC;
    case 'a+': return os.O_RDWR | os.O_CREAT | os.O_APPEND;
    default: throw mkUnsupported(`fs flag ${f}`);
  }
};
const fs = {
  __esModule: true,
  constants: { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1, O_RDONLY: os.O_RDONLY, O_WRONLY: os.O_WRONLY, O_CREAT: os.O_CREAT },
  Stats,
  statSync, lstatSync,
  fstatSync: unsupported('fs.fstatSync'),
  existsSync(p) { try { const [, err] = os.stat(pathStr(p)); return !err; } catch { return false; } },
  accessSync(p) { statSync(p); },
  readFileSync(p, o) {
    const enc = encOf(o);
    let b;
    if (p === 0 || p === '/dev/stdin') b = readAll(0);
    else { const fd = openFd(pathStr(p), flagsOf(typeof o === 'object' ? o?.flag : undefined, 'r')); try { b = readAll(fd); } finally { os.close(fd); } }
    return enc ? b.toString(enc) : b;
  },
  writeFileSync(p, data, o) {
    const fd = typeof p === 'number' ? p : openFd(pathStr(p), flagsOf(typeof o === 'object' ? o?.flag : undefined, 'w'), (typeof o === 'object' && o?.mode) || 0o666);
    try { writeAll(fd, toBytes(data, encOf(o)), p); } finally { if (typeof p !== 'number') os.close(fd); }
  },
  appendFileSync(p, data, o) { fs.writeFileSync(p, data, { ...(typeof o === 'object' ? o : { encoding: o }), flag: 'a' }); },
  openSync(p, f = 'r', mode) { return openFd(pathStr(p), typeof f === 'number' ? f : flagsOf(f), mode); },
  closeSync(fd) { os.close(fd); },
  readSync(fd, buf, off = 0, len = buf.length - off) {
    if (fd === 0) std.out.flush(); // input("prompt: ") must show the prompt before blocking
    const n = os.read(fd, buf.buffer, buf.byteOffset + off, len);
    if (n < 0) throw fsError(-n, 'read');
    return n;
  },
  writeSync(fd, data, off, len) {
    const b = toBytes(data);
    const view = typeof data === 'string' ? b : b.subarray(off ?? 0, len === undefined ? undefined : (off ?? 0) + len);
    writeAll(fd, view); return view.length;
  },
  fsyncSync() {},
  readdirSync(p, o) {
    p = pathStr(p);
    const [names, err] = os.readdir(p);
    if (err) throw fsError(err, 'scandir', p);
    const list = names.filter((n) => n !== '.' && n !== '..').sort();
    if (!o?.withFileTypes) return list;
    return list.map((name) => { const st = lstatSync(p + sep + name); return Object.assign(st, { name, parentPath: p, path: p }); });
  },
  mkdirSync(p, o) {
    p = pathStr(p);
    const mode = (typeof o === 'object' ? o?.mode : o) ?? 0o777;
    if (typeof o === 'object' && o?.recursive) {
      const path = require('path');
      const abs = path.resolve(p);
      if (fs.existsSync(abs)) { if (!statSync(abs).isDirectory()) throw fsError(17, 'mkdir', p); return undefined; }
      const parent = path.dirname(abs);
      let first;
      if (parent !== abs && !fs.existsSync(parent)) first = fs.mkdirSync(parent, o);
      const e = os.mkdir(abs, mode);
      if (e && __h.errnoName(e) !== 'EEXIST') throw fsError(e, 'mkdir', p);
      return first ?? abs;
    }
    const e = os.mkdir(p, mode);
    if (e) throw fsError(e, 'mkdir', p);
    return undefined;
  },
  mkdtempSync(prefix) {
    const [d, e] = os.mkdtemp(prefix);
    if (e) throw fsError(e, 'mkdtemp', prefix);
    return d;
  },
  realpathSync: Object.assign((p) => { p = pathStr(p); const [r, e] = os.realpath(p); if (e) throw fsError(e, 'realpath', p); return r; }, { native: (p) => fs.realpathSync(p) }),
  readlinkSync(p) { const [r, e] = os.readlink(pathStr(p)); if (e) throw fsError(e, 'readlink', p); return r; },
  renameSync(a, b) { const e = os.rename(pathStr(a), pathStr(b)); if (e) throw fsError(e, 'rename', a); },
  unlinkSync(p) { const st = lstatSync(p); if (st.isDirectory()) throw fsError(1, 'unlink', p); const e = os.remove(pathStr(p)); if (e) throw fsError(e, 'unlink', p); },
  rmdirSync(p) { const e = os.remove(pathStr(p)); if (e) throw fsError(e, 'rmdir', p); },
  rmSync(p, o) {
    p = pathStr(p);
    const st = lstatSync(p, { throwIfNoEntry: false });
    if (!st) { if (o?.force) return; throw fsError(2, 'rm', p); }
    if (st.isDirectory()) {
      if (!o?.recursive) throw Object.assign(new Error(`Path is a directory: rm returned EISDIR (is a directory) ${p}`), { code: 'ERR_FS_EISDIR' });
      for (const n of fs.readdirSync(p)) fs.rmSync(p + sep + n, o);
    }
    const e = os.remove(p);
    if (e && !(o?.force && __h.errnoName(e) === 'ENOENT')) throw fsError(e, 'rm', p);
  },
  copyFileSync(a, b) { fs.writeFileSync(b, fs.readFileSync(a)); },
  chmodSync() {},
  symlinkSync(target, p) { const e = os.symlink(String(target), pathStr(p)); if (e) throw fsError(e, 'symlink', p); },
  promises: new Proxy({}, { get: (_, k) => k === 'then' ? undefined : unsupported(`fs.promises.${String(k)}`) }),
};
for (const k of ['readFile', 'writeFile', 'stat', 'readdir', 'mkdir', 'rm', 'watch', 'createReadStream', 'createWriteStream']) fs[k] = unsupported(`fs.${k}`);

// ---------- os ----------
const homedir = () => envObj.HOME ?? envObj.USERPROFILE ?? '/';
const nodeOs = {
  __esModule: true,
  EOL: platform === 'win32' ? '\r\n' : '\n',
  platform: () => platform,
  tmpdir: () => {
    let t = platform === 'win32' ? (envObj.TEMP ?? envObj.TMP ?? 'C:\\Windows\\Temp') : (envObj.TMPDIR ?? envObj.TMP ?? envObj.TEMP ?? '/tmp');
    if (t.length > 1 && (t.endsWith('/') || (platform === 'win32' && t.endsWith('\\') && !t.endsWith(':\\')))) t = t.slice(0, -1);
    return t;
  },
  homedir,
  hostname: () => envObj.HOSTNAME ?? 'localhost',
  cpus: () => [{}],
  availableParallelism: () => 1,
  totalmem: () => 0, freemem: () => 0,
  type: () => (platform === 'darwin' ? 'Darwin' : platform === 'win32' ? 'Windows_NT' : 'Linux'),
  release: () => '', arch: () => 'arm64',
  userInfo: () => ({ username: envObj.USER ?? envObj.USERNAME ?? '', homedir: homedir() }),
};

// ---------- crypto ----------
const toAB = (d, enc) => { const b = toBytes(d, enc); return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const copyAB = (d, enc) => { const b = toBytes(d, enc); const c = new Uint8Array(b.length); c.set(b); return c.buffer; };
const ALG = { sha256: 256, sha1: 1 };
const algOf = (a) => { const n = ALG[String(a).toLowerCase().replace('-', '')]; if (!n) throw mkUnsupported(`crypto hash ${a}`); return n; };
const digestOut = (ab, enc) => { const b = Buffer.from(ab); return enc ? b.toString(enc) : b; };
class Hash {
  constructor(alg) { this._a = algOf(alg); this._parts = []; }
  update(d, enc) { this._parts.push(copyAB(d, enc)); return this; }
  digest(enc) { return digestOut(__h.sha(this._a, this._parts), enc); }
}
class Hmac {
  constructor(alg, key) {
    this._a = algOf(alg);
    let k = new Uint8Array(copyAB(key));
    if (k.length > 64) k = new Uint8Array(__h.sha(this._a, [k.buffer]));
    const ipad = new Uint8Array(64), opad = new Uint8Array(64);
    for (let i = 0; i < 64; i++) { ipad[i] = (k[i] ?? 0) ^ 0x36; opad[i] = (k[i] ?? 0) ^ 0x5c; }
    this._o = opad.buffer; this._parts = [ipad.buffer];
  }
  update(d, enc) { this._parts.push(copyAB(d, enc)); return this; }
  digest(enc) { return digestOut(__h.sha(this._a, [this._o, __h.sha(this._a, this._parts)]), enc); }
}
const randomBytes = (n) => Buffer.from(__h.randomBytes(n));
const crypto = {
  __esModule: true,
  createHash: (a) => new Hash(a),
  createHmac: (a, k) => new Hmac(a, k),
  randomBytes,
  randomUUID() { const b = randomBytes(16); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; const h = b.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; },
  randomInt(lo, hi) { if (hi === undefined) { hi = lo; lo = 0; } const b = randomBytes(6); const x = b.reduce((a, v) => a * 256 + v, 0); return lo + (x % (hi - lo)); },
  timingSafeEqual: (a, b) => { if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length'); let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; },
};
globalThis.crypto ??= { randomUUID: crypto.randomUUID, getRandomValues(a) { const b = randomBytes(a.byteLength); new Uint8Array(a.buffer, a.byteOffset, a.byteLength).set(b); return a; } };

// ---------- child_process (spawnSync only; POSIX) ----------
const child_process = {
  __esModule: true,
  spawnSync(cmd, args = [], o = {}) {
    if (!__h.spawnSync) throw mkUnsupported('child_process.spawnSync on this platform');
    if (o.shell || (o.stdio && o.stdio !== 'pipe')) throw mkUnsupported('child_process.spawnSync with a shell or inherited stdio');
    const env = o.env ? Object.entries(o.env).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`) : null;
    const input = o.input === undefined ? new ArrayBuffer(0) : copyAB(o.input);
    const r = __h.spawnSync(String(cmd), args.map(String), env, input, o.timeout ?? 0, o.maxBuffer ?? 1024 * 1024);
    const enc = o.encoding && o.encoding !== 'buffer' ? o.encoding : undefined;
    const out = (ab) => (ab ? digestOut(ab, enc) : enc ? '' : Buffer.alloc(0));
    const res = { pid: 0, status: r.status ?? null, signal: r.signal ? (Object.keys(os).find((k) => k.startsWith('SIG') && os[k] === r.signal) ?? 'SIGTERM') : null, stdout: out(r.stdout), stderr: out(r.stderr) };
    res.output = [null, res.stdout, res.stderr];
    if (r.error !== undefined) {
      const code = __h.errnoName(r.error);
      res.error = Object.assign(new Error(code === 'ETIMEDOUT' ? `spawnSync ${cmd} ETIMEDOUT` : `spawnSync ${cmd} ${code}`), { code, errno: -r.error, syscall: `spawnSync ${cmd}`, path: cmd, spawnargs: args });
    }
    return res;
  },
  execFileSync: unsupported('child_process.execFileSync'),
  execSync: unsupported('child_process.execSync'),
  spawn: unsupported('child_process.spawn'),
  fork: unsupported('child_process.fork'),
  execFile: unsupported('child_process.execFile'),
};

// ---------- readline (lines from stdin for std.io.readLine) ----------
const readline = {
  __esModule: true,
  createInterface({ input }) {
    if (input !== proc.stdin) throw mkUnsupported('readline on a non-stdin stream');
    const rl = new EventEmitter();
    let rest = '', closed = false;
    const ab = new ArrayBuffer(65536);
    const finish = () => { if (closed) return; closed = true; os.setReadHandler(0, null); if (rest) { const l = rest; rest = ''; rl.emit('line', l); } rl.emit('close'); };
    os.setReadHandler(0, () => {
      const n = os.read(0, ab, 0, ab.byteLength);
      if (n <= 0) { finish(); return; }
      rest += unutf8(new Uint8Array(ab, 0, n));
      let i;
      while (!closed && (i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i).replace(/\r$/, ''); rest = rest.slice(i + 1); rl.emit('line', l); }
    });
    rl.close = finish;
    rl.question = unsupported('readline.question');
    rl.setPrompt = () => {}; rl.prompt = () => {};
    return rl;
  },
};

// ---------- vm ----------
class Script { constructor(code, o) { this._code = code; this._file = o?.filename ?? 'evalmachine.<anonymous>'; } runInThisContext() { return __h.evalScript(this._code, this._file); } }
const vm = { __esModule: true, Script, runInThisContext: (code, o) => new Script(code, o).runInThisContext(), createContext: unsupported('vm.createContext'), runInNewContext: unsupported('vm.runInNewContext') };

// ---------- http (a minimal HTTP/1.1 server for std.http.serve and std.web; POSIX sockets) ----------
const STATUS = { 200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 413: 'Payload Too Large', 500: 'Internal Server Error' };
class IncomingMessage {
  constructor(method, url, headers, body) { this.method = method; this.url = url; this.headers = headers; this._body = body; }
  async *[Symbol.asyncIterator]() { if (this._body.length) yield this._body; }
}
class ServerResponse {
  constructor(conn) { this._c = conn; this._status = 200; this._headers = {}; this._done = false; }
  setHeader(k, v) { this._headers[k] = v; return this; }
  writeHead(status, headers) { this._status = status; if (headers) for (const [k, v] of Object.entries(headers)) this._headers[k] = v; return this; }
  end(body = '') {
    if (this._done) throw new Error('ERR_STREAM_WRITE_AFTER_END');
    this._done = true;
    const b = toBytes(body);
    const lines = [`HTTP/1.1 ${this._status} ${STATUS[this._status] ?? 'Status'}`];
    const has = (n) => Object.keys(this._headers).some((k) => k.toLowerCase() === n);
    for (const [k, v] of Object.entries(this._headers)) lines.push(`${k}: ${v}`);
    if (!has('content-length')) lines.push(`Content-Length: ${b.length}`);
    if (!has('date')) lines.push(`Date: ${new Date().toUTCString()}`);
    lines.push(`Connection: ${this._c.keepAlive ? 'keep-alive' : 'close'}`);
    this._c.send(Buffer.concat([Buffer.from(lines.join('\r\n') + '\r\n\r\n'), b]));
    return this;
  }
}
class Conn {
  constructor(server, fd) { this.server = server; this.fd = fd; this.buf = Buffer.alloc(0); this.out = []; this.closed = false; this.busy = false; this.keepAlive = true; }
  start() { os.setReadHandler(this.fd, () => this.onRead()); }
  onRead() {
    const r = __h.recv(this.fd);
    if (typeof r === 'number') { if (__h.errnoName(r) === 'EAGAIN') return; this.close(); return; }
    if (r === null) { this.close(); return; }
    this.buf = Buffer.concat([this.buf, new Buffer(r)]);
    this.pump();
  }
  pump() {
    if (this.busy || this.closed) return;
    const end = this.buf.indexOf(13) >= 0 ? this.buf.toString('latin1').indexOf('\r\n\r\n') : -1;
    if (end < 0) { if (this.buf.length > 64 * 1024) this.fail(431); return; }
    const head = this.buf.toString('latin1', 0, end).split('\r\n');
    const [method, url, version] = head[0].split(' ');
    if (!method || !url) return this.fail(400);
    const headers = Object.create(null);
    for (const l of head.slice(1)) { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
    if (headers['transfer-encoding']) return this.fail(501);
    const len = Number(headers['content-length'] ?? 0);
    if (!(len >= 0) || len > 1_000_000) return this.fail(413);
    if (this.buf.length < end + 4 + len) return;
    const body = this.buf.subarray(end + 4, end + 4 + len);
    this.buf = this.buf.subarray(end + 4 + len);
    this.keepAlive = version === 'HTTP/1.1' ? (headers.connection ?? '').toLowerCase() !== 'close' : (headers.connection ?? '').toLowerCase() === 'keep-alive';
    this.busy = true;
    const res = new ServerResponse(this);
    this.server.emit('request', new IncomingMessage(method, url, headers, Buffer.from(body)), res);
  }
  fail(status) { this.keepAlive = false; new ServerResponse(this).writeHead(status).end(STATUS[status] ?? 'error'); }
  send(bytes) { this.out.push(bytes); this.flush(); }
  flush() {
    while (this.out.length) {
      const b = this.out[0];
      const n = __h.send(this.fd, b.buffer, b.byteOffset);
      if (typeof n === 'number' && n < 0) { if (__h.errnoName(n) === 'EAGAIN') { os.setWriteHandler(this.fd, () => this.flush()); return; } this.close(); return; }
      if (b.byteOffset + n >= b.buffer.byteLength) this.out.shift();
      else this.out[0] = new Buffer(b.buffer, b.byteOffset + n, b.buffer.byteLength - b.byteOffset - n);
    }
    os.setWriteHandler(this.fd, null);
    this.busy = false;
    if (!this.keepAlive || this.server._closing) this.close(); else this.pump();
  }
  close() { if (this.closed) return; this.closed = true; os.setReadHandler(this.fd, null); os.setWriteHandler(this.fd, null); os.close(this.fd); this.server._conns.delete(this); }
}
class Server extends EventEmitter {
  constructor(handler) { super(); this._conns = new Set(); this._fd = -1; this._closing = false; if (handler) this.on('request', handler); }
  listen(port, host = '127.0.0.1', cb) {
    if (typeof host === 'function') { cb = host; host = '127.0.0.1'; }
    if (!__h.listen) throw mkUnsupported('http.createServer on this platform');
    const fd = __h.listen(host === 'localhost' ? '127.0.0.1' : host, Number(port));
    queueMicrotask(() => {
      if (fd < 0) { const code = __h.errnoName(fd); this.emit('error', Object.assign(new Error(`listen ${code}: ${host}:${port}`), { code })); return; }
      this._fd = fd;
      os.setReadHandler(fd, () => {
        for (;;) {
          const c = __h.accept(fd);
          if (c < 0) return;
          const conn = new Conn(this, c); this._conns.add(conn); conn.start();
        }
      });
      this.emit('listening');
      cb?.();
    });
    return this;
  }
  address() { return this._fd >= 0 ? { port: __h.localPort(this._fd), address: '127.0.0.1', family: 'IPv4' } : null; }
  close(cb) { this._closing = true; if (this._fd >= 0) { os.setReadHandler(this._fd, null); os.close(this._fd); this._fd = -1; } for (const c of [...this._conns]) if (!c.busy) c.close(); cb?.(); return this; }
  closeAllConnections() { for (const c of [...this._conns]) c.close(); }
}
const http = { __esModule: true, createServer: (o, h) => new Server(typeof o === 'function' ? o : h), Server, STATUS_CODES: STATUS };

// ---------- module table ----------
const stub = (name) => new Proxy({ __esModule: true }, { get: (t, k) => (k in t ? t[k] : k === 'then' || typeof k === 'symbol' ? undefined : unsupported(`${name}.${String(k)}`)) });
const builtins = {
  fs, path: null, os: nodeOs, crypto, child_process, readline, vm, http, events: Object.assign(EventEmitter, { EventEmitter, default: EventEmitter }),
  worker_threads: { __esModule: true, isMainThread: true, parentPort: null, workerData: undefined, Worker: class { constructor() { throw mkUnsupported('worker_threads.Worker'); } } },
  sea: { __esModule: true, isSea: () => false, getAsset: unsupported('sea.getAsset') },
  tty: { __esModule: true, isatty: (fd) => os.isatty(fd) },
  url: { __esModule: true, URL, URLSearchParams, fileURLToPath: (u) => decodeURIComponent(new URL(String(u)).pathname), pathToFileURL: (p) => new URL('file://' + encodeURI(String(p).split(sep).join('/'))) },
  buffer: { __esModule: true, Buffer },
  util: { __esModule: true, inspect, format: (...a) => fmt(a).slice(0, -1), promisify: unsupported('util.promisify') },
};
for (const n of ['https', 'net', 'dns/promises', 'dns', 'zlib', 'module', 'sqlite', 'stream', 'assert', 'perf_hooks', 'async_hooks', 'inspector', 'v8', 'cluster']) builtins[n] = stub(n);
globalThis.__builtin = (name) => {
  const n = name.startsWith('node:') ? name.slice(5) : name;
  if (n === 'path') return builtins.path ??= __loadPath();
  if (Object.hasOwn(builtins, n)) return builtins[n];
  throw mkUnsupported(`module ${name}`);
};
