#define _POSIX_C_SOURCE 200809L
#include "runtime_std.h"
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <libgen.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

// Helper to construct a generic Error object for Result.Err
static MxVal make_err_msg(const char* msg) {
  static const char* const fnames[] = { "message" };
  static const MxVTable err_vt = {
    .type_id = 0x7FFFFFFEU, .parent_id = 0, .name = "Error", .kind = "class",
    .field_count = 1, .field_names = fnames, .ifaces = NULL, .iface_count = 0,
    .dispatch = NULL, .get_prop = NULL, .set_prop = NULL
  };
  MxVal o = mx_obj_new(&err_vt);
  ((MxObj*)o.as.ptr)->fields[0] = mx_str_new(msg, strlen(msg));
  return mx_err(o);
}

// ---- std.math ----
double mx_std_sin(double x) { return sin(x); }
double mx_std_cos(double x) { return cos(x); }
double mx_std_tan(double x) { return tan(x); }
double mx_std_asin(double x) { return asin(x); }
double mx_std_acos(double x) { return acos(x); }
double mx_std_atan(double x) { return atan(x); }
double mx_std_atan2(double y, double x) { return atan2(y, x); }
double mx_std_exp(double x) { return exp(x); }
double mx_std_log(double x) { return log(x); }
double mx_std_log2(double x) { return log2(x); }
double mx_std_log10(double x) { return log10(x); }
double mx_std_sqrt(double x) { return sqrt(x); }
double mx_std_pow(double x, double y) { return pow(x, y); }
static bool rng_seeded = false;
double mx_std_random(void) {
  if (!rng_seeded) { srand((unsigned int)time(NULL)); rng_seeded = true; }
  return (double)rand() / ((double)RAND_MAX + 1.0);
}
int64_t mx_std_randomInt(int64_t lo, int64_t hi) {
  if (hi <= lo) return lo;
  return lo + (int64_t)(mx_std_random() * (double)(hi - lo));
}

// ---- std.env ----
MxVal mx_std_env_args(void) { return mx_args(); }
MxVal mx_std_env_get(MxVal name) {
  if (name.kind != MX_STR) return make_err_msg("env.get expects a String");
  const char* v = getenv(((MxStr*)name.as.ptr)->data);
  if (!v) return mx_ok(mx_nil());
  return mx_ok(mx_str_new(v, strlen(v)));
}
MxVal mx_std_env_platform(void) {
#if defined(__APPLE__)
  return mx_str_new("darwin", 6);
#elif defined(__linux__)
  return mx_str_new("linux", 5);
#elif defined(_WIN32)
  return mx_str_new("win32", 5);
#else
  return mx_str_new("unknown", 7);
#endif
}

// ---- std.fs ----
MxVal mx_std_fs_readText(MxVal path) {
  const char* p = ((MxStr*)path.as.ptr)->data;
  FILE* f = fopen(p, "rb");
  if (!f) return make_err_msg(strerror(errno));
  fseek(f, 0, SEEK_END);
  long sz = ftell(f);
  fseek(f, 0, SEEK_SET);
  if (sz < 0) { fclose(f); return make_err_msg("failed to seek file"); }
  char* buf = (char*)malloc((size_t)sz + 1);
  if (!buf) { fclose(f); mx_panic("out of memory"); }
  size_t n = fread(buf, 1, (size_t)sz, f);
  fclose(f);
  MxVal s = mx_str_new(buf, n);
  free(buf);
  return mx_ok(s);
}

MxVal mx_std_fs_writeText(MxVal path, MxVal text) {
  const char* p = ((MxStr*)path.as.ptr)->data;
  MxStr* ts = (MxStr*)text.as.ptr;
  FILE* f = fopen(p, "wb");
  if (!f) return make_err_msg(strerror(errno));
  size_t n = fwrite(ts->data, 1, ts->len, f);
  fclose(f);
  if (n != ts->len) return make_err_msg("short write");
  return mx_ok(mx_nil());
}

MxVal mx_std_fs_appendText(MxVal path, MxVal text) {
  const char* p = ((MxStr*)path.as.ptr)->data;
  MxStr* ts = (MxStr*)text.as.ptr;
  FILE* f = fopen(p, "ab");
  if (!f) return make_err_msg(strerror(errno));
  size_t n = fwrite(ts->data, 1, ts->len, f);
  fclose(f);
  if (n != ts->len) return make_err_msg("short write");
  return mx_ok(mx_nil());
}

MxVal mx_std_fs_exists(MxVal path) {
  struct stat st;
  return mx_ok(mx_bool(stat(((MxStr*)path.as.ptr)->data, &st) == 0));
}

MxVal mx_std_fs_isDir(MxVal path) {
  struct stat st;
  if (stat(((MxStr*)path.as.ptr)->data, &st) != 0) return mx_ok(mx_bool(false));
  return mx_ok(mx_bool(S_ISDIR(st.st_mode)));
}

MxVal mx_std_fs_list(MxVal path) {
  DIR* d = opendir(((MxStr*)path.as.ptr)->data);
  if (!d) return make_err_msg(strerror(errno));
  MxVal out = mx_arr_new(8);
  struct dirent* e;
  while ((e = readdir(d)) != NULL) {
    if (strcmp(e->d_name, ".") == 0 || strcmp(e->d_name, "..") == 0) continue;
    mx_arr_push(out, mx_str_new(e->d_name, strlen(e->d_name)));
  }
  closedir(d);
  return mx_ok(out);
}

MxVal mx_std_fs_mkdirs(MxVal path) {
  const char* p = ((MxStr*)path.as.ptr)->data;
  char* tmp = strdup(p);
  if (!tmp) mx_panic("out of memory");
  size_t len = strlen(tmp);
  if (len > 1 && tmp[len - 1] == '/') tmp[len - 1] = '\0';
  for (char* q = tmp + 1; *q; q++) {
    if (*q == '/') {
      *q = '\0';
      mkdir(tmp, 0755);
      *q = '/';
    }
  }
  int r = mkdir(tmp, 0755);
  free(tmp);
  if (r != 0 && errno != EEXIST) return make_err_msg(strerror(errno));
  return mx_ok(mx_nil());
}

MxVal mx_std_fs_remove(MxVal path) {
  const char* p = ((MxStr*)path.as.ptr)->data;
  struct stat st;
  if (lstat(p, &st) != 0) return make_err_msg(strerror(errno));
  if (S_ISDIR(st.st_mode)) {
    DIR* d = opendir(p);
    if (!d) return make_err_msg(strerror(errno));
    struct dirent* e;
    while ((e = readdir(d)) != NULL) {
      if (strcmp(e->d_name, ".") == 0 || strcmp(e->d_name, "..") == 0) continue;
      MxVal child = mx_std_fs_join(path, mx_str_new(e->d_name, strlen(e->d_name)));
      MxVal res = mx_std_fs_remove(child);
      mx_release(child);
      if (mx_is_err(res)) { closedir(d); return res; }
      mx_release(res);
    }
    closedir(d);
    if (rmdir(p) != 0) return make_err_msg(strerror(errno));
  } else {
    if (unlink(p) != 0) return make_err_msg(strerror(errno));
  }
  return mx_ok(mx_nil());
}

MxVal mx_std_fs_size(MxVal path) {
  struct stat st;
  if (stat(((MxStr*)path.as.ptr)->data, &st) != 0) return make_err_msg(strerror(errno));
  return mx_ok(mx_int((int64_t)st.st_size));
}

MxVal mx_std_fs_join(MxVal a, MxVal b) {
  MxStr* sa = (MxStr*)a.as.ptr;
  MxStr* sb = (MxStr*)b.as.ptr;
  if (sa->len == 0) return mx_retain(b);
  if (sb->len == 0) return mx_retain(a);
  if (sb->data[0] == '/') return mx_retain(b);
  bool has_slash = sa->data[sa->len - 1] == '/';
  size_t len = sa->len + (has_slash ? 0 : 1) + sb->len;
  char* buf = (char*)malloc(len + 1);
  memcpy(buf, sa->data, sa->len);
  size_t pos = sa->len;
  if (!has_slash) buf[pos++] = '/';
  memcpy(buf + pos, sb->data, sb->len);
  buf[len] = '\0';
  MxVal out = mx_str_new(buf, len);
  free(buf);
  return out;
}

MxVal mx_std_fs_dirname(MxVal path) {
  char* tmp = strdup(((MxStr*)path.as.ptr)->data);
  char* d = dirname(tmp);
  MxVal out = mx_str_new(d, strlen(d));
  free(tmp);
  return out;
}

MxVal mx_std_fs_basename(MxVal path) {
  char* tmp = strdup(((MxStr*)path.as.ptr)->data);
  char* b = basename(tmp);
  MxVal out = mx_str_new(b, strlen(b));
  free(tmp);
  return out;
}

// ---- std.json ----
typedef struct JParser {
  const char* p;
  uint32_t tid;
  bool err;
  char errmsg[128];
} JParser;

static void jskip(JParser* jp) {
  while (*jp->p && (*jp->p == ' ' || *jp->p == '\t' || *jp->p == '\n' || *jp->p == '\r')) jp->p++;
}

static MxVal jparse_val(JParser* jp);

static MxVal jparse_str_raw(JParser* jp, bool* ok) {
  if (*jp->p != '"') { *ok = false; snprintf(jp->errmsg, sizeof(jp->errmsg), "expected string"); return mx_nil(); }
  jp->p++;
  size_t cap = 32, len = 0;
  char* buf = (char*)malloc(cap);
  while (*jp->p && *jp->p != '"') {
    unsigned char c = (unsigned char)*jp->p++;
    if (c == '\\') {
      char esc = *jp->p++;
      if (!esc) { free(buf); *ok = false; snprintf(jp->errmsg, sizeof(jp->errmsg), "unterminated string"); return mx_nil(); }
      switch (esc) {
        case '"': c = '"'; break;
        case '\\': c = '\\'; break;
        case '/': c = '/'; break;
        case 'b': c = '\b'; break;
        case 'f': c = '\f'; break;
        case 'n': c = '\n'; break;
        case 'r': c = '\r'; break;
        case 't': c = '\t'; break;
        default: c = (unsigned char)esc; break;
      }
    }
    if (len + 2 > cap) { cap *= 2; buf = (char*)realloc(buf, cap); }
    buf[len++] = (char)c;
  }
  if (*jp->p != '"') { free(buf); *ok = false; snprintf(jp->errmsg, sizeof(jp->errmsg), "unterminated string"); return mx_nil(); }
  jp->p++;
  MxVal s = mx_str_new(buf, len);
  free(buf);
  *ok = true;
  return s;
}

static MxVal jparse_val(JParser* jp) {
  jskip(jp);
  char c = *jp->p;
  if (!c) { jp->err = true; snprintf(jp->errmsg, sizeof(jp->errmsg), "unexpected end of JSON"); return mx_nil(); }
  if (strncmp(jp->p, "null", 4) == 0 && !isalnum((unsigned char)jp->p[4])) {
    jp->p += 4;
    return mx_enum_new(jp->tid, 0, "Json", "Null", NULL, 0);
  }
  if (strncmp(jp->p, "true", 4) == 0 && !isalnum((unsigned char)jp->p[4])) {
    jp->p += 4;
    return mx_enum_new(jp->tid, 1, "Json", "Bool", NULL, 1, mx_bool(true));
  }
  if (strncmp(jp->p, "false", 5) == 0 && !isalnum((unsigned char)jp->p[5])) {
    jp->p += 5;
    return mx_enum_new(jp->tid, 1, "Json", "Bool", NULL, 1, mx_bool(false));
  }
  if (c == '"') {
    bool ok = false;
    MxVal s = jparse_str_raw(jp, &ok);
    if (!ok) { jp->err = true; return mx_nil(); }
    return mx_enum_new(jp->tid, 3, "Json", "Str", NULL, 1, s);
  }
  if (c == '[') {
    jp->p++;
    MxVal arr = mx_arr_new(4);
    jskip(jp);
    if (*jp->p == ']') { jp->p++; return mx_enum_new(jp->tid, 4, "Json", "Arr", NULL, 1, arr); }
    for (;;) {
      MxVal v = jparse_val(jp);
      if (jp->err) { mx_release(arr); return mx_nil(); }
      mx_arr_push(arr, v);
      jskip(jp);
      if (*jp->p == ',') { jp->p++; continue; }
      if (*jp->p == ']') { jp->p++; break; }
      jp->err = true; snprintf(jp->errmsg, sizeof(jp->errmsg), "expected ',' or ']'"); mx_release(arr); return mx_nil();
    }
    return mx_enum_new(jp->tid, 4, "Json", "Arr", NULL, 1, arr);
  }
  if (c == '{') {
    jp->p++;
    MxVal map = mx_map_new();
    jskip(jp);
    if (*jp->p == '}') { jp->p++; return mx_enum_new(jp->tid, 5, "Json", "Obj", NULL, 1, map); }
    for (;;) {
      jskip(jp);
      bool ok = false;
      MxVal k = jparse_str_raw(jp, &ok);
      if (!ok) { jp->err = true; mx_release(map); return mx_nil(); }
      jskip(jp);
      if (*jp->p != ':') { jp->err = true; snprintf(jp->errmsg, sizeof(jp->errmsg), "expected ':'"); mx_release(k); mx_release(map); return mx_nil(); }
      jp->p++;
      MxVal v = jparse_val(jp);
      if (jp->err) { mx_release(k); mx_release(map); return mx_nil(); }
      mx_map_set(map, k, v);
      mx_release(k); mx_release(v);
      jskip(jp);
      if (*jp->p == ',') { jp->p++; continue; }
      if (*jp->p == '}') { jp->p++; break; }
      jp->err = true; snprintf(jp->errmsg, sizeof(jp->errmsg), "expected ',' or '}'"); mx_release(map); return mx_nil();
    }
    return mx_enum_new(jp->tid, 5, "Json", "Obj", NULL, 1, map);
  }
  if (c == '-' || isdigit((unsigned char)c)) {
    char* end = NULL;
    double d = strtod(jp->p, &end);
    if (end == jp->p) { jp->err = true; snprintf(jp->errmsg, sizeof(jp->errmsg), "invalid number"); return mx_nil(); }
    jp->p = end;
    return mx_enum_new(jp->tid, 2, "Json", "Num", NULL, 1, mx_float(d));
  }
  jp->err = true;
  snprintf(jp->errmsg, sizeof(jp->errmsg), "unexpected char '%c'", c);
  return mx_nil();
}

MxVal mx_std_json_parse(MxVal text, uint32_t json_tid) {
  JParser jp = { .p = ((MxStr*)text.as.ptr)->data, .tid = json_tid, .err = false };
  MxVal v = jparse_val(&jp);
  if (jp.err) return make_err_msg(jp.errmsg);
  jskip(&jp);
  if (*jp.p != '\0') { mx_release(v); return make_err_msg("trailing characters in JSON"); }
  return mx_ok(v);
}

static void jstr_into(MxVal j, char** buf, size_t* len, size_t* cap, int indent, int depth) {
  #define JAPPEND(s, n) do { size_t _n = (n); if (*len + _n + 1 > *cap) { while (*len + _n + 1 > *cap) *cap *= 2; *buf = (char*)realloc(*buf, *cap); } memcpy(*buf + *len, (s), _n); *len += _n; (*buf)[*len] = '\0'; } while(0)
  #define JSTR(s) JAPPEND((s), strlen(s))
  if (j.kind != MX_ENUM) { JSTR("null"); return; }
  MxEnum* e = (MxEnum*)j.as.ptr;
  switch (e->tag) {
    case 0: JSTR("null"); break;
    case 1: JSTR(e->args[0].as.b ? "true" : "false"); break;
    case 2: {
      char nb[64]; double d = e->args[0].as.f;
      if (d == floor(d) && fabs(d) < 1e15) snprintf(nb, sizeof(nb), "%.0f", d);
      else snprintf(nb, sizeof(nb), "%.15g", d);
      JSTR(nb);
      break;
    }
    case 3: {
      MxVal q = mx_display(e->args[0], true);
      MxStr* qs = (MxStr*)q.as.ptr;
      JAPPEND(qs->data, qs->len);
      mx_release(q);
      break;
    }
    case 4: {
      MxArr* a = (MxArr*)e->args[0].as.ptr;
      if (a->len == 0) { JSTR("[]"); break; }
      JSTR("[");
      for (size_t i = 0; i < a->len; i++) {
        if (i) JSTR(indent ? "," : ",");
        if (indent) { JSTR("\n"); for (int k = 0; k < (depth + 1) * indent; k++) JSTR(" "); }
        jstr_into(a->items[i], buf, len, cap, indent, depth + 1);
      }
      if (indent) { JSTR("\n"); for (int k = 0; k < depth * indent; k++) JSTR(" "); }
      JSTR("]");
      break;
    }
    case 5: {
      MxMap* m = (MxMap*)e->args[0].as.ptr;
      if (m->len == 0) { JSTR("{}"); break; }
      JSTR("{");
      bool first = true;
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (!m->slots[idx].occupied || m->slots[idx].deleted) continue;
        if (!first) JSTR(",");
        first = false;
        if (indent) { JSTR("\n"); for (int k = 0; k < (depth + 1) * indent; k++) JSTR(" "); }
        MxVal qk = mx_display(m->slots[idx].key, true);
        MxStr* qks = (MxStr*)qk.as.ptr;
        JAPPEND(qks->data, qks->len);
        mx_release(qk);
        JSTR(indent ? ": " : ":");
        jstr_into(m->slots[idx].val, buf, len, cap, indent, depth + 1);
      }
      if (indent) { JSTR("\n"); for (int k = 0; k < depth * indent; k++) JSTR(" "); }
      JSTR("}");
      break;
    }
    default: JSTR("null"); break;
  }
  #undef JAPPEND
  #undef JSTR
}

MxVal mx_std_json_stringify(MxVal j) {
  size_t cap = 64, len = 0; char* buf = (char*)malloc(cap); buf[0] = '\0';
  jstr_into(j, &buf, &len, &cap, 0, 0);
  MxVal out = mx_str_new(buf, len); free(buf); return out;
}
MxVal mx_std_json_pretty(MxVal j) {
  size_t cap = 64, len = 0; char* buf = (char*)malloc(cap); buf[0] = '\0';
  jstr_into(j, &buf, &len, &cap, 2, 0);
  MxVal out = mx_str_new(buf, len); free(buf); return out;
}
static void jenc_add(char** b, size_t* l, size_t* c, const char* s, size_t sl) {
  if (*l + sl + 1 > *c) { while (*l + sl + 1 > *c) *c *= 2; *b = (char*)realloc(*b, *c); }
  memcpy(*b + *l, s, sl); *l += sl; (*b)[*l] = '\0';
}
static void jenc_into(MxVal v, char** b, size_t* l, size_t* c) {
  switch (v.kind) {
    case MX_NIL: jenc_add(b, l, c, "null", 4); break;
    case MX_BOOL: jenc_add(b, l, c, v.as.b ? "true" : "false", v.as.b ? 4 : 5); break;
    case MX_INT: {
      char num[32]; snprintf(num, sizeof(num), "%lld", (long long)v.as.i);
      jenc_add(b, l, c, num, strlen(num));
      break;
    }
    case MX_FLOAT: {
      double d = v.as.f;
      if (!isfinite(d)) jenc_add(b, l, c, "null", 4);
      else {
        char num[64];
        if (d == floor(d) && fabs(d) < 1e15) snprintf(num, sizeof(num), "%.0f", d);
        else snprintf(num, sizeof(num), "%.16g", d);
        jenc_add(b, l, c, num, strlen(num));
      }
      break;
    }
    case MX_STR: {
      MxVal q = mx_display(v, true);
      MxStr* qs = (MxStr*)q.as.ptr;
      jenc_add(b, l, c, qs->data, qs->len);
      mx_release(q);
      break;
    }
    case MX_ARR: {
      MxArr* a = (MxArr*)v.as.ptr;
      jenc_add(b, l, c, "[", 1);
      for (size_t i = 0; i < a->len; i++) {
        if (i > 0) jenc_add(b, l, c, ",", 1);
        jenc_into(a->items[i], b, l, c);
      }
      jenc_add(b, l, c, "]", 1);
      break;
    }
    case MX_MAP: {
      MxMap* m = (MxMap*)v.as.ptr;
      jenc_add(b, l, c, "{", 1);
      bool first = true;
      for (size_t i = 0; i < m->order_len; i++) {
        size_t idx = m->order[i];
        if (!m->slots[idx].occupied || m->slots[idx].deleted) continue;
        if (!first) jenc_add(b, l, c, ",", 1);
        first = false;
        MxVal k = m->slots[idx].key;
        MxVal ks = (k.kind == MX_STR) ? mx_retain(k) : mx_display(k, false);
        MxVal qk = mx_display(ks, true);
        MxStr* qks = (MxStr*)qk.as.ptr;
        jenc_add(b, l, c, qks->data, qks->len);
        mx_release(qk); mx_release(ks);
        jenc_add(b, l, c, ":", 1);
        jenc_into(m->slots[idx].val, b, l, c);
      }
      jenc_add(b, l, c, "}", 1);
      break;
    }
    default: {
      MxVal s = mx_display(v, false);
      MxVal q = mx_display(s, true);
      MxStr* qs = (MxStr*)q.as.ptr;
      jenc_add(b, l, c, qs->data, qs->len);
      mx_release(q); mx_release(s);
      break;
    }
  }
}

MxVal mx_std_json_encode(MxVal v) {
  size_t cap = 64, len = 0; char* buf = (char*)malloc(cap); buf[0] = '\0';
  jenc_into(v, &buf, &len, &cap);
  MxVal out = mx_str_new(buf, len); free(buf); return out;
}

// ---- std.time ----
int64_t mx_std_time_nowMs(void) {
  struct timeval tv; gettimeofday(&tv, NULL);
  return (int64_t)tv.tv_sec * 1000LL + (int64_t)(tv.tv_usec / 1000);
}
double mx_std_time_monotonicMs(void) {
  struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec * 1000.0 + (double)ts.tv_nsec / 1e6;
}
MxVal mx_std_time_iso(int64_t ms) {
  time_t sec = (time_t)(ms / 1000);
  int rem = (int)(ms % 1000); if (rem < 0) rem += 1000;
  struct tm tm; gmtime_r(&sec, &tm);
  char buf[32];
  snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
           tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec, rem);
  return mx_str_new(buf, strlen(buf));
}

// ---- prelude extras ----
MxVal mx_std_repr(MxVal v) { return mx_display(v, true); }
MxVal mx_std_typeName(MxVal v) {
  const char* s = "Unknown";
  switch (v.kind) {
    case MX_NIL: s = "nil"; break;
    case MX_INT: s = "Int"; break;
    case MX_FLOAT: s = "Float"; break;
    case MX_BOOL: s = "Bool"; break;
    case MX_CHAR: s = "Char"; break;
    case MX_STR: s = "String"; break;
    case MX_ARR: s = "Array"; break;
    case MX_MAP: s = "Map"; break;
    case MX_SET: s = "Set"; break;
    case MX_TUPLE: s = "Tuple"; break;
    case MX_RANGE: s = "Range"; break;
    case MX_FN: s = "Fn"; break;
    case MX_ENUM: s = ((MxEnum*)v.as.ptr)->ename; break;
    case MX_OBJ: s = ((MxObj*)v.as.ptr)->vt->name; break;
    default: break;
  }
  return mx_str_new(s, strlen(s));
}
double mx_std_round(double v, int64_t digits) {
  if (digits <= 0) return round(v);
  double f = pow(10.0, (double)digits);
  return round(v * f) / f;
}
