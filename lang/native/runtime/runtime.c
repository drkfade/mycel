#define _POSIX_C_SOURCE 200809L
#include "runtime.h"
#include <ctype.h>
#include <inttypes.h>
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int mx_argc = 0;
char** mx_argv = NULL;
MxTryFrame* mx_try_top = NULL;
MxCleanupNode* mx_cleanup_top = NULL;

void mx_panic(const char* fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  vfprintf(stderr, fmt, ap);
  va_end(ap);
  fputc('\n', stderr);
  exit(1);
}

void* mx_alloc(size_t size, uint16_t kind, uint32_t type_id, void (*drop)(void*)) {
  MxHdr* h = (MxHdr*)calloc(1, size);
  if (!h) mx_panic("out of memory");
  h->rc = 1;
  h->kind = kind;
  h->flags = 0;
  h->type_id = type_id;
  h->drop = drop;
  return h;
}

void mx_release_slow(MxHdr* h) {
  if (!h) return;
  if (h->drop) h->drop(h);
  free(h);
}

// ---- Unboxed arithmetic ----
int64_t mx_add(int64_t a, int64_t b) {
  int64_t r;
  if (__builtin_add_overflow(a, b, &r)) mx_panic("integer overflow: %lld + %lld does not fit in Int (64-bit)", (long long)a, (long long)b);
  return r;
}
int64_t mx_sub(int64_t a, int64_t b) {
  int64_t r;
  if (__builtin_sub_overflow(a, b, &r)) mx_panic("integer overflow: %lld - %lld does not fit in Int (64-bit)", (long long)a, (long long)b);
  return r;
}
int64_t mx_mul(int64_t a, int64_t b) {
  int64_t r;
  if (__builtin_mul_overflow(a, b, &r)) mx_panic("integer overflow: %lld * %lld does not fit in Int (64-bit)", (long long)a, (long long)b);
  return r;
}
int64_t mx_idiv(int64_t a, int64_t b) {
  if (b == 0) mx_panic("division by zero");
  if (a == INT64_MIN && b == -1) mx_panic("integer overflow: %lld // -1 does not fit in Int (64-bit)", (long long)a);
  int64_t q = a / b;
  if (a % b != 0 && ((a < 0) != (b < 0))) q -= 1;
  return q;
}
int64_t mx_imod(int64_t a, int64_t b) {
  if (b == 0) mx_panic("remainder by zero");
  if (a == INT64_MIN && b == -1) return 0;
  int64_t r = a % b;
  if (r != 0 && ((r < 0) != (b < 0))) r += b;
  return r;
}
int64_t mx_ipow(int64_t a, int64_t b) {
  if (b < 0) mx_panic("negative exponent in Int `**` (use Float for fractional results)");
  int64_t r = 1, base = a, e = b;
  while (e > 0) {
    if (e & 1) r = mx_mul(r, base);
    e >>= 1;
    if (e > 0) base = mx_mul(base, base);
  }
  return r;
}
int64_t mx_neg(int64_t a) {
  if (a == INT64_MIN) mx_panic("integer overflow: -(%lld) does not fit in Int (64-bit)", (long long)a);
  return -a;
}
int64_t mx_shl(int64_t a, int64_t b) {
  if (b < 0 || b > 63) mx_panic("shift amount %lld is out of range 0..63", (long long)b);
  return (int64_t)((uint64_t)a << b);
}
int64_t mx_shr(int64_t a, int64_t b) {
  if (b < 0) mx_panic("shift amount %lld is negative", (long long)b);
  if (b > 63) return a < 0 ? -1 : 0;
  return a >> b;
}
double mx_div(int64_t a, int64_t b) {
  if (b == 0) mx_panic("division by zero");
  return (double)a / (double)b;
}
double mx_fdiv(double a, double b) {
  if (b == 0.0) mx_panic("division by zero");
  return a / b;
}
double mx_fidiv(double a, double b) {
  if (b == 0.0) mx_panic("division by zero");
  return floor(a / b);
}
double mx_fmod(double a, double b) {
  if (b == 0.0) mx_panic("remainder by zero");
  double r = fmod(a, b);
  if (r != 0.0 && ((r < 0.0) != (b < 0.0))) r += b;
  return r;
}

// ---- Boxed Arithmetic ----
static double as_num(MxVal v) {
  if (v.kind == MX_INT) return (double)v.as.i;
  if (v.kind == MX_FLOAT) return v.as.f;
  mx_panic("expected number");
}
MxVal mx_val_add(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_add(a.as.i, b.as.i));
  if ((a.kind == MX_INT || a.kind == MX_FLOAT) && (b.kind == MX_INT || b.kind == MX_FLOAT))
    return mx_float(as_num(a) + as_num(b));
  if (a.kind == MX_STR && b.kind == MX_STR) return mx_str_concat(a, b);
  mx_panic("operator + is not defined for these operands");
}
MxVal mx_val_sub(MxVal a, MxVal b) {
  if (a.kind == MX_SET && b.kind == MX_SET) return mx_set_diff(a, b);
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_sub(a.as.i, b.as.i));
  return mx_float(as_num(a) - as_num(b));
}
MxVal mx_val_mul(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_mul(a.as.i, b.as.i));
  return mx_float(as_num(a) * as_num(b));
}
MxVal mx_val_div(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_float(mx_div(a.as.i, b.as.i));
  return mx_float(mx_fdiv(as_num(a), as_num(b)));
}
MxVal mx_val_pct_of(MxVal a, MxVal b) {
  double bd = as_num(b);
  if (bd == 0.0) mx_panic("division by zero in *%%");
  return mx_float((as_num(a) / bd) * 100.0);
}
MxVal mx_val_idiv(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_idiv(a.as.i, b.as.i));
  return mx_float(mx_fidiv(as_num(a), as_num(b)));
}
MxVal mx_val_mod(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_imod(a.as.i, b.as.i));
  return mx_float(mx_fmod(as_num(a), as_num(b)));
}
MxVal mx_val_pow(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return mx_int(mx_ipow(a.as.i, b.as.i));
  return mx_float(pow(as_num(a), as_num(b)));
}
MxVal mx_val_neg(MxVal a) {
  if (a.kind == MX_INT) return mx_int(mx_neg(a.as.i));
  if (a.kind == MX_FLOAT) return mx_float(-a.as.f);
  mx_panic("unary - is not defined");
}

// ---- Strings ----
static void str_drop(void* p) {
  MxStr* s = (MxStr*)p;
  free(s->data);
}

MxVal mx_str_new(const char* s, size_t len) {
  MxStr* obj = (MxStr*)mx_alloc(sizeof(MxStr), MX_STR, 0, str_drop);
  obj->len = len;
  obj->cp_len = SIZE_MAX;
  obj->data = (char*)malloc(len + 1);
  if (!obj->data) mx_panic("out of memory");
  if (len > 0 && s) memcpy(obj->data, s, len);
  obj->data[len] = '\0';
  return mx_ptr(MX_STR, obj);
}

MxVal mx_str_lit(const char* s, size_t len) {
  return mx_str_new(s, len);
}

MxVal mx_str_concat(MxVal a, MxVal b) {
  if (a.kind != MX_STR || b.kind != MX_STR) mx_panic("expected String");
  MxStr* sa = (MxStr*)a.as.ptr;
  MxStr* sb = (MxStr*)b.as.ptr;
  MxStr* obj = (MxStr*)mx_alloc(sizeof(MxStr), MX_STR, 0, str_drop);
  obj->len = sa->len + sb->len;
  obj->cp_len = (sa->cp_len != SIZE_MAX && sb->cp_len != SIZE_MAX) ? sa->cp_len + sb->cp_len : SIZE_MAX;
  obj->data = (char*)malloc(obj->len + 1);
  if (!obj->data) mx_panic("out of memory");
  if (sa->len) memcpy(obj->data, sa->data, sa->len);
  if (sb->len) memcpy(obj->data + sa->len, sb->data, sb->len);
  obj->data[obj->len] = '\0';
  return mx_ptr(MX_STR, obj);
}

static size_t utf8_next(const char* s, size_t len, size_t pos, uint32_t* cp_out) {
  uint8_t c = (uint8_t)s[pos];
  if (c < 0x80) { if (cp_out) *cp_out = c; return pos + 1; }
  if ((c & 0xE0) == 0xC0 && pos + 1 < len) {
    if (cp_out) *cp_out = ((c & 0x1F) << 6) | (s[pos + 1] & 0x3F);
    return pos + 2;
  }
  if ((c & 0xF0) == 0xE0 && pos + 2 < len) {
    if (cp_out) *cp_out = ((c & 0x0F) << 12) | ((s[pos + 1] & 0x3F) << 6) | (s[pos + 2] & 0x3F);
    return pos + 3;
  }
  if ((c & 0xF8) == 0xF0 && pos + 3 < len) {
    if (cp_out) *cp_out = ((c & 0x07) << 18) | ((s[pos + 1] & 0x3F) << 12) | ((s[pos + 2] & 0x3F) << 6) | (s[pos + 3] & 0x3F);
    return pos + 4;
  }
  if (cp_out) *cp_out = c;
  return pos + 1;
}

static size_t utf8_encode(uint32_t cp, char out[4]) {
  if (cp < 0x80) { out[0] = (char)cp; return 1; }
  if (cp < 0x800) { out[0] = (char)(0xC0 | (cp >> 6)); out[1] = (char)(0x80 | (cp & 0x3F)); return 2; }
  if (cp < 0x10000) { out[0] = (char)(0xE0 | (cp >> 12)); out[1] = (char)(0x80 | ((cp >> 6) & 0x3F)); out[2] = (char)(0x80 | (cp & 0x3F)); return 3; }
  out[0] = (char)(0xF0 | (cp >> 18)); out[1] = (char)(0x80 | ((cp >> 12) & 0x3F)); out[2] = (char)(0x80 | ((cp >> 6) & 0x3F)); out[3] = (char)(0x80 | (cp & 0x3F)); return 4;
}

size_t mx_str_cplen(MxStr* s) {
  if (s->cp_len != SIZE_MAX) return s->cp_len;
  size_t cnt = 0, pos = 0;
  while (pos < s->len) { pos = utf8_next(s->data, s->len, pos, NULL); cnt++; }
  s->cp_len = cnt;
  return cnt;
}

static size_t utf8_offset(MxStr* s, size_t cp_idx) {
  size_t cnt = 0, pos = 0;
  while (pos < s->len && cnt < cp_idx) { pos = utf8_next(s->data, s->len, pos, NULL); cnt++; }
  return pos;
}

MxVal mx_str_index(MxVal sv, int64_t idx) {
  MxStr* s = (MxStr*)sv.as.ptr;
  size_t n = mx_str_cplen(s);
  int64_t i = idx;
  if (i < 0) i += (int64_t)n;
  if (i < 0 || (size_t)i >= n) mx_panic("index %lld is out of range for a collection of length %zu", (long long)idx, n);
  size_t b0 = utf8_offset(s, (size_t)i);
  size_t b1 = utf8_next(s->data, s->len, b0, NULL);
  return mx_str_new(s->data + b0, b1 - b0);
}

MxVal mx_str_slice(MxVal sv, MxVal rv) {
  MxStr* s = (MxStr*)sv.as.ptr;
  MxRange* r = (MxRange*)rv.as.ptr;
  size_t n = mx_str_cplen(s);
  int64_t lo = !r->has_lo ? 0 : (r->lo < 0 ? r->lo + (int64_t)n : r->lo);
  int64_t hi = !r->has_hi ? (int64_t)n : (r->hi < 0 ? r->hi + (int64_t)n : r->hi) + (r->inc ? 1 : 0);
  if (lo < 0 || hi > (int64_t)n || lo > hi) {
    MxVal rs = mx_display(rv, false);
    const char* rtxt = ((MxStr*)rs.as.ptr)->data;
    mx_panic("slice %s is out of range for length %zu", rtxt, n);
  }
  size_t b0 = utf8_offset(s, (size_t)lo);
  size_t b1 = utf8_offset(s, (size_t)hi);
  return mx_str_new(s->data + b0, b1 - b0);
}

// ---- StringBuilder helper ----
typedef struct StrBuf {
  char* buf;
  size_t len;
  size_t cap;
} StrBuf;

static void sb_init(StrBuf* sb) { sb->len = 0; sb->cap = 64; sb->buf = (char*)malloc(sb->cap); if (!sb->buf) mx_panic("out of memory"); }
static void sb_add(StrBuf* sb, const char* s, size_t n) {
  if (sb->len + n + 1 > sb->cap) {
    while (sb->len + n + 1 > sb->cap) sb->cap *= 2;
    sb->buf = (char*)realloc(sb->buf, sb->cap);
    if (!sb->buf) mx_panic("out of memory");
  }
  if (n) memcpy(sb->buf + sb->len, s, n);
  sb->len += n;
  sb->buf[sb->len] = '\0';
}
static void sb_cstr(StrBuf* sb, const char* s) { sb_add(sb, s, strlen(s)); }
static void sb_char(StrBuf* sb, char c) { sb_add(sb, &c, 1); }
static MxVal sb_finish(StrBuf* sb) {
  MxVal v = mx_str_new(sb->buf, sb->len);
  free(sb->buf);
  return v;
}

static void sb_append_fstr(StrBuf* sb, double x) {
  if (isnan(x)) { sb_cstr(sb, "nan"); return; }
  if (isinf(x)) { sb_cstr(sb, x < 0 ? "-inf" : "inf"); return; }
  char tmp[64];
  if (x == floor(x) && fabs(x) < 1e15) {
    if (x == 0.0) x = 0.0;
    snprintf(tmp, sizeof(tmp), "%.1f", x);
  } else {
    snprintf(tmp, sizeof(tmp), "%.15g", x);
  }
  sb_cstr(sb, tmp);
}

static void sb_append_quoted(StrBuf* sb, const char* s, size_t len) {
  sb_char(sb, '"');
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)s[i];
    if (c == '"') sb_cstr(sb, "\\\"");
    else if (c == '\\') sb_cstr(sb, "\\\\");
    else if (c == '\n') sb_cstr(sb, "\\n");
    else if (c == '\r') sb_cstr(sb, "\\r");
    else if (c == '\t') sb_cstr(sb, "\\t");
    else if (c < 0x20) { char buf[8]; snprintf(buf, sizeof(buf), "\\u%04x", c); sb_cstr(sb, buf); }
    else sb_char(sb, (char)c);
  }
  sb_char(sb, '"');
}

static void display_into(StrBuf* sb, MxVal v, bool quote, int depth) {
  if (depth > 20) { sb_cstr(sb, "..."); return; }
  switch (v.kind) {
    case MX_NIL: sb_cstr(sb, "nil"); return;
    case MX_INT: { char b[32]; snprintf(b, sizeof(b), "%" PRId64, v.as.i); sb_cstr(sb, b); return; }
    case MX_FLOAT: sb_append_fstr(sb, v.as.f); return;
    case MX_BOOL: sb_cstr(sb, v.as.b ? "true" : "false"); return;
    case MX_CHAR: { char b[4]; size_t n = utf8_encode(v.as.c, b); sb_add(sb, b, n); return; }
    case MX_FN: sb_cstr(sb, "<fn>"); return;
    case MX_STR: {
      MxStr* s = (MxStr*)v.as.ptr;
      if (quote) sb_append_quoted(sb, s->data, s->len);
      else sb_add(sb, s->data, s->len);
      return;
    }
    case MX_ARR: {
      MxArr* a = (MxArr*)v.as.ptr;
      sb_char(sb, '[');
      for (size_t i = 0; i < a->len; i++) {
        if (i) sb_cstr(sb, ", ");
        display_into(sb, a->items[i], true, depth + 1);
      }
      sb_char(sb, ']');
      return;
    }
    case MX_TUPLE: {
      MxTuple* t = (MxTuple*)v.as.ptr;
      sb_char(sb, '(');
      for (size_t i = 0; i < t->len; i++) {
        if (i) sb_cstr(sb, ", ");
        display_into(sb, t->items[i], true, depth + 1);
      }
      sb_char(sb, ')');
      return;
    }
    case MX_MAP: {
      MxMap* m = (MxMap*)v.as.ptr;
      sb_char(sb, '{');
      bool first = true;
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (!m->slots[idx].occupied || m->slots[idx].deleted) continue;
        if (!first) sb_cstr(sb, ", ");
        first = false;
        display_into(sb, m->slots[idx].key, true, depth + 1);
        sb_cstr(sb, ": ");
        display_into(sb, m->slots[idx].val, true, depth + 1);
      }
      sb_char(sb, '}');
      return;
    }
    case MX_SET: {
      MxSet* st = (MxSet*)v.as.ptr;
      MxMap* m = (MxMap*)st->map.as.ptr;
      sb_cstr(sb, "#[");
      bool first = true;
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (!m->slots[idx].occupied || m->slots[idx].deleted) continue;
        if (!first) sb_cstr(sb, ", ");
        first = false;
        display_into(sb, m->slots[idx].key, true, depth + 1);
      }
      sb_char(sb, ']');
      return;
    }
    case MX_RANGE: {
      MxRange* r = (MxRange*)v.as.ptr;
      if (r->has_lo) { char b[32]; snprintf(b, sizeof(b), "%" PRId64, r->lo); sb_cstr(sb, b); }
      sb_cstr(sb, "..");
      if (r->has_hi) { char b[32]; snprintf(b, sizeof(b), "%" PRId64, r->hi); sb_cstr(sb, b); }
      return;
    }
    case MX_ENUM: {
      MxEnum* e = (MxEnum*)v.as.ptr;
      sb_cstr(sb, e->tag_name);
      if (e->argc > 0) {
        sb_char(sb, '(');
        for (int32_t i = 0; i < e->argc; i++) {
          if (i) sb_cstr(sb, ", ");
          if (e->field_names && e->field_names[i]) {
            sb_cstr(sb, e->field_names[i]);
            sb_cstr(sb, ": ");
          }
          display_into(sb, e->args[i], true, depth + 1);
        }
        sb_char(sb, ')');
      }
      return;
    }
    case MX_OBJ: {
      MxObj* o = (MxObj*)v.as.ptr;
      if (o->vt->has_toString && o->vt->dispatch) {
        MxVal ts = o->vt->dispatch(v, "toString", 0, NULL);
        if (ts.kind == MX_STR) {
          MxStr* ss = (MxStr*)ts.as.ptr;
          sb_add(sb, ss->data, ss->len);
          mx_release(ts);
          return;
        }
        mx_release(ts);
      }
      sb_cstr(sb, o->vt->name);
      sb_char(sb, '(');
      for (size_t i = 0; i < o->vt->field_count; i++) {
        if (i) sb_cstr(sb, ", ");
        sb_cstr(sb, o->vt->field_names[i]);
        sb_cstr(sb, ": ");
        display_into(sb, o->fields[i], true, depth + 1);
      }
      sb_char(sb, ')');
      return;
    }
    default: sb_cstr(sb, "<value>"); return;
  }
}

MxVal mx_display(MxVal v, bool quote) {
  StrBuf sb;
  sb_init(&sb);
  display_into(&sb, v, quote, 0);
  return sb_finish(&sb);
}

MxVal mx_fmt_spec(MxVal v, const char* spec, bool debug) {
  if (!spec || !spec[0]) return mx_display(v, debug);
  // Parse [[fill]align][sign][#][0][width][,][.precision][type]
  const char* p = spec;
  char fill = 0, align = 0, sign = 0, group = 0, type = 0;
  bool alt = false, zero = false;
  int width = 0, prec = -1;
  size_t slen = strlen(p);
  if (slen >= 2 && (p[1] == '<' || p[1] == '>' || p[1] == '^' || p[1] == '=')) { fill = p[0]; align = p[1]; p += 2; }
  else if (*p == '<' || *p == '>' || *p == '^' || *p == '=') { align = *p++; }
  if (*p == '+' || *p == '-' || *p == ' ') sign = *p++;
  if (*p == '#') { alt = true; p++; }
  if (*p == '0') { zero = true; p++; }
  while (*p >= '0' && *p <= '9') { width = width * 10 + (*p - '0'); p++; }
  if (*p == ',' || *p == '_') group = *p++;
  if (*p == '.') { p++; prec = 0; while (*p >= '0' && *p <= '9') { prec = prec * 10 + (*p - '0'); p++; } }
  if (*p) type = *p++;

  bool is_num = (v.kind == MX_INT || v.kind == MX_FLOAT);
  if (!is_num && type && type != 's') {
    MxVal d = mx_display(v, true);
    mx_panic("format type `%c` needs a number, got %s", type, ((MxStr*)d.as.ptr)->data);
  }
  StrBuf body; sb_init(&body);
  if (is_num) {
    bool neg = (v.kind == MX_INT) ? (v.as.i < 0) : (v.as.f < 0 || signbit(v.as.f));
    double dval = (v.kind == MX_INT) ? (double)(v.as.i < 0 ? -v.as.i : v.as.i) : fabs(v.as.f);
    uint64_t uval = (v.kind == MX_INT) ? (uint64_t)(v.as.i < 0 ? -(uint64_t)v.as.i : (uint64_t)v.as.i) : (uint64_t)dval;
    if (!type) type = (v.kind == MX_INT) ? 'd' : (prec >= 0 ? 'g' : 0);
    char num[128]; num[0] = '\0';
    if (type == 'd' || type == 'n') {
      if (v.kind == MX_INT) snprintf(num, sizeof(num), "%" PRIu64, uval);
      else snprintf(num, sizeof(num), "%.0f", dval);
    } else if (type == 'b') {
      char tmp[70]; int ti = 0; uint64_t x = uval;
      if (x == 0) tmp[ti++] = '0';
      while (x > 0) { tmp[ti++] = (char)('0' + (x & 1)); x >>= 1; }
      int pos = 0; if (alt) { num[pos++] = '0'; num[pos++] = 'b'; }
      for (int j = ti - 1; j >= 0; j--) num[pos++] = tmp[j];
      num[pos] = '\0';
    } else if (type == 'o') {
      snprintf(num, sizeof(num), alt ? "0o%" PRIo64 : "%" PRIo64, uval);
    } else if (type == 'x') {
      snprintf(num, sizeof(num), alt ? "0x%" PRIx64 : "%" PRIx64, uval);
    } else if (type == 'X') {
      snprintf(num, sizeof(num), alt ? "0X%" PRIX64 : "%" PRIX64, uval);
    } else if (type == 'c') {
      char ch[4]; size_t cn = utf8_encode((uint32_t)uval, ch); memcpy(num, ch, cn); num[cn] = '\0';
    } else if (type == 'f' || type == 'F') {
      snprintf(num, sizeof(num), "%.*f", prec >= 0 ? prec : 6, dval);
    } else if (type == 'e' || type == 'E') {
      snprintf(num, sizeof(num), type == 'E' ? "%.*E" : "%.*e", prec >= 0 ? prec : 6, dval);
    } else if (type == '%') {
      snprintf(num, sizeof(num), "%.*f%%", prec >= 0 ? prec : 6, dval * 100.0);
    } else if (type == 'g' || type == 'G') {
      snprintf(num, sizeof(num), type == 'G' ? "%.*G" : "%.*g", prec > 0 ? prec : 6, dval);
    } else {
      StrBuf tb; sb_init(&tb);
      if (v.kind == MX_FLOAT) { if (prec >= 0) { snprintf(num, sizeof(num), "%.*f", prec, dval); sb_cstr(&tb, num); } else sb_append_fstr(&tb, dval); }
      else { snprintf(num, sizeof(num), "%" PRIu64, uval); sb_cstr(&tb, num); }
      snprintf(num, sizeof(num), "%s", tb.buf);
      free(tb.buf);
    }
    // Grouping
    StrBuf gbuf; sb_init(&gbuf);
    if (group && type != 'b' && type != 'c' && type != 'o' && type != 'x' && type != 'X') {
      const char* dot = strchr(num, '.');
      size_t ilen = dot ? (size_t)(dot - num) : strlen(num);
      for (size_t i = 0; i < ilen; i++) {
        if (i > 0 && (ilen - i) % 3 == 0) sb_char(&gbuf, group);
        sb_char(&gbuf, num[i]);
      }
      if (dot) sb_cstr(&gbuf, dot);
    } else {
      sb_cstr(&gbuf, num);
    }
    const char* sg = neg ? "-" : (sign == '+' ? "+" : (sign == ' ' ? " " : ""));
    if (zero && !align) { fill = '0'; align = '='; }
    if (align == '=') {
      sb_cstr(&body, sg);
      int pad = width - (int)strlen(sg) - (int)gbuf.len;
      for (int i = 0; i < pad; i++) sb_char(&body, fill ? fill : ' ');
      sb_cstr(&body, gbuf.buf);
      free(gbuf.buf);
      return sb_finish(&body);
    }
    sb_cstr(&body, sg);
    sb_cstr(&body, gbuf.buf);
    free(gbuf.buf);
    if (!align) align = '>';
  } else {
    MxVal d = mx_display(v, false);
    MxStr* ds = (MxStr*)d.as.ptr;
    if (prec >= 0) {
      size_t off = utf8_offset(ds, (size_t)prec);
      sb_add(&body, ds->data, off);
    } else {
      sb_add(&body, ds->data, ds->len);
    }
    mx_release(d);
    if (!align) align = '<';
  }
  MxStr tmp_s = { .len = body.len, .cp_len = SIZE_MAX, .data = body.buf };
  size_t cplen = mx_str_cplen(&tmp_s);
  if ((int)cplen >= width) return sb_finish(&body);
  int pad = width - (int)cplen;
  char f = fill ? fill : ' ';
  StrBuf out; sb_init(&out);
  if (align == '<') { sb_add(&out, body.buf, body.len); for (int i = 0; i < pad; i++) sb_char(&out, f); }
  else if (align == '>') { for (int i = 0; i < pad; i++) sb_char(&out, f); sb_add(&out, body.buf, body.len); }
  else { int l = pad / 2, r = pad - l; for (int i = 0; i < l; i++) sb_char(&out, f); sb_add(&out, body.buf, body.len); for (int i = 0; i < r; i++) sb_char(&out, f); }
  free(body.buf);
  return sb_finish(&out);
}

void mx_print(MxVal v) {
  MxVal s = mx_display(v, false);
  MxStr* st = (MxStr*)s.as.ptr;
  fwrite(st->data, 1, st->len, stdout);
  putchar('\n');
  mx_release(s);
}
void mx_write(MxVal v) {
  MxVal s = mx_display(v, false);
  MxStr* st = (MxStr*)s.as.ptr;
  fwrite(st->data, 1, st->len, stdout);
  mx_release(s);
}
void mx_print_int(int64_t a) { printf("%" PRId64 "\n", a); }
void mx_print_float(double a) { StrBuf sb; sb_init(&sb); sb_append_fstr(&sb, a); puts(sb.buf); free(sb.buf); }
void mx_print_bool(bool a) { puts(a ? "true" : "false"); }

MxVal mx_input(MxVal prompt) {
  if (prompt.kind == MX_STR) {
    MxStr* p = (MxStr*)prompt.as.ptr;
    fwrite(p->data, 1, p->len, stdout);
    fflush(stdout);
  }
  char* line = NULL;
  size_t cap = 0;
  ssize_t n = getline(&line, &cap, stdin);
  if (n < 0) { free(line); return mx_str_new("", 0); }
  while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r')) n--;
  MxVal r = mx_str_new(line, (size_t)n);
  free(line);
  return r;
}

// ---- Equality, Ordering, Hashing ----
bool mx_eq(MxVal a, MxVal b) {
  if (a.kind == b.kind) {
    switch (a.kind) {
      case MX_NIL: return true;
      case MX_INT: return a.as.i == b.as.i;
      case MX_FLOAT: return a.as.f == b.as.f;
      case MX_BOOL: return a.as.b == b.as.b;
      case MX_CHAR: return a.as.c == b.as.c;
      case MX_STR: {
        MxStr* sa = (MxStr*)a.as.ptr;
        MxStr* sb = (MxStr*)b.as.ptr;
        return sa->len == sb->len && (sa->len == 0 || memcmp(sa->data, sb->data, sa->len) == 0);
      }
      case MX_ARR: {
        MxArr* aa = (MxArr*)a.as.ptr;
        MxArr* ab = (MxArr*)b.as.ptr;
        if (aa->len != ab->len) return false;
        for (size_t i = 0; i < aa->len; i++) if (!mx_eq(aa->items[i], ab->items[i])) return false;
        return true;
      }
      case MX_TUPLE: {
        MxTuple* ta = (MxTuple*)a.as.ptr;
        MxTuple* tb = (MxTuple*)b.as.ptr;
        if (ta->len != tb->len) return false;
        for (size_t i = 0; i < ta->len; i++) if (!mx_eq(ta->items[i], tb->items[i])) return false;
        return true;
      }
      case MX_MAP: {
        MxMap* ma = (MxMap*)a.as.ptr;
        MxMap* mb = (MxMap*)b.as.ptr;
        if (ma->len != mb->len) return false;
        for (size_t i = 0; i < ma->order_len; i++) {
          size_t idx = ma->order[i];
          if (!ma->slots[idx].occupied || ma->slots[idx].deleted) continue;
          if (!mx_map_has(b, ma->slots[idx].key)) return false;
          MxVal bv = mx_map_get(b, ma->slots[idx].key);
          bool eq = mx_eq(ma->slots[idx].val, bv);
          mx_release(bv);
          if (!eq) return false;
        }
        return true;
      }
      case MX_SET: {
        MxSet* sa = (MxSet*)a.as.ptr;
        MxSet* sb = (MxSet*)b.as.ptr;
        MxMap* ma = (MxMap*)sa->map.as.ptr;
        MxMap* mb = (MxMap*)sb->map.as.ptr;
        if (ma->len != mb->len) return false;
        for (size_t i = 0; i < ma->order_len; i++) {
          size_t idx = ma->order[i];
          if (!ma->slots[idx].occupied || ma->slots[idx].deleted) continue;
          if (!mx_set_has(b, ma->slots[idx].key)) return false;
        }
        return true;
      }
      case MX_RANGE: {
        MxRange* ra = (MxRange*)a.as.ptr;
        MxRange* rb = (MxRange*)b.as.ptr;
        return ra->has_lo == rb->has_lo && ra->lo == rb->lo && ra->has_hi == rb->has_hi && ra->hi == rb->hi && ra->inc == rb->inc;
      }
      case MX_ENUM: {
        MxEnum* ea = (MxEnum*)a.as.ptr;
        MxEnum* eb = (MxEnum*)b.as.ptr;
        if (ea->hdr.type_id != eb->hdr.type_id || ea->tag != eb->tag || ea->argc != eb->argc) return false;
        for (int32_t i = 0; i < ea->argc; i++) if (!mx_eq(ea->args[i], eb->args[i])) return false;
        return true;
      }
      case MX_OBJ: {
        if (a.as.ptr == b.as.ptr) return true;
        MxObj* oa = (MxObj*)a.as.ptr;
        MxObj* ob = (MxObj*)b.as.ptr;
        if (oa->vt != ob->vt) return false;
        if (strcmp(oa->vt->kind, "struct") == 0) {
          for (size_t i = 0; i < oa->vt->field_count; i++) if (!mx_eq(oa->fields[i], ob->fields[i])) return false;
          return true;
        }
        return false;
      }
      default: return a.as.ptr == b.as.ptr;
    }
  }
  if (a.kind == MX_INT && b.kind == MX_FLOAT) return (double)a.as.i == b.as.f;
  if (a.kind == MX_FLOAT && b.kind == MX_INT) return a.as.f == (double)b.as.i;
  return false;
}

int mx_cmp(MxVal a, MxVal b) {
  if (a.kind == MX_INT && b.kind == MX_INT) return a.as.i < b.as.i ? -1 : (a.as.i > b.as.i ? 1 : 0);
  if ((a.kind == MX_INT || a.kind == MX_FLOAT) && (b.kind == MX_INT || b.kind == MX_FLOAT)) {
    double da = as_num(a), db = as_num(b);
    return da < db ? -1 : (da > db ? 1 : 0);
  }
  if (a.kind == MX_STR && b.kind == MX_STR) {
    MxStr* sa = (MxStr*)a.as.ptr;
    MxStr* sb = (MxStr*)b.as.ptr;
    size_t ml = sa->len < sb->len ? sa->len : sb->len;
    int c = memcmp(sa->data, sb->data, ml);
    if (c != 0) return c < 0 ? -1 : 1;
    return sa->len < sb->len ? -1 : (sa->len > sb->len ? 1 : 0);
  }
  if (a.kind == MX_CHAR && b.kind == MX_CHAR) return a.as.c < b.as.c ? -1 : (a.as.c > b.as.c ? 1 : 0);
  if (a.kind == MX_BOOL && b.kind == MX_BOOL) return (int)a.as.b - (int)b.as.b;
  if (a.kind == MX_TUPLE && b.kind == MX_TUPLE) {
    MxTuple* ta = (MxTuple*)a.as.ptr;
    MxTuple* tb = (MxTuple*)b.as.ptr;
    size_t ml = ta->len < tb->len ? ta->len : tb->len;
    for (size_t i = 0; i < ml; i++) { int c = mx_cmp(ta->items[i], tb->items[i]); if (c != 0) return c; }
    return ta->len < tb->len ? -1 : (ta->len > tb->len ? 1 : 0);
  }
  mx_panic("cannot order values of these types");
}

uint64_t mx_hash(MxVal v) {
  uint64_t h = 14695981039346656037ULL;
  switch (v.kind) {
    case MX_NIL: return 0x9e3779b97f4a7c15ULL;
    case MX_INT: return (uint64_t)v.as.i * 11400714819323198485ULL;
    case MX_FLOAT: { uint64_t u = 0; memcpy(&u, &v.as.f, sizeof(u)); return u * 11400714819323198485ULL; }
    case MX_BOOL: return v.as.b ? 0x517cc1b727220a95ULL : 0x2545f4914f6cdd1dULL;
    case MX_CHAR: return (uint64_t)v.as.c * 11400714819323198485ULL;
    case MX_STR: {
      MxStr* s = (MxStr*)v.as.ptr;
      for (size_t i = 0; i < s->len; i++) { h ^= (uint8_t)s->data[i]; h *= 1099511628211ULL; }
      return h;
    }
    case MX_TUPLE: {
      MxTuple* t = (MxTuple*)v.as.ptr;
      for (size_t i = 0; i < t->len; i++) { h ^= mx_hash(t->items[i]) + 0x9e3779b9 + (h << 6) + (h >> 2); }
      return h;
    }
    default: return (uint64_t)(uintptr_t)v.as.ptr;
  }
}

// ---- Cells ----
static void cell_drop(void* p) { mx_release(((MxCell*)p)->val); }
MxVal mx_cell_new(MxVal init) {
  MxCell* c = (MxCell*)mx_alloc(sizeof(MxCell), MX_CELL, 0, cell_drop);
  c->val = init;
  return mx_ptr(MX_CELL, c);
}
MxVal mx_cell_get(MxVal cell) { return mx_retain(((MxCell*)cell.as.ptr)->val); }
void mx_cell_set(MxVal cell, MxVal val) {
  MxCell* c = (MxCell*)cell.as.ptr;
  mx_release(c->val);
  c->val = val;
}

// ---- Arrays ----
static void arr_drop(void* p) {
  MxArr* a = (MxArr*)p;
  for (size_t i = 0; i < a->len; i++) mx_release(a->items[i]);
  free(a->items);
}
MxVal mx_arr_new(size_t cap) {
  MxArr* a = (MxArr*)mx_alloc(sizeof(MxArr), MX_ARR, 0, arr_drop);
  a->len = 0;
  a->cap = cap < 4 ? 4 : cap;
  a->items = (MxVal*)calloc(a->cap, sizeof(MxVal));
  if (!a->items) mx_panic("out of memory");
  return mx_ptr(MX_ARR, a);
}
MxVal mx_arr_from(size_t n, ...) {
  MxVal av = mx_arr_new(n);
  MxArr* a = (MxArr*)av.as.ptr;
  va_list ap; va_start(ap, n);
  for (size_t i = 0; i < n; i++) a->items[i] = va_arg(ap, MxVal);
  va_end(ap);
  a->len = n;
  return av;
}
void mx_arr_push(MxVal arr, MxVal item) {
  MxArr* a = (MxArr*)arr.as.ptr;
  if (a->len == a->cap) {
    a->cap *= 2;
    a->items = (MxVal*)realloc(a->items, a->cap * sizeof(MxVal));
    if (!a->items) mx_panic("out of memory");
  }
  a->items[a->len++] = item;
}
MxVal mx_arr_pop(MxVal arr) {
  MxArr* a = (MxArr*)arr.as.ptr;
  if (a->len == 0) mx_panic("cannot pop from an empty Array");
  return a->items[--a->len];
}
MxVal mx_arr_get(MxVal arr, int64_t idx) {
  MxArr* a = (MxArr*)arr.as.ptr;
  int64_t i = idx;
  if (i < 0) i += (int64_t)a->len;
  if (i < 0 || (size_t)i >= a->len) mx_panic("index %lld is out of range for a collection of length %zu", (long long)idx, a->len);
  return mx_retain(a->items[i]);
}
void mx_arr_set(MxVal arr, int64_t idx, MxVal val) {
  MxArr* a = (MxArr*)arr.as.ptr;
  int64_t i = idx;
  if (i < 0) i += (int64_t)a->len;
  if (i < 0 || (size_t)i >= a->len) mx_panic("index %lld is out of range for a collection of length %zu", (long long)idx, a->len);
  mx_release(a->items[i]);
  a->items[i] = val;
}
MxVal mx_arr_slice(MxVal arr, MxVal rv) {
  MxArr* a = (MxArr*)arr.as.ptr;
  MxRange* r = (MxRange*)rv.as.ptr;
  int64_t n = (int64_t)a->len;
  int64_t lo = !r->has_lo ? 0 : (r->lo < 0 ? r->lo + n : r->lo);
  int64_t hi = !r->has_hi ? n : (r->hi < 0 ? r->hi + n : r->hi) + (r->inc ? 1 : 0);
  if (lo < 0 || hi > n || lo > hi) {
    MxVal rs = mx_display(rv, false);
    mx_panic("slice %s is out of range for length %zu", ((MxStr*)rs.as.ptr)->data, a->len);
  }
  MxVal out = mx_arr_new((size_t)(hi - lo));
  for (int64_t i = lo; i < hi; i++) mx_arr_push(out, mx_retain(a->items[i]));
  return out;
}

int64_t mx_len(MxVal v) {
  switch (v.kind) {
    case MX_STR: return (int64_t)mx_str_cplen((MxStr*)v.as.ptr);
    case MX_ARR: return (int64_t)((MxArr*)v.as.ptr)->len;
    case MX_MAP: return (int64_t)((MxMap*)v.as.ptr)->len;
    case MX_SET: return (int64_t)((MxMap*)((MxSet*)v.as.ptr)->map.as.ptr)->len;
    case MX_TUPLE: return (int64_t)((MxTuple*)v.as.ptr)->len;
    case MX_RANGE: {
      MxRange* r = (MxRange*)v.as.ptr;
      if (!r->has_lo || !r->has_hi) mx_panic("open-ended range has no length");
      int64_t n = r->hi - r->lo + (r->inc ? 1 : 0);
      return n > 0 ? n : 0;
    }
    default: mx_panic("len() is not supported on this value");
  }
}

// ---- Tuples ----
static void tuple_drop(void* p) {
  MxTuple* t = (MxTuple*)p;
  for (size_t i = 0; i < t->len; i++) mx_release(t->items[i]);
}
MxVal mx_tuple_new(size_t n, ...) {
  MxTuple* t = (MxTuple*)mx_alloc(sizeof(MxTuple) + n * sizeof(MxVal), MX_TUPLE, 0, tuple_drop);
  t->len = n;
  va_list ap; va_start(ap, n);
  for (size_t i = 0; i < n; i++) t->items[i] = va_arg(ap, MxVal);
  va_end(ap);
  return mx_ptr(MX_TUPLE, t);
}
MxVal mx_tuple_get(MxVal tv, size_t idx) {
  MxTuple* t = (MxTuple*)tv.as.ptr;
  if (idx >= t->len) mx_panic("tuple index %zu out of range", idx);
  return mx_retain(t->items[idx]);
}

// ---- Ranges ----
MxVal mx_range_new(bool has_lo, int64_t lo, bool has_hi, int64_t hi, bool inc) {
  MxRange* r = (MxRange*)mx_alloc(sizeof(MxRange), MX_RANGE, 0, NULL);
  r->has_lo = has_lo; r->lo = lo; r->has_hi = has_hi; r->hi = hi; r->inc = inc;
  return mx_ptr(MX_RANGE, r);
}

// ---- Maps ----
static void map_drop(void* p) {
  MxMap* m = (MxMap*)p;
  for (size_t i = 0; i < m->cap; i++) {
    if (m->slots[i].occupied && !m->slots[i].deleted) {
      mx_release(m->slots[i].key);
      mx_release(m->slots[i].val);
    }
  }
  free(m->slots);
  free(m->order);
}

static void map_rehash(MxMap* m, size_t new_cap) {
  MxMapEntry* old_slots = m->slots;
  size_t* old_order = m->order;
  size_t old_order_len = m->order_len;
  m->cap = new_cap;
  m->slots = (MxMapEntry*)calloc(new_cap, sizeof(MxMapEntry));
  m->order_cap = new_cap;
  m->order = (size_t*)malloc(new_cap * sizeof(size_t));
  m->order_len = 0;
  m->len = 0;
  if (!m->slots || !m->order) mx_panic("out of memory");
  size_t mask = new_cap - 1;
  for (size_t oi = 0; oi < old_order_len; oi++) {
    size_t old_idx = old_order[oi];
    if (!old_slots[old_idx].occupied || old_slots[old_idx].deleted) continue;
    uint64_t h = old_slots[old_idx].hash;
    size_t idx = (size_t)(h & mask);
    while (m->slots[idx].occupied) idx = (idx + 1) & mask;
    m->slots[idx] = old_slots[old_idx];
    m->order[m->order_len++] = idx;
    m->len++;
  }
  free(old_slots);
  free(old_order);
}

MxVal mx_map_new(void) {
  MxMap* m = (MxMap*)mx_alloc(sizeof(MxMap), MX_MAP, 0, map_drop);
  m->cap = 16;
  m->slots = (MxMapEntry*)calloc(m->cap, sizeof(MxMapEntry));
  m->order_cap = 16;
  m->order = (size_t*)malloc(m->order_cap * sizeof(size_t));
  if (!m->slots || !m->order) mx_panic("out of memory");
  return mx_ptr(MX_MAP, m);
}

MxVal mx_map_from(size_t n, ...) {
  MxVal mv = mx_map_new();
  va_list ap; va_start(ap, n);
  for (size_t i = 0; i < n; i++) {
    MxVal k = va_arg(ap, MxVal);
    MxVal v = va_arg(ap, MxVal);
    mx_map_set(mv, k, v);
    mx_release(k);
    mx_release(v);
  }
  va_end(ap);
  return mv;
}

static ssize_t map_find(MxMap* m, MxVal key, uint64_t h, size_t* first_tomb) {
  size_t mask = m->cap - 1;
  size_t idx = (size_t)(h & mask);
  ssize_t tomb = -1;
  for (size_t probe = 0; probe < m->cap; probe++) {
    MxMapEntry* e = &m->slots[idx];
    if (!e->occupied) {
      if (first_tomb) *first_tomb = (tomb >= 0) ? (size_t)tomb : idx;
      return -1;
    }
    if (e->deleted) {
      if (tomb < 0) tomb = (ssize_t)idx;
    } else if (e->hash == h && mx_eq(e->key, key)) {
      return (ssize_t)idx;
    }
    idx = (idx + 1) & mask;
  }
  if (first_tomb && tomb >= 0) *first_tomb = (size_t)tomb;
  return -1;
}

void mx_map_set(MxVal map, MxVal key, MxVal val) {
  MxMap* m = (MxMap*)map.as.ptr;
  if ((m->len + 1) * 10 >= m->cap * 7 || m->order_len >= m->order_cap) map_rehash(m, m->cap * 2);
  uint64_t h = mx_hash(key);
  size_t ins = 0;
  ssize_t found = map_find(m, key, h, &ins);
  if (found >= 0) {
    mx_release(m->slots[found].val);
    m->slots[found].val = mx_retain(val);
    return;
  }
  m->slots[ins].key = mx_retain(key);
  m->slots[ins].val = mx_retain(val);
  m->slots[ins].hash = h;
  m->slots[ins].occupied = true;
  m->slots[ins].deleted = false;
  m->order[m->order_len++] = ins;
  m->len++;
}

MxVal mx_map_get(MxVal map, MxVal key) {
  MxMap* m = (MxMap*)map.as.ptr;
  ssize_t found = map_find(m, key, mx_hash(key), NULL);
  return found >= 0 ? mx_retain(m->slots[found].val) : mx_nil();
}

MxVal mx_map_get_or(MxVal map, MxVal key, MxVal def) {
  MxMap* m = (MxMap*)map.as.ptr;
  ssize_t found = map_find(m, key, mx_hash(key), NULL);
  return found >= 0 ? mx_retain(m->slots[found].val) : mx_retain(def);
}

bool mx_map_has(MxVal map, MxVal key) {
  MxMap* m = (MxMap*)map.as.ptr;
  return map_find(m, key, mx_hash(key), NULL) >= 0;
}

bool mx_map_del(MxVal map, MxVal key) {
  MxMap* m = (MxMap*)map.as.ptr;
  ssize_t found = map_find(m, key, mx_hash(key), NULL);
  if (found < 0) return false;
  mx_release(m->slots[found].key);
  mx_release(m->slots[found].val);
  m->slots[found].deleted = true;
  m->len--;
  return true;
}

// ---- Sets ----
static void set_drop(void* p) { mx_release(((MxSet*)p)->map); }
MxVal mx_set_new(void) {
  MxSet* s = (MxSet*)mx_alloc(sizeof(MxSet), MX_SET, 0, set_drop);
  s->map = mx_map_new();
  return mx_ptr(MX_SET, s);
}
MxVal mx_set_from(size_t n, ...) {
  MxVal sv = mx_set_new();
  va_list ap; va_start(ap, n);
  for (size_t i = 0; i < n; i++) {
    MxVal item = va_arg(ap, MxVal);
    mx_set_add(sv, item);
    mx_release(item);
  }
  va_end(ap);
  return sv;
}
MxVal mx_set_from_arr(MxVal arr) {
  MxVal sv = mx_set_new();
  if (arr.kind == MX_ARR) {
    MxArr* a = (MxArr*)arr.as.ptr;
    for (size_t i = 0; i < a->len; i++) mx_set_add(sv, a->items[i]);
  }
  return sv;
}
void mx_set_add(MxVal set, MxVal item) { mx_map_set(((MxSet*)set.as.ptr)->map, item, mx_bool(true)); }
bool mx_set_has(MxVal set, MxVal item) { return mx_map_has(((MxSet*)set.as.ptr)->map, item); }
bool mx_set_del(MxVal set, MxVal item) { return mx_map_del(((MxSet*)set.as.ptr)->map, item); }
MxVal mx_set_union(MxVal a, MxVal b) {
  MxVal out = mx_set_new();
  MxMap* ma = (MxMap*)((MxSet*)a.as.ptr)->map.as.ptr;
  MxMap* mb = (MxMap*)((MxSet*)b.as.ptr)->map.as.ptr;
  for (size_t i = 0; i < ma->order_len; i++) { size_t idx = ma->order[i]; if (ma->slots[idx].occupied && !ma->slots[idx].deleted) mx_set_add(out, ma->slots[idx].key); }
  for (size_t i = 0; i < mb->order_len; i++) { size_t idx = mb->order[i]; if (mb->slots[idx].occupied && !mb->slots[idx].deleted) mx_set_add(out, mb->slots[idx].key); }
  return out;
}
MxVal mx_set_intersect(MxVal a, MxVal b) {
  MxVal out = mx_set_new();
  MxMap* ma = (MxMap*)((MxSet*)a.as.ptr)->map.as.ptr;
  for (size_t i = 0; i < ma->order_len; i++) {
    size_t idx = ma->order[i];
    if (ma->slots[idx].occupied && !ma->slots[idx].deleted && mx_set_has(b, ma->slots[idx].key)) mx_set_add(out, ma->slots[idx].key);
  }
  return out;
}
MxVal mx_set_diff(MxVal a, MxVal b) {
  MxVal out = mx_set_new();
  MxMap* ma = (MxMap*)((MxSet*)a.as.ptr)->map.as.ptr;
  for (size_t i = 0; i < ma->order_len; i++) {
    size_t idx = ma->order[i];
    if (ma->slots[idx].occupied && !ma->slots[idx].deleted && !mx_set_has(b, ma->slots[idx].key)) mx_set_add(out, ma->slots[idx].key);
  }
  return out;
}

// ---- Closures ----
static void fn_drop(void* p) {
  MxClosure* c = (MxClosure*)p;
  for (size_t i = 0; i < c->env_len; i++) mx_release(c->env[i]);
}
MxVal mx_fn_new(MxFnPtr fn, size_t env_len, ...) {
  MxClosure* c = (MxClosure*)mx_alloc(sizeof(MxClosure) + env_len * sizeof(MxVal), MX_FN, 0, fn_drop);
  c->fn = fn;
  c->env_len = env_len;
  va_list ap; va_start(ap, env_len);
  for (size_t i = 0; i < env_len; i++) c->env[i] = va_arg(ap, MxVal);
  va_end(ap);
  return mx_ptr(MX_FN, c);
}
MxVal mx_fn_call(MxVal fn, size_t argc, MxVal* argv) {
  if (fn.kind != MX_FN) mx_panic("value is not callable");
  MxClosure* c = (MxClosure*)fn.as.ptr;
  return c->fn(c->env, argc, argv);
}

// ---- Objects ----
static void obj_drop(void* p) {
  MxObj* o = (MxObj*)p;
  for (size_t i = 0; i < o->vt->field_count; i++) mx_release(o->fields[i]);
}
MxVal mx_obj_new(const MxVTable* vt) {
  MxObj* o = (MxObj*)mx_alloc(sizeof(MxObj) + vt->field_count * sizeof(MxVal), MX_OBJ, vt->type_id, obj_drop);
  o->vt = vt;
  return mx_ptr(MX_OBJ, o);
}
bool mx_is_instance(MxVal v, uint32_t type_id) {
  if (v.kind == MX_OBJ) {
    const MxVTable* vt = ((MxObj*)v.as.ptr)->vt;
    if (vt->type_id == type_id) return true;
    // Note: compiler generates mx_is_subclass or checks parent chain via table
    return false;
  }
  return false;
}
bool mx_implements(MxVal v, uint32_t iface_id) {
  if (v.kind != MX_OBJ) return false;
  const MxVTable* vt = ((MxObj*)v.as.ptr)->vt;
  for (size_t i = 0; i < vt->iface_count; i++) if (vt->ifaces[i] == iface_id) return true;
  return false;
}

// ---- Enums & Result ----
static void enum_drop(void* p) {
  MxEnum* e = (MxEnum*)p;
  for (int32_t i = 0; i < e->argc; i++) mx_release(e->args[i]);
}
MxVal mx_enum_new(uint32_t type_id, int32_t tag, const char* ename, const char* tag_name, const char* const* field_names, int32_t argc, ...) {
  MxEnum* e = (MxEnum*)mx_alloc(sizeof(MxEnum) + (size_t)argc * sizeof(MxVal), MX_ENUM, type_id, enum_drop);
  e->tag = tag;
  e->argc = argc;
  e->ename = ename;
  e->tag_name = tag_name;
  e->field_names = field_names;
  va_list ap; va_start(ap, argc);
  for (int32_t i = 0; i < argc; i++) e->args[i] = va_arg(ap, MxVal);
  va_end(ap);
  return mx_ptr(MX_ENUM, e);
}
#define MX_RESULT_TYPE_ID 0x7FFFFFFFU
MxVal mx_ok(MxVal v) { return mx_enum_new(MX_RESULT_TYPE_ID, 0, "Result", "Ok", NULL, 1, v); }
MxVal mx_err(MxVal e) { return mx_enum_new(MX_RESULT_TYPE_ID, 1, "Result", "Err", NULL, 1, e); }
bool mx_is_ok(MxVal r) { return r.kind == MX_ENUM && ((MxEnum*)r.as.ptr)->tag == 0; }
bool mx_is_err(MxVal r) { return r.kind == MX_ENUM && ((MxEnum*)r.as.ptr)->tag == 1; }
MxVal mx_result_val(MxVal r) {
  MxEnum* e = (MxEnum*)r.as.ptr;
  if (e->tag != 0) mx_panic("Result is Err, not Ok");
  return mx_retain(e->args[0]);
}
MxVal mx_result_err(MxVal r) {
  MxEnum* e = (MxEnum*)r.as.ptr;
  if (e->tag != 1) mx_panic("Result is Ok, not Err");
  return mx_retain(e->args[0]);
}

// ---- Exceptions ----
void mx_try_push(MxTryFrame* f) {
  f->thrown = mx_nil();
  f->cleanup_top = mx_cleanup_top;
  f->prev = mx_try_top;
  mx_try_top = f;
}
void mx_try_pop(MxTryFrame* f) {
  mx_try_top = f->prev;
  mx_release(f->thrown);
  f->thrown = mx_nil();
}
void mx_throw(MxVal err) {
  if (!mx_try_top) {
    MxVal msg = mx_display(err, false);
    fprintf(stderr, "uncaught error: %s\n", ((MxStr*)msg.as.ptr)->data);
    mx_release(msg);
    mx_release(err);
    exit(1);
  }
  MxTryFrame* f = mx_try_top;
  while (mx_cleanup_top && mx_cleanup_top != f->cleanup_top) {
    MxCleanupNode* n = mx_cleanup_top;
    mx_cleanup_top = n->prev;
    mx_release(*n->slot);
    *n->slot = mx_nil();
  }
  f->thrown = err;
  longjmp(f->env, 1);
}
MxVal mx_force_unwrap(MxVal v) {
  if (v.kind == MX_NIL) mx_panic("unexpectedly found nil while force-unwrapping an optional (`!`)");
  return v;
}

// ---- Builtin functions & methods ----
static MxVal str_method(MxVal recv, const char* name, size_t argc, MxVal* argv) {
  MxStr* s = (MxStr*)recv.as.ptr;
  if (strcmp(name, "len") == 0) return mx_int((int64_t)mx_str_cplen(s));
  if (strcmp(name, "isEmpty") == 0) return mx_bool(s->len == 0);
  if (strcmp(name, "upper") == 0) {
    MxVal out = mx_str_new(s->data, s->len);
    MxStr* os = (MxStr*)out.as.ptr;
    for (size_t i = 0; i < os->len; i++) os->data[i] = (char)toupper((unsigned char)os->data[i]);
    return out;
  }
  if (strcmp(name, "lower") == 0) {
    MxVal out = mx_str_new(s->data, s->len);
    MxStr* os = (MxStr*)out.as.ptr;
    for (size_t i = 0; i < os->len; i++) os->data[i] = (char)tolower((unsigned char)os->data[i]);
    return out;
  }
  if (strcmp(name, "trim") == 0) {
    size_t a = 0, b = s->len;
    while (a < b && isspace((unsigned char)s->data[a])) a++;
    while (b > a && isspace((unsigned char)s->data[b - 1])) b--;
    return mx_str_new(s->data + a, b - a);
  }
  if (strcmp(name, "trimStart") == 0) {
    size_t a = 0; while (a < s->len && isspace((unsigned char)s->data[a])) a++;
    return mx_str_new(s->data + a, s->len - a);
  }
  if (strcmp(name, "trimEnd") == 0) {
    size_t b = s->len; while (b > 0 && isspace((unsigned char)s->data[b - 1])) b--;
    return mx_str_new(s->data, b);
  }
  if (strcmp(name, "contains") == 0 && argc >= 1 && argv[0].kind == MX_STR) {
    MxStr* sub = (MxStr*)argv[0].as.ptr;
    return mx_bool(sub->len == 0 || strstr(s->data, sub->data) != NULL);
  }
  if (strcmp(name, "startsWith") == 0 && argc >= 1 && argv[0].kind == MX_STR) {
    MxStr* sub = (MxStr*)argv[0].as.ptr;
    return mx_bool(s->len >= sub->len && memcmp(s->data, sub->data, sub->len) == 0);
  }
  if (strcmp(name, "endsWith") == 0 && argc >= 1 && argv[0].kind == MX_STR) {
    MxStr* sub = (MxStr*)argv[0].as.ptr;
    return mx_bool(s->len >= sub->len && memcmp(s->data + s->len - sub->len, sub->data, sub->len) == 0);
  }
  if (strcmp(name, "split") == 0 && argc >= 1 && argv[0].kind == MX_STR) {
    MxStr* sep = (MxStr*)argv[0].as.ptr;
    MxVal out = mx_arr_new(8);
    if (sep->len == 0) {
      size_t pos = 0;
      while (pos < s->len) {
        size_t next = utf8_next(s->data, s->len, pos, NULL);
        mx_arr_push(out, mx_str_new(s->data + pos, next - pos));
        pos = next;
      }
      return out;
    }
    const char* cur = s->data;
    const char* end = s->data + s->len;
    while (cur <= end) {
      const char* hit = strstr(cur, sep->data);
      if (!hit) { mx_arr_push(out, mx_str_new(cur, (size_t)(end - cur))); break; }
      mx_arr_push(out, mx_str_new(cur, (size_t)(hit - cur)));
      cur = hit + sep->len;
    }
    return out;
  }
  if (strcmp(name, "replace") == 0 && argc >= 2 && argv[0].kind == MX_STR && argv[1].kind == MX_STR) {
    MxStr* old = (MxStr*)argv[0].as.ptr;
    MxStr* rep = (MxStr*)argv[1].as.ptr;
    if (old->len == 0) return mx_retain(recv);
    StrBuf sb; sb_init(&sb);
    const char* cur = s->data;
    const char* end = s->data + s->len;
    while (cur < end) {
      const char* hit = strstr(cur, old->data);
      if (!hit) { sb_add(&sb, cur, (size_t)(end - cur)); break; }
      sb_add(&sb, cur, (size_t)(hit - cur));
      sb_add(&sb, rep->data, rep->len);
      cur = hit + old->len;
    }
    return sb_finish(&sb);
  }
  if (strcmp(name, "repeat") == 0 && argc >= 1 && argv[0].kind == MX_INT) {
    int64_t n = argv[0].as.i;
    if (n <= 0) return mx_str_new("", 0);
    StrBuf sb; sb_init(&sb);
    for (int64_t i = 0; i < n; i++) sb_add(&sb, s->data, s->len);
    return sb_finish(&sb);
  }
  if (strcmp(name, "lines") == 0) {
    if (s->len == 0) return mx_arr_new(0);
    MxVal out = mx_arr_new(8);
    size_t start = 0;
    for (size_t i = 0; i < s->len; i++) {
      if (s->data[i] == '\n') {
        size_t end = (i > start && s->data[i - 1] == '\r') ? i - 1 : i;
        mx_arr_push(out, mx_str_new(s->data + start, end - start));
        start = i + 1;
      }
    }
    if (start < s->len) mx_arr_push(out, mx_str_new(s->data + start, s->len - start));
    return out;
  }
  if (strcmp(name, "chars") == 0) {
    MxVal out = mx_arr_new(mx_str_cplen(s));
    size_t pos = 0;
    while (pos < s->len) {
      uint32_t cp = 0;
      pos = utf8_next(s->data, s->len, pos, &cp);
      mx_arr_push(out, mx_char(cp));
    }
    return out;
  }
  if (strcmp(name, "toInt") == 0) return mx_int_parse(recv);
  if (strcmp(name, "toFloat") == 0) return mx_float_parse(recv);
  if (strcmp(name, "slice") == 0 && argc >= 1 && argv[0].kind == MX_INT) {
    int64_t lo = argv[0].as.i;
    bool has_hi = argc >= 2 && argv[1].kind == MX_INT;
    int64_t hi = has_hi ? argv[1].as.i : 0;
    MxVal r = mx_range_new(true, lo, has_hi, hi, false);
    MxVal out = mx_str_slice(recv, r);
    mx_release(r);
    return out;
  }
  if (strcmp(name, "toString") == 0) return mx_retain(recv);
  mx_panic("String has no method %s", name);
}

static int sort_cmp_cb(const void* a, const void* b) {
  return mx_cmp(*(const MxVal*)a, *(const MxVal*)b);
}

static MxVal arr_method(MxVal recv, const char* name, size_t argc, MxVal* argv) {
  MxArr* a = (MxArr*)recv.as.ptr;
  if (strcmp(name, "len") == 0) return mx_int((int64_t)a->len);
  if (strcmp(name, "isEmpty") == 0) return mx_bool(a->len == 0);
  if ((strcmp(name, "push") == 0 || strcmp(name, "append") == 0) && argc >= 1) {
    mx_arr_push(recv, mx_retain(argv[0]));
    return mx_nil();
  }
  if (strcmp(name, "pop") == 0) return mx_arr_pop(recv);
  if (strcmp(name, "swap") == 0 && argc == 0) {
    for (size_t i = 0, j = a->len; i + 1 < j; i++, j--) { MxVal tmp = a->items[i]; a->items[i] = a->items[j - 1]; a->items[j - 1] = tmp; }
    return mx_nil();
  }
  if (strcmp(name, "swap") == 0 && argc >= 2) {
    int64_t x = argv[0].as.i, y = argv[1].as.i;
    if (x < 0) x += (int64_t)a->len;
    if (y < 0) y += (int64_t)a->len;
    if (x < 0 || (size_t)x >= a->len) mx_panic("index %lld is out of range for a collection of length %zu", (long long)argv[0].as.i, a->len);
    if (y < 0 || (size_t)y >= a->len) mx_panic("index %lld is out of range for a collection of length %zu", (long long)argv[1].as.i, a->len);
    MxVal tmp = a->items[x];
    a->items[x] = a->items[y];
    a->items[y] = tmp;
    return mx_nil();
  }
  if (strcmp(name, "clear") == 0) {
    for (size_t i = 0; i < a->len; i++) mx_release(a->items[i]);
    a->len = 0;
    return mx_nil();
  }
  if (strcmp(name, "first") == 0) return a->len ? mx_retain(a->items[0]) : mx_nil();
  if (strcmp(name, "last") == 0) return a->len ? mx_retain(a->items[a->len - 1]) : mx_nil();
  if (strcmp(name, "contains") == 0 && argc >= 1) {
    for (size_t i = 0; i < a->len; i++) if (mx_eq(a->items[i], argv[0])) return mx_bool(true);
    return mx_bool(false);
  }
  if (strcmp(name, "indexOf") == 0 && argc >= 1) {
    for (size_t i = 0; i < a->len; i++) if (mx_eq(a->items[i], argv[0])) return mx_int((int64_t)i);
    return mx_nil();
  }
  if (strcmp(name, "join") == 0) {
    const char* sep = ""; size_t slen = 0;
    if (argc >= 1 && argv[0].kind == MX_STR) { sep = ((MxStr*)argv[0].as.ptr)->data; slen = ((MxStr*)argv[0].as.ptr)->len; }
    StrBuf sb; sb_init(&sb);
    for (size_t i = 0; i < a->len; i++) {
      if (i && slen) sb_add(&sb, sep, slen);
      MxVal s = mx_display(a->items[i], false);
      MxStr* ss = (MxStr*)s.as.ptr;
      sb_add(&sb, ss->data, ss->len);
      mx_release(s);
    }
    return sb_finish(&sb);
  }
  if (strcmp(name, "map") == 0 && argc >= 1) {
    MxVal out = mx_arr_new(a->len);
    for (size_t i = 0; i < a->len; i++) {
      MxVal arg = mx_retain(a->items[i]);
      MxVal r = mx_fn_call(argv[0], 1, &arg);
      mx_release(arg);
      mx_arr_push(out, r);
    }
    return out;
  }
  if (strcmp(name, "filter") == 0 && argc >= 1) {
    MxVal out = mx_arr_new(a->len);
    for (size_t i = 0; i < a->len; i++) {
      MxVal arg = mx_retain(a->items[i]);
      MxVal r = mx_fn_call(argv[0], 1, &arg);
      mx_release(arg);
      bool keep = (r.kind == MX_BOOL && r.as.b);
      mx_release(r);
      if (keep) mx_arr_push(out, mx_retain(a->items[i]));
    }
    return out;
  }
  if ((strcmp(name, "reduce") == 0 || strcmp(name, "fold") == 0) && argc >= 2) {
    MxVal acc = mx_retain(argv[0]);
    for (size_t i = 0; i < a->len; i++) {
      MxVal args[2] = { acc, mx_retain(a->items[i]) };
      MxVal next = mx_fn_call(argv[1], 2, args);
      mx_release(args[0]);
      mx_release(args[1]);
      acc = next;
    }
    return acc;
  }
  if (strcmp(name, "any") == 0 && argc >= 1) {
    for (size_t i = 0; i < a->len; i++) {
      MxVal arg = mx_retain(a->items[i]);
      MxVal r = mx_fn_call(argv[0], 1, &arg);
      mx_release(arg);
      bool ok = (r.kind == MX_BOOL && r.as.b);
      mx_release(r);
      if (ok) return mx_bool(true);
    }
    return mx_bool(false);
  }
  if (strcmp(name, "all") == 0 && argc >= 1) {
    for (size_t i = 0; i < a->len; i++) {
      MxVal arg = mx_retain(a->items[i]);
      MxVal r = mx_fn_call(argv[0], 1, &arg);
      mx_release(arg);
      bool ok = (r.kind == MX_BOOL && r.as.b);
      mx_release(r);
      if (!ok) return mx_bool(false);
    }
    return mx_bool(true);
  }
  if (strcmp(name, "find") == 0 && argc >= 1) {
    for (size_t i = 0; i < a->len; i++) {
      MxVal arg = mx_retain(a->items[i]);
      MxVal r = mx_fn_call(argv[0], 1, &arg);
      mx_release(arg);
      bool ok = (r.kind == MX_BOOL && r.as.b);
      mx_release(r);
      if (ok) return mx_retain(a->items[i]);
    }
    return mx_nil();
  }
  if (strcmp(name, "sort") == 0) {
    if (a->len > 1) qsort(a->items, a->len, sizeof(MxVal), sort_cmp_cb);
    return mx_nil();
  }
  if (strcmp(name, "sorted") == 0) return mx_sorted(recv);
  if (strcmp(name, "reversed") == 0) return mx_reversed(recv);
  if (strcmp(name, "sum") == 0) return mx_sum(recv);
  if (strcmp(name, "enumerate") == 0) return mx_enumerate(recv);
  if (strcmp(name, "copy") == 0) {
    MxVal out = mx_arr_new(a->len);
    for (size_t i = 0; i < a->len; i++) mx_arr_push(out, mx_retain(a->items[i]));
    return out;
  }
  if (strcmp(name, "toString") == 0) return mx_display(recv, false);
  if (strcmp(name, "slice") == 0 && argc >= 1 && argv[0].kind == MX_INT) {
    int64_t lo = argv[0].as.i;
    bool has_hi = argc >= 2 && argv[1].kind == MX_INT;
    int64_t hi = has_hi ? argv[1].as.i : 0;
    MxVal r = mx_range_new(true, lo, has_hi, hi, false);
    MxVal out = mx_arr_slice(recv, r);
    mx_release(r);
    return out;
  }
  mx_panic("Array has no method %s", name);
}

static MxVal map_method(MxVal recv, const char* name, size_t argc, MxVal* argv) {
  MxMap* m = (MxMap*)recv.as.ptr;
  if (strcmp(name, "len") == 0) return mx_int((int64_t)m->len);
  if (strcmp(name, "isEmpty") == 0) return mx_bool(m->len == 0);
  if (strcmp(name, "has") == 0 || strcmp(name, "contains") == 0) {
    if (argc < 1) mx_panic("Map.%s requires 1 argument", name);
    return mx_bool(mx_map_has(recv, argv[0]));
  }
  if (strcmp(name, "get") == 0) {
    if (argc >= 2) return mx_map_get_or(recv, argv[0], argv[1]);
    if (argc >= 1) return mx_map_get(recv, argv[0]);
  }
  if (strcmp(name, "getOr") == 0 && argc >= 2) return mx_map_get_or(recv, argv[0], argv[1]);
  if ((strcmp(name, "set") == 0 || strcmp(name, "put") == 0) && argc >= 2) {
    mx_map_set(recv, argv[0], argv[1]);
    return mx_nil();
  }
  if ((strcmp(name, "remove") == 0 || strcmp(name, "delete") == 0) && argc >= 1) {
    return mx_bool(mx_map_del(recv, argv[0]));
  }
  if (strcmp(name, "keys") == 0) {
    MxVal out = mx_arr_new(m->len);
    for (size_t i = 0; i < m->order_len; i++) {
      size_t idx = m->order[i];
      if (m->slots[idx].occupied && !m->slots[idx].deleted) mx_arr_push(out, mx_retain(m->slots[idx].key));
    }
    return out;
  }
  if (strcmp(name, "values") == 0) {
    MxVal out = mx_arr_new(m->len);
    for (size_t i = 0; i < m->order_len; i++) {
      size_t idx = m->order[i];
      if (m->slots[idx].occupied && !m->slots[idx].deleted) mx_arr_push(out, mx_retain(m->slots[idx].val));
    }
    return out;
  }
  if (strcmp(name, "entries") == 0 || strcmp(name, "items") == 0) return mx_iter_to_arr(recv);
  if (strcmp(name, "clear") == 0) {
    for (size_t i = 0; i < m->cap; i++) {
      if (m->slots[i].occupied && !m->slots[i].deleted) {
        mx_release(m->slots[i].key);
        mx_release(m->slots[i].val);
        m->slots[i].occupied = false;
      }
      m->slots[i].deleted = false;
    }
    m->len = 0; m->order_len = 0;
    return mx_nil();
  }
  if (strcmp(name, "toString") == 0) return mx_display(recv, false);
  mx_panic("Map has no method %s", name);
}

static MxVal set_method(MxVal recv, const char* name, size_t argc, MxVal* argv) {
  MxSet* st = (MxSet*)recv.as.ptr;
  MxMap* m = (MxMap*)st->map.as.ptr;
  if (strcmp(name, "len") == 0) return mx_int((int64_t)m->len);
  if (strcmp(name, "isEmpty") == 0) return mx_bool(m->len == 0);
  if (strcmp(name, "add") == 0 && argc >= 1) { mx_set_add(recv, argv[0]); return mx_nil(); }
  if ((strcmp(name, "has") == 0 || strcmp(name, "contains") == 0) && argc >= 1) return mx_bool(mx_set_has(recv, argv[0]));
  if ((strcmp(name, "remove") == 0 || strcmp(name, "delete") == 0) && argc >= 1) return mx_bool(mx_set_del(recv, argv[0]));
  if (strcmp(name, "union") == 0 && argc >= 1) return mx_set_union(recv, argv[0]);
  if (strcmp(name, "intersect") == 0 && argc >= 1) return mx_set_intersect(recv, argv[0]);
  if (strcmp(name, "diff") == 0 && argc >= 1) return mx_set_diff(recv, argv[0]);
  if (strcmp(name, "toArray") == 0 || strcmp(name, "list") == 0) return mx_iter_to_arr(recv);
  if (strcmp(name, "toString") == 0) return mx_display(recv, false);
  mx_panic("Set has no method %s", name);
}

MxVal mx_method(MxVal recv, const char* name, size_t argc, MxVal* argv) {
  switch (recv.kind) {
    case MX_CHAR: {
      uint32_t cp = recv.as.c;
      if (strcmp(name, "upper") == 0) return mx_char(cp < 128 ? (uint32_t)toupper((int)cp) : cp);
      if (strcmp(name, "lower") == 0) return mx_char(cp < 128 ? (uint32_t)tolower((int)cp) : cp);
      break;
    }
    case MX_STR: return str_method(recv, name, argc, argv);
    case MX_ARR: return arr_method(recv, name, argc, argv);
    case MX_TUPLE: {
      MxTuple* t = (MxTuple*)recv.as.ptr;
      if (strcmp(name, "swap") == 0 && t->len == 2) {
        return mx_tuple_new(2, mx_retain(t->items[1]), mx_retain(t->items[0]));
      }
      break;
    }
    case MX_MAP: return map_method(recv, name, argc, argv);
    case MX_SET: return set_method(recv, name, argc, argv);
    case MX_FLOAT: {
      if (strcmp(name, "fixed") == 0 && argc >= 1 && argv[0].kind == MX_INT) {
        char buf[64];
        snprintf(buf, sizeof(buf), "%.*f", (int)argv[0].as.i, recv.as.f);
        return mx_str_new(buf, strlen(buf));
      }
      if (strcmp(name, "round") == 0) return mx_int((int64_t)llround(recv.as.f));
      if (strcmp(name, "floor") == 0) return mx_int((int64_t)floor(recv.as.f));
      if (strcmp(name, "ceil") == 0) return mx_int((int64_t)ceil(recv.as.f));
      if (strcmp(name, "abs") == 0) return mx_float(fabs(recv.as.f));
      if (strcmp(name, "sqrt") == 0) return mx_float(sqrt(recv.as.f));
      if (strcmp(name, "sin") == 0) return mx_float(sin(recv.as.f));
      if (strcmp(name, "cos") == 0) return mx_float(cos(recv.as.f));
      if (strcmp(name, "tan") == 0) return mx_float(tan(recv.as.f));
      if (strcmp(name, "toInt") == 0) return mx_int((int64_t)recv.as.f);
      if (strcmp(name, "toFloat") == 0) return recv;
      if (strcmp(name, "max") == 0 && argc >= 1) return mx_max(recv, argv[0]);
      if (strcmp(name, "min") == 0 && argc >= 1) return mx_min(recv, argv[0]);
      break;
    }
    case MX_INT: {
      if (strcmp(name, "div") == 0 && argc >= 1 && argv[0].kind == MX_INT) return mx_int(mx_idiv(recv.as.i, argv[0].as.i));
      if (strcmp(name, "abs") == 0) return mx_int(recv.as.i < 0 ? mx_neg(recv.as.i) : recv.as.i);
      if (strcmp(name, "toFloat") == 0) return mx_float((double)recv.as.i);
      if (strcmp(name, "toInt") == 0) return recv;
      if (strcmp(name, "sqrt") == 0) return mx_float(sqrt((double)recv.as.i));
      if (strcmp(name, "max") == 0 && argc >= 1) return mx_max(recv, argv[0]);
      if (strcmp(name, "min") == 0 && argc >= 1) return mx_min(recv, argv[0]);
      break;
    }
    case MX_RANGE: {
      if (strcmp(name, "map") == 0 || strcmp(name, "filter") == 0 || strcmp(name, "sum") == 0 || strcmp(name, "toArray") == 0 || strcmp(name, "reversed") == 0) {
        MxVal arr = mx_range_to_arr(recv);
        MxVal r = strcmp(name, "toArray") == 0 ? mx_retain(arr) : arr_method(arr, name, argc, argv);
        mx_release(arr);
        return r;
      }
      break;
    }
    case MX_ENUM: {
      MxEnum* e = (MxEnum*)recv.as.ptr;
      if (e->hdr.type_id == MX_RESULT_TYPE_ID) {
        if (strcmp(name, "unwrap") == 0) return mx_result_val(recv);
        if (strcmp(name, "unwrapOr") == 0 && argc >= 1) return e->tag == 0 ? mx_retain(e->args[0]) : mx_retain(argv[0]);
        if (strcmp(name, "ok") == 0) return e->tag == 0 ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "err") == 0) return e->tag == 1 ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "map") == 0 && argc >= 1) return e->tag == 0 ? mx_ok(mx_fn_call(argv[0], 1, &e->args[0])) : mx_retain(recv);
        if (strcmp(name, "mapErr") == 0 && argc >= 1) return e->tag == 1 ? mx_err(mx_fn_call(argv[0], 1, &e->args[0])) : mx_retain(recv);
        if (strcmp(name, "andThen") == 0 && argc >= 1) return e->tag == 0 ? mx_fn_call(argv[0], 1, &e->args[0]) : mx_retain(recv);
      }
      if (strcmp(name, "stringify") == 0) {
        extern MxVal mx_std_json_stringify(MxVal j);
        return mx_std_json_stringify(recv);
      }
      if (strcmp(name, "pretty") == 0) {
        extern MxVal mx_std_json_pretty(MxVal j);
        return mx_std_json_pretty(recv);
      }
      if (strcmp(name, "get") == 0 && argc >= 1 && e->argc >= 1 && e->args[0].kind == MX_MAP) {
        return mx_map_get(e->args[0], argv[0]);
      }
      if (strcmp(name, "at") == 0 && argc >= 1 && argv[0].kind == MX_INT && e->argc >= 1 && e->args[0].kind == MX_ARR) {
        MxArr* a = (MxArr*)e->args[0].as.ptr;
        int64_t idx = argv[0].as.i;
        if (idx >= 0 && (size_t)idx < a->len) return mx_retain(a->items[idx]);
        return mx_nil();
      }
      if (strcmp(name, "contains") == 0 && argc >= 1 && e->argc >= 1) {
        if (e->args[0].kind == MX_MAP) return mx_bool(mx_map_has(e->args[0], argv[0]));
        if (e->args[0].kind == MX_ARR) return mx_bool(mx_in(argv[0], e->args[0]));
        return mx_bool(false);
      }
      break;
    }
    case MX_OBJ: {
      MxObj* o = (MxObj*)recv.as.ptr;
      if (o->vt->dispatch) return o->vt->dispatch(recv, name, argc, argv);
      break;
    }
    default: break;
  }
  if (strcmp(name, "toString") == 0) return mx_display(recv, false);
  mx_panic("value has no method %s", name);
}

MxVal mx_get_prop(MxVal recv, const char* name) {
  switch (recv.kind) {
    case MX_INT:
      if (strcmp(name, "abs") == 0) return mx_int(recv.as.i < 0 ? mx_neg(recv.as.i) : recv.as.i);
      if (strcmp(name, "toFloat") == 0) return mx_float((double)recv.as.i);
      if (strcmp(name, "toInt") == 0) return recv;
      if (strcmp(name, "sqrt") == 0) return mx_float(sqrt((double)recv.as.i));
      break;
    case MX_CHAR: {
      uint32_t cp = recv.as.c;
      if (strcmp(name, "isDigit") == 0) return mx_bool(cp >= '0' && cp <= '9');
      if (strcmp(name, "isLetter") == 0) return mx_bool((cp >= 'a' && cp <= 'z') || (cp >= 'A' && cp <= 'Z') || cp == '_' || cp >= 0x80);
      if (strcmp(name, "isUpper") == 0) return mx_bool(cp >= 'A' && cp <= 'Z');
      if (strcmp(name, "isLower") == 0) return mx_bool(cp >= 'a' && cp <= 'z');
      if (strcmp(name, "isWhitespace") == 0) return mx_bool(cp == ' ' || cp == '\t' || cp == '\n' || cp == '\r');
      if (strcmp(name, "code") == 0) return mx_int((int64_t)cp);
      break;
    }
    case MX_FLOAT:
      if (strcmp(name, "abs") == 0) return mx_float(fabs(recv.as.f));
      if (strcmp(name, "round") == 0) return mx_int((int64_t)llround(recv.as.f));
      if (strcmp(name, "floor") == 0) return mx_int((int64_t)floor(recv.as.f));
      if (strcmp(name, "ceil") == 0) return mx_int((int64_t)ceil(recv.as.f));
      if (strcmp(name, "sqrt") == 0) return mx_float(sqrt(recv.as.f));
      if (strcmp(name, "toInt") == 0) return mx_int((int64_t)recv.as.f);
      if (strcmp(name, "toFloat") == 0) return recv;
      if (strcmp(name, "isFinite") == 0) return mx_bool(isfinite(recv.as.f));
      if (strcmp(name, "isNaN") == 0) return mx_bool(isnan(recv.as.f));
      break;
    case MX_STR:
      if (strcmp(name, "len") == 0 || strcmp(name, "length") == 0) return mx_int((int64_t)mx_str_cplen((MxStr*)recv.as.ptr));
      if (strcmp(name, "isEmpty") == 0) return mx_bool(((MxStr*)recv.as.ptr)->len == 0);
      if (strcmp(name, "indices") == 0) return mx_range_new(true, 0, true, (int64_t)mx_str_cplen((MxStr*)recv.as.ptr) - 1, true);
      break;
    case MX_ARR:
      if (strcmp(name, "len") == 0 || strcmp(name, "length") == 0) return mx_int((int64_t)((MxArr*)recv.as.ptr)->len);
      if (strcmp(name, "isEmpty") == 0) return mx_bool(((MxArr*)recv.as.ptr)->len == 0);
      if (strcmp(name, "indices") == 0) return mx_range_new(true, 0, true, (int64_t)((MxArr*)recv.as.ptr)->len - 1, true);
      break;
    case MX_RANGE: {
      MxRange* r = (MxRange*)recv.as.ptr;
      int64_t lo = r->has_lo ? r->lo : 0;
      if (strcmp(name, "lo") == 0) return mx_int(lo);
      if (strcmp(name, "hi") == 0) {
        if (!r->has_hi) mx_panic("open-ended range has no upper bound");
        return mx_int(r->inc ? r->hi : r->hi - 1);
      }
      if (strcmp(name, "length") == 0 || strcmp(name, "len") == 0) {
        if (!r->has_hi) mx_panic("open-ended range has no length");
        int64_t n = (r->inc ? r->hi + 1 : r->hi) - lo;
        return mx_int(n < 0 ? 0 : n);
      }
      if (strcmp(name, "isEmpty") == 0) {
        if (!r->has_hi) mx_panic("open-ended range has no length");
        int64_t n = (r->inc ? r->hi + 1 : r->hi) - lo;
        return mx_bool(n <= 0);
      }
      if (strcmp(name, "first") == 0) {
        if (!r->has_hi) mx_panic("open-ended range has no length");
        int64_t n = (r->inc ? r->hi + 1 : r->hi) - lo;
        return n <= 0 ? mx_nil() : mx_int(lo);
      }
      if (strcmp(name, "last") == 0) {
        if (!r->has_hi) mx_panic("open-ended range has no length");
        int64_t n = (r->inc ? r->hi + 1 : r->hi) - lo;
        return n <= 0 ? mx_nil() : mx_int(r->inc ? r->hi : r->hi - 1);
      }
      break;
    }
    case MX_MAP:
      if (strcmp(name, "len") == 0 || strcmp(name, "length") == 0) return mx_int((int64_t)((MxMap*)recv.as.ptr)->len);
      if (strcmp(name, "isEmpty") == 0) return mx_bool(((MxMap*)recv.as.ptr)->len == 0);
      if (strcmp(name, "keys") == 0 || strcmp(name, "values") == 0 || strcmp(name, "entries") == 0 || strcmp(name, "items") == 0) {
        return map_method(recv, name, 0, NULL);
      }
      break;
    case MX_SET: {
      MxMap* m = (MxMap*)((MxSet*)recv.as.ptr)->map.as.ptr;
      if (strcmp(name, "len") == 0 || strcmp(name, "length") == 0) return mx_int((int64_t)m->len);
      if (strcmp(name, "isEmpty") == 0) return mx_bool(m->len == 0);
      break;
    }
    case MX_ENUM: {
      MxEnum* e = (MxEnum*)recv.as.ptr;
      if (e->hdr.type_id == MX_RESULT_TYPE_ID) {
        if (strcmp(name, "isOk") == 0) return mx_bool(e->tag == 0);
        if (strcmp(name, "isErr") == 0) return mx_bool(e->tag == 1);
        if (strcmp(name, "value") == 0) return e->tag == 0 ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "error") == 0) return e->tag == 1 ? mx_retain(e->args[0]) : mx_nil();
      }
      if (e->ename && strcmp(e->ename, "Json") == 0) {
        if (strcmp(name, "isNull") == 0) return mx_bool(e->tag == 0);
        if (strcmp(name, "asBool") == 0) return (e->tag == 1 && e->argc >= 1) ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "asFloat") == 0) return (e->tag == 2 && e->argc >= 1) ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "asInt") == 0) return (e->tag == 2 && e->argc >= 1) ? mx_int((int64_t)e->args[0].as.f) : mx_nil();
        if (strcmp(name, "asString") == 0) return (e->tag == 3 && e->argc >= 1) ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "asArray") == 0) return (e->tag == 4 && e->argc >= 1) ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "asObject") == 0) return (e->tag == 5 && e->argc >= 1) ? mx_retain(e->args[0]) : mx_nil();
        if (strcmp(name, "length") == 0 || strcmp(name, "len") == 0) {
          if (e->tag == 3 && e->argc >= 1) return mx_int((int64_t)mx_str_cplen((MxStr*)e->args[0].as.ptr));
          if (e->tag == 4 && e->argc >= 1) return mx_int((int64_t)((MxArr*)e->args[0].as.ptr)->len);
          if (e->tag == 5 && e->argc >= 1) return mx_int((int64_t)((MxMap*)e->args[0].as.ptr)->len);
          return mx_int(0);
        }
        if (strcmp(name, "isEmpty") == 0) return mx_bool(mx_get_prop(recv, "length").as.i == 0);
        if (strcmp(name, "keys") == 0) return (e->tag == 5 && e->argc >= 1) ? map_method(e->args[0], "keys", 0, NULL) : mx_arr_new(0);
        if (strcmp(name, "values") == 0) return (e->tag == 5 && e->argc >= 1) ? map_method(e->args[0], "values", 0, NULL) : mx_arr_new(0);
      }
      break;
    }
    case MX_OBJ: {
      MxObj* o = (MxObj*)recv.as.ptr;
      if (o->vt->get_prop) return o->vt->get_prop(recv, name);
      for (size_t i = 0; i < o->vt->field_count; i++) {
        if (strcmp(o->vt->field_names[i], name) == 0) return mx_retain(o->fields[i]);
      }
      break;
    }
    default: break;
  }
  mx_panic("object has no property %s", name);
}

void mx_set_prop(MxVal recv, const char* name, MxVal val) {
  if (recv.kind == MX_OBJ) {
    MxObj* o = (MxObj*)recv.as.ptr;
    if (o->vt->set_prop) { o->vt->set_prop(recv, name, val); return; }
    for (size_t i = 0; i < o->vt->field_count; i++) {
      if (strcmp(o->vt->field_names[i], name) == 0) {
        mx_release(o->fields[i]);
        o->fields[i] = val;
        return;
      }
    }
  }
  mx_panic("cannot set property %s", name);
}

bool mx_in(MxVal item, MxVal container) {
  switch (container.kind) {
    case MX_ARR: {
      MxArr* a = (MxArr*)container.as.ptr;
      for (size_t i = 0; i < a->len; i++) if (mx_eq(a->items[i], item)) return true;
      return false;
    }
    case MX_MAP: return mx_map_has(container, item);
    case MX_SET: return mx_set_has(container, item);
    case MX_STR: {
      if (item.kind != MX_STR) return false;
      MxStr* hs = (MxStr*)container.as.ptr;
      MxStr* nd = (MxStr*)item.as.ptr;
      return nd->len == 0 || strstr(hs->data, nd->data) != NULL;
    }
    case MX_RANGE: {
      if (item.kind != MX_INT) return false;
      MxRange* r = (MxRange*)container.as.ptr;
      int64_t x = item.as.i;
      if (r->has_lo && x < r->lo) return false;
      if (r->has_hi && (r->inc ? x > r->hi : x >= r->hi)) return false;
      return true;
    }
    default: mx_panic("`in` is not supported on this container");
  }
}

MxVal mx_range_to_arr(MxVal rv) {
  MxRange* r = (MxRange*)rv.as.ptr;
  if (!r->has_lo || !r->has_hi) mx_panic("cannot materialize open-ended range");
  int64_t hi = r->hi + (r->inc ? 1 : 0);
  int64_t n = hi > r->lo ? (hi - r->lo) : 0;
  MxVal out = mx_arr_new((size_t)n);
  for (int64_t i = r->lo; i < hi; i++) mx_arr_push(out, mx_int(i));
  return out;
}

MxVal mx_iter_to_arr(MxVal c) {
  switch (c.kind) {
    case MX_ARR: return mx_retain(c);
    case MX_RANGE: return mx_range_to_arr(c);
    case MX_STR: {
      MxVal sep = mx_str_new("", 0);
      MxVal r = str_method(c, "split", 1, &sep);
      mx_release(sep);
      return r;
    }
    case MX_MAP: {
      MxMap* m = (MxMap*)c.as.ptr;
      MxVal out = mx_arr_new(m->len);
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (m->slots[idx].occupied && !m->slots[idx].deleted) {
          mx_arr_push(out, mx_tuple_new(2, mx_retain(m->slots[idx].key), mx_retain(m->slots[idx].val)));
        }
      }
      return out;
    }
    case MX_SET: {
      MxSet* st = (MxSet*)c.as.ptr;
      MxMap* m = (MxMap*)st->map.as.ptr;
      MxVal out = mx_arr_new(m->len);
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (m->slots[idx].occupied && !m->slots[idx].deleted) mx_arr_push(out, mx_retain(m->slots[idx].key));
      }
      return out;
    }
    default: mx_panic("value is not iterable");
  }
}

MxVal mx_to_int(MxVal v) {
  if (v.kind == MX_INT) return v;
  if (v.kind == MX_FLOAT) return mx_int((int64_t)v.as.f);
  if (v.kind == MX_BOOL) return mx_int(v.as.b ? 1 : 0);
  if (v.kind == MX_STR) {
    MxVal r = mx_int_parse(v);
    if (r.kind == MX_NIL) mx_panic("cannot convert \"%s\" to Int", ((MxStr*)v.as.ptr)->data);
    return r;
  }
  mx_panic("cannot convert value to Int");
}

MxVal mx_to_float(MxVal v) {
  if (v.kind == MX_FLOAT) return v;
  if (v.kind == MX_INT) return mx_float((double)v.as.i);
  if (v.kind == MX_STR) {
    MxVal r = mx_float_parse(v);
    if (r.kind == MX_NIL) mx_panic("cannot convert \"%s\" to Float", ((MxStr*)v.as.ptr)->data);
    return r;
  }
  mx_panic("cannot convert value to Float");
}

MxVal mx_int_parse(MxVal sv) {
  if (sv.kind != MX_STR) return mx_nil();
  MxStr* s = (MxStr*)sv.as.ptr;
  const char* p = s->data;
  while (isspace((unsigned char)*p)) p++;
  if (!*p) return mx_nil();
  char* end = NULL;
  long long v = strtoll(p, &end, 10);
  while (isspace((unsigned char)*end)) end++;
  if (*end != '\0') return mx_nil();
  return mx_int((int64_t)v);
}

MxVal mx_float_parse(MxVal sv) {
  if (sv.kind != MX_STR) return mx_nil();
  MxStr* s = (MxStr*)sv.as.ptr;
  const char* p = s->data;
  while (isspace((unsigned char)*p)) p++;
  if (!*p) return mx_nil();
  char* end = NULL;
  double v = strtod(p, &end);
  while (isspace((unsigned char)*end)) end++;
  if (*end != '\0') return mx_nil();
  return mx_float(v);
}

MxVal mx_math_sqrt(double x) {
  if (x < 0) mx_panic("sqrt of negative number");
  return mx_float(sqrt(x));
}

MxVal mx_abs(MxVal v) {
  if (v.kind == MX_INT) return mx_int(v.as.i < 0 ? mx_neg(v.as.i) : v.as.i);
  if (v.kind == MX_FLOAT) return mx_float(fabs(v.as.f));
  mx_panic("abs() requires a number");
}
MxVal mx_min(MxVal a, MxVal b) { return mx_cmp(a, b) <= 0 ? mx_retain(a) : mx_retain(b); }
MxVal mx_max(MxVal a, MxVal b) { return mx_cmp(a, b) >= 0 ? mx_retain(a) : mx_retain(b); }
MxVal mx_sum(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  int64_t isum = 0; double fsum = 0.0; bool is_float = false;
  for (size_t i = 0; i < a->len; i++) {
    if (a->items[i].kind == MX_FLOAT) {
      if (!is_float) { fsum = (double)isum; is_float = true; }
      fsum += a->items[i].as.f;
    } else if (a->items[i].kind == MX_INT) {
      if (is_float) fsum += (double)a->items[i].as.i;
      else isum = mx_add(isum, a->items[i].as.i);
    }
  }
  mx_release(it);
  return is_float ? mx_float(fsum) : mx_int(isum);
}
MxVal mx_sorted(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  MxVal out = mx_arr_new(a->len);
  for (size_t i = 0; i < a->len; i++) mx_arr_push(out, mx_retain(a->items[i]));
  mx_release(it);
  MxArr* oa = (MxArr*)out.as.ptr;
  if (oa->len > 1) qsort(oa->items, oa->len, sizeof(MxVal), sort_cmp_cb);
  return out;
}
MxVal mx_reversed(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  MxVal out = mx_arr_new(a->len);
  for (size_t i = a->len; i > 0; i--) mx_arr_push(out, mx_retain(a->items[i - 1]));
  mx_release(it);
  return out;
}
MxVal mx_enumerate(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  MxVal out = mx_arr_new(a->len);
  for (size_t i = 0; i < a->len; i++) mx_arr_push(out, mx_tuple_new(2, mx_int((int64_t)i), mx_retain(a->items[i])));
  mx_release(it);
  return out;
}
MxVal mx_zip(MxVal a, MxVal b) {
  MxVal ia = mx_iter_to_arr(a), ib = mx_iter_to_arr(b);
  MxArr* aa = (MxArr*)ia.as.ptr; MxArr* ab = (MxArr*)ib.as.ptr;
  size_t n = aa->len < ab->len ? aa->len : ab->len;
  MxVal out = mx_arr_new(n);
  for (size_t i = 0; i < n; i++) mx_arr_push(out, mx_tuple_new(2, mx_retain(aa->items[i]), mx_retain(ab->items[i])));
  mx_release(ia); mx_release(ib);
  return out;
}
bool mx_any(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  bool res = false;
  for (size_t i = 0; i < a->len; i++) if (a->items[i].kind == MX_BOOL && a->items[i].as.b) { res = true; break; }
  mx_release(it);
  return res;
}
bool mx_all(MxVal arr) {
  MxVal it = mx_iter_to_arr(arr);
  MxArr* a = (MxArr*)it.as.ptr;
  bool res = true;
  for (size_t i = 0; i < a->len; i++) if (a->items[i].kind != MX_BOOL || !a->items[i].as.b) { res = false; break; }
  mx_release(it);
  return res;
}
MxVal mx_chr(int64_t cp) {
  if (cp < 0 || cp > 0x10FFFF) mx_panic("chr(%lld) out of Unicode range", (long long)cp);
  char buf[4]; size_t n = utf8_encode((uint32_t)cp, buf);
  return mx_str_new(buf, n);
}
int64_t mx_ord(MxVal sv) {
  if (sv.kind == MX_CHAR) return (int64_t)sv.as.c;
  if (sv.kind == MX_STR) {
    MxStr* s = (MxStr*)sv.as.ptr;
    if (mx_str_cplen(s) != 1) mx_panic("ord() expected a 1-character string");
    uint32_t cp = 0; utf8_next(s->data, s->len, 0, &cp);
    return (int64_t)cp;
  }
  mx_panic("ord() expected a Char or String");
}
void mx_assert(bool cond, MxVal msg) {
  if (!cond) {
    if (msg.kind == MX_STR) mx_panic("assertion failed: %s", ((MxStr*)msg.as.ptr)->data);
    mx_panic("assertion failed");
  }
}
void mx_assert_eq(MxVal a, MxVal b, MxVal msg) {
  if (!mx_eq(a, b)) {
    MxVal sa = mx_display(a, true), sb = mx_display(b, true);
    if (msg.kind == MX_STR) mx_panic("assertion failed (%s): %s != %s", ((MxStr*)msg.as.ptr)->data, ((MxStr*)sa.as.ptr)->data, ((MxStr*)sb.as.ptr)->data);
    mx_panic("assertion failed: %s != %s", ((MxStr*)sa.as.ptr)->data, ((MxStr*)sb.as.ptr)->data);
  }
}
MxVal mx_json_index(MxVal j, MxVal idx) {
  if (j.kind != MX_ENUM) return mx_nil();
  MxEnum* e = (MxEnum*)j.as.ptr;
  if (idx.kind == MX_STR && e->tag == 5 && e->argc >= 1 && e->args[0].kind == MX_MAP) {
    MxVal v = mx_map_get(e->args[0], idx);
    if (v.kind != MX_NIL) return v;
  } else if (idx.kind == MX_INT && e->tag == 4 && e->argc >= 1 && e->args[0].kind == MX_ARR) {
    MxArr* a = (MxArr*)e->args[0].as.ptr;
    int64_t i = idx.as.i;
    if (i < 0) i += (int64_t)a->len;
    if (i >= 0 && (size_t)i < a->len) return mx_retain(a->items[i]);
  }
  return mx_enum_new(e->hdr.type_id, 0, e->ename ? e->ename : "Json", "Null", NULL, 0);
}

MxVal mx_obj_with(MxVal recv, size_t n, const char** names, MxVal* vals) {
  if (recv.kind != MX_OBJ) mx_panic(".with() requires an object");
  MxObj* o = (MxObj*)recv.as.ptr;
  size_t fc = o->vt->field_count;
  MxVal copy_val = mx_obj_new(o->vt);
  MxObj* copy = (MxObj*)copy_val.as.ptr;
  for (size_t i = 0; i < fc; i++) {
    MxVal v = mx_retain(o->fields[i]);
    for (size_t j = 0; j < n; j++) {
      if (strcmp(o->vt->field_names[i], names[j]) == 0) {
        mx_release(v);
        v = mx_retain(vals[j]);
      }
    }
    copy->fields[i] = v;
  }
  return copy_val;
}

static bool mx_truthy_val(MxVal v) { return v.kind == MX_BOOL ? v.as.b : v.kind != MX_NIL; }
static bool mx_strncaseeq(const char* a, const char* b, size_t n) {
  for (size_t i = 0; i < n; i++) if (tolower((unsigned char)a[i]) != tolower((unsigned char)b[i])) return false;
  return true;
}
static bool is_ex_word_start(unsigned char c) { return isalpha(c) || isdigit(c) || c == '_' || c >= 0x80; }
static bool is_ex_word_sep(unsigned char c) { return c == '@' || c == '.' || c == '\'' || c == '-'; }
static bool is_ex_letter(unsigned char c) { return isalpha(c) || c == '_' || c >= 0x80; }
static bool is_ex_val_end(unsigned char c) { return isalpha(c) || isdigit(c) || c == '_' || c == ')' || c == ']' || c == '\'' || c == '"' || c >= 0x80; }

MxVal mx_str_extract(MxVal sv, size_t nkinds, const char** kinds, MxVal filter, uint32_t piece_tid) {
  if (sv.kind != MX_STR) mx_panic("extract() requires a String");
  MxStr* s = (MxStr*)sv.as.ptr;
  bool wantInt = false, wantFloat = false, wantNum = false, wantWord = false, wantOp = false, wantBool = false;
  for (size_t k = 0; k < nkinds; k++) {
    if (strcmp(kinds[k], "Int") == 0) wantInt = true;
    else if (strcmp(kinds[k], "Float") == 0) wantFloat = true;
    else if (strcmp(kinds[k], "Number") == 0) wantNum = true;
    else if (strcmp(kinds[k], "Word") == 0) wantWord = true;
    else if (strcmp(kinds[k], "Operator") == 0) wantOp = true;
    else if (strcmp(kinds[k], "Bool") == 0) wantBool = true;
  }
  bool numeric = wantInt || wantFloat || wantNum;
  bool multi = nkinds > 1;
  MxVal out = mx_arr_new(8);
  const char* p = s->data;
  size_t n = s->len, i = 0;
  while (i < n) {
    unsigned char c = (unsigned char)p[i];
    if (isspace(c)) { i++; continue; }
    if (numeric) {
      bool neg = false;
      if (c == '-' && i + 1 < n && isdigit((unsigned char)p[i + 1])) {
        size_t j = i;
        unsigned char prev = 0;
        while (j > 0) { j--; if (!isspace((unsigned char)p[j])) { prev = (unsigned char)p[j]; break; } }
        if (prev == 0 || !is_ex_val_end(prev)) neg = true;
      }
      size_t at = neg ? i + 1 : i;
      if (at < n && isdigit((unsigned char)p[at])) {
        size_t end = at;
        while (end < n && isdigit((unsigned char)p[end])) end++;
        bool isFloat = false;
        if (end + 1 < n && p[end] == '.' && isdigit((unsigned char)p[end + 1])) {
          isFloat = true; end++;
          while (end < n && isdigit((unsigned char)p[end])) end++;
        }
        bool glued = at > 0 && !neg && is_ex_letter((unsigned char)p[at - 1]);
        if (glued) {
          size_t wend = i;
          while (wend < n && (is_ex_word_start((unsigned char)p[wend]) || (is_ex_word_sep((unsigned char)p[wend]) && wend + 1 < n && is_ex_word_start((unsigned char)p[wend + 1])))) wend++;
          i = wend > end ? wend : end;
          continue;
        }
        char buf[128];
        size_t tlen = end - i;
        if (tlen >= sizeof(buf)) tlen = sizeof(buf) - 1;
        memcpy(buf, p + i, tlen); buf[tlen] = '\0';
        MxVal item = mx_nil();
        bool emit = false;
        if (isFloat) {
          if (wantFloat) { item = mx_float(strtod(buf, NULL)); if (multi) item = mx_enum_new(piece_tid, 1, "Piece", "Float", NULL, 1, item); emit = true; }
          else if (wantNum) { item = mx_float(strtod(buf, NULL)); if (multi) item = mx_enum_new(piece_tid, 2, "Piece", "Number", NULL, 1, item); emit = true; }
        } else if (wantInt) {
          item = mx_int((int64_t)strtoll(buf, NULL, 10)); if (multi) item = mx_enum_new(piece_tid, 0, "Piece", "Int", NULL, 1, item); emit = true;
        } else if (wantNum) {
          item = mx_float(strtod(buf, NULL)); if (multi) item = mx_enum_new(piece_tid, 2, "Piece", "Number", NULL, 1, item); emit = true;
        }
        if (emit) {
          if (filter.kind == MX_FN) {
            MxVal keep = mx_fn_call(filter, 1, &item);
            bool ok = mx_truthy_val(keep); mx_release(keep);
            if (ok) mx_arr_push(out, item); else mx_release(item);
          } else mx_arr_push(out, item);
        }
        i = end; continue;
      }
    }
    if (wantWord || wantBool) {
      if (is_ex_word_start(c)) {
        size_t end = i + 1;
        while (end < n) {
          if (is_ex_word_start((unsigned char)p[end])) { end++; continue; }
          if (is_ex_word_sep((unsigned char)p[end]) && end + 1 < n && is_ex_word_start((unsigned char)p[end + 1])) { end += 2; continue; }
          break;
        }
        size_t wlen = end - i;
        MxVal item = mx_nil(); bool emit = false;
        if (wantBool && ((wlen == 4 && mx_strncaseeq(p + i, "true", 4)) || (wlen == 3 && mx_strncaseeq(p + i, "yes", 3)))) {
          item = mx_bool(true); if (multi) item = mx_enum_new(piece_tid, 5, "Piece", "Bool", NULL, 1, item); emit = true;
        } else if (wantBool && ((wlen == 5 && mx_strncaseeq(p + i, "false", 5)) || (wlen == 2 && mx_strncaseeq(p + i, "no", 2)))) {
          item = mx_bool(false); if (multi) item = mx_enum_new(piece_tid, 5, "Piece", "Bool", NULL, 1, item); emit = true;
        } else if (wantWord) {
          item = mx_str_new(p + i, wlen); if (multi) item = mx_enum_new(piece_tid, 3, "Piece", "Word", NULL, 1, item); emit = true;
        }
        if (emit) {
          if (filter.kind == MX_FN) {
            MxVal keep = mx_fn_call(filter, 1, &item);
            bool ok = mx_truthy_val(keep); mx_release(keep);
            if (ok) mx_arr_push(out, item); else mx_release(item);
          } else mx_arr_push(out, item);
        }
        i = end; continue;
      }
    }
    if (wantOp) {
      static const char* multiOps[] = {"**","//","==","!=","<=",">=","&&","||"};
      static const char* singleOps = "+-*/%^=<>!&|~()";
      bool matched = false;
      if (i + 1 < n) {
        for (size_t mo = 0; mo < 8; mo++) {
          if (p[i] == multiOps[mo][0] && p[i + 1] == multiOps[mo][1]) {
            MxVal item = mx_str_new(p + i, 2);
            if (multi) item = mx_enum_new(piece_tid, 4, "Piece", "Operator", NULL, 1, item);
            if (filter.kind == MX_FN) {
              MxVal keep = mx_fn_call(filter, 1, &item);
              bool ok = mx_truthy_val(keep); mx_release(keep);
              if (ok) mx_arr_push(out, item); else mx_release(item);
            } else mx_arr_push(out, item);
            i += 2; matched = true; break;
          }
        }
      }
      if (matched) continue;
      if (strchr(singleOps, (char)c)) {
        MxVal item = mx_str_new(p + i, 1);
        if (multi) item = mx_enum_new(piece_tid, 4, "Piece", "Operator", NULL, 1, item);
        if (filter.kind == MX_FN) {
          MxVal keep = mx_fn_call(filter, 1, &item);
          bool ok = mx_truthy_val(keep); mx_release(keep);
          if (ok) mx_arr_push(out, item); else mx_release(item);
        } else mx_arr_push(out, item);
        i++; continue;
      }
    }
    i++;
  }
  return out;
}

MxVal mx_args(void) {
  MxVal out = mx_arr_new((size_t)(mx_argc > 1 ? mx_argc - 1 : 0));
  for (int i = 1; i < mx_argc; i++) mx_arr_push(out, mx_str_new(mx_argv[i], strlen(mx_argv[i])));
  return out;
}
