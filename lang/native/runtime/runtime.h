#ifndef MYCEL_NATIVE_RUNTIME_H
#define MYCEL_NATIVE_RUNTIME_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <setjmp.h>

typedef enum MxKind {
  MX_NIL = 0,
  MX_INT,
  MX_FLOAT,
  MX_BOOL,
  MX_CHAR,
  MX_STR,
  MX_ARR,
  MX_MAP,
  MX_SET,
  MX_TUPLE,
  MX_OBJ,
  MX_ENUM,
  MX_FN,
  MX_RANGE,
  MX_CELL,
  MX_GEN,
  MX_TASK,
} MxKind;

typedef struct MxHdr {
  uint32_t rc;
  uint16_t kind;
  uint16_t flags;
  uint32_t type_id;
  void (*drop)(void*);
} MxHdr;

typedef struct MxVal {
  uint16_t kind;
  union {
    int64_t i;
    double f;
    bool b;
    uint32_t c;
    MxHdr* ptr;
  } as;
} MxVal;

// ---- Constructors & RC ----
static inline MxVal mx_nil(void) { MxVal v = { MX_NIL, { .i = 0 } }; return v; }
static inline MxVal mx_int(int64_t i) { MxVal v = { MX_INT, { .i = i } }; return v; }
static inline MxVal mx_float(double f) { MxVal v = { MX_FLOAT, { .f = f } }; return v; }
static inline MxVal mx_bool(bool b) { MxVal v = { MX_BOOL, { .b = b } }; return v; }
static inline MxVal mx_char(uint32_t c) { MxVal v = { MX_CHAR, { .c = c } }; return v; }
static inline MxVal mx_ptr(uint16_t kind, void* p) { MxVal v = { kind, { .ptr = (MxHdr*)p } }; return v; }

static inline MxVal mx_retain(MxVal v) {
  if (v.kind >= MX_STR && v.as.ptr) {
    v.as.ptr->rc++;
  }
  return v;
}

void mx_release_slow(MxHdr* h);
static inline void mx_release(MxVal v) {
  if (v.kind >= MX_STR && v.as.ptr) {
    if (--v.as.ptr->rc == 0) mx_release_slow(v.as.ptr);
  }
}

void* mx_alloc(size_t size, uint16_t kind, uint32_t type_id, void (*drop)(void*));
void mx_panic(const char* fmt, ...) __attribute__((noreturn));

// ---- Unboxed Int/Float fast arithmetic ----
int64_t mx_add(int64_t a, int64_t b);
int64_t mx_sub(int64_t a, int64_t b);
int64_t mx_mul(int64_t a, int64_t b);
int64_t mx_idiv(int64_t a, int64_t b);
int64_t mx_imod(int64_t a, int64_t b);
int64_t mx_ipow(int64_t a, int64_t b);
int64_t mx_neg(int64_t a);
int64_t mx_shl(int64_t a, int64_t b);
int64_t mx_shr(int64_t a, int64_t b);
double mx_div(int64_t a, int64_t b);
double mx_fdiv(double a, double b);
double mx_fidiv(double a, double b);
double mx_fmod(double a, double b);

// ---- Boxed Arithmetic & Comparison ----
MxVal mx_val_add(MxVal a, MxVal b);
MxVal mx_val_sub(MxVal a, MxVal b);
MxVal mx_val_mul(MxVal a, MxVal b);
MxVal mx_val_div(MxVal a, MxVal b);
MxVal mx_val_pct_of(MxVal a, MxVal b);
MxVal mx_val_idiv(MxVal a, MxVal b);
MxVal mx_val_mod(MxVal a, MxVal b);
MxVal mx_val_pow(MxVal a, MxVal b);
MxVal mx_val_neg(MxVal a);
bool mx_eq(MxVal a, MxVal b);
int mx_cmp(MxVal a, MxVal b);
uint64_t mx_hash(MxVal v);

// ---- Strings ----
typedef struct MxStr {
  MxHdr hdr;
  size_t len;      // byte length
  size_t cp_len;   // cached codepoint length, or SIZE_MAX if unknown
  char* data;      // NUL-terminated UTF-8
} MxStr;

MxVal mx_str_new(const char* s, size_t len);
MxVal mx_str_lit(const char* s, size_t len);
MxVal mx_str_concat(MxVal a, MxVal b);
size_t mx_str_cplen(MxStr* s);
MxVal mx_str_index(MxVal s, int64_t idx);
MxVal mx_str_slice(MxVal s, MxVal range);
MxVal mx_str_extract(MxVal s, size_t nkinds, const char** kinds, MxVal filter, uint32_t piece_tid);
MxVal mx_display(MxVal v, bool quote);
MxVal mx_fmt_spec(MxVal v, const char* spec, bool debug);
void mx_print(MxVal v);
void mx_write(MxVal v);
void mx_print_int(int64_t a);
void mx_print_float(double a);
void mx_print_bool(bool a);
MxVal mx_input(MxVal prompt);

// ---- Mutable Cell (for captured vars) ----
typedef struct MxCell {
  MxHdr hdr;
  MxVal val;
} MxCell;
MxVal mx_cell_new(MxVal init);
MxVal mx_cell_get(MxVal cell);
void mx_cell_set(MxVal cell, MxVal val);

// ---- Arrays ----
typedef struct MxArr {
  MxHdr hdr;
  size_t len;
  size_t cap;
  MxVal* items;
} MxArr;

MxVal mx_arr_new(size_t cap);
MxVal mx_arr_from(size_t n, ...);
void mx_arr_push(MxVal arr, MxVal item);
MxVal mx_arr_pop(MxVal arr);
MxVal mx_arr_get(MxVal arr, int64_t idx);
void mx_arr_set(MxVal arr, int64_t idx, MxVal val);
MxVal mx_arr_slice(MxVal arr, MxVal range);
int64_t mx_len(MxVal v);

// ---- Tuples ----
typedef struct MxTuple {
  MxHdr hdr;
  size_t len;
  MxVal items[];
} MxTuple;

MxVal mx_tuple_new(size_t n, ...);
MxVal mx_tuple_get(MxVal t, size_t idx);

// ---- Ranges ----
typedef struct MxRange {
  MxHdr hdr;
  bool has_lo;
  bool has_hi;
  bool inc;
  int64_t lo;
  int64_t hi;
} MxRange;

MxVal mx_range_new(bool has_lo, int64_t lo, bool has_hi, int64_t hi, bool inc);

// ---- Maps ----
typedef struct MxMapEntry {
  MxVal key;
  MxVal val;
  uint64_t hash;
  bool occupied;
  bool deleted;
} MxMapEntry;

typedef struct MxMap {
  MxHdr hdr;
  size_t len;       // active entries
  size_t order_len; // entries in insertion-order list (may have deleted markers)
  size_t order_cap;
  size_t* order;    // slot indices in insertion order
  size_t cap;       // hash table bucket count (power of 2)
  MxMapEntry* slots;
} MxMap;

MxVal mx_map_new(void);
MxVal mx_map_from(size_t n, ...);
void mx_map_set(MxVal map, MxVal key, MxVal val);
MxVal mx_map_get(MxVal map, MxVal key); // returns nil if missing
MxVal mx_map_get_or(MxVal map, MxVal key, MxVal def);
bool mx_map_has(MxVal map, MxVal key);
bool mx_map_del(MxVal map, MxVal key);

// ---- Sets ----
typedef struct MxSet {
  MxHdr hdr;
  MxVal map; // backed by MxMap (key -> mx_bool(true)) to preserve insertion order!
} MxSet;

MxVal mx_set_new(void);
MxVal mx_set_from(size_t n, ...);
MxVal mx_set_from_arr(MxVal arr);
void mx_set_add(MxVal set, MxVal item);
bool mx_set_has(MxVal set, MxVal item);
bool mx_set_del(MxVal set, MxVal item);
MxVal mx_set_union(MxVal a, MxVal b);
MxVal mx_set_intersect(MxVal a, MxVal b);
MxVal mx_set_diff(MxVal a, MxVal b);

// ---- Closures / Functions ----
typedef MxVal (*MxFnPtr)(MxVal* env, size_t argc, MxVal* argv);
typedef struct MxClosure {
  MxHdr hdr;
  MxFnPtr fn;
  size_t env_len;
  MxVal env[];
} MxClosure;

MxVal mx_fn_new(MxFnPtr fn, size_t env_len, ...);
MxVal mx_fn_call(MxVal fn, size_t argc, MxVal* argv);

// ---- Objects & VTables ----
typedef struct MxVTable {
  uint32_t type_id;
  uint32_t parent_id;
  const char* name;
  const char* kind; // "class" or "struct"
  size_t field_count;
  const char* const* field_names;
  const uint32_t* ifaces;
  size_t iface_count;
  MxVal (*dispatch)(MxVal self, const char* method, size_t argc, MxVal* argv);
  MxVal (*get_prop)(MxVal self, const char* prop);
  void (*set_prop)(MxVal self, const char* prop, MxVal val);
  bool has_toString;
} MxVTable;

typedef struct MxObj {
  MxHdr hdr;
  const MxVTable* vt;
  MxVal fields[];
} MxObj;

MxVal mx_obj_new(const MxVTable* vt);
bool mx_is_instance(MxVal v, uint32_t type_id);
bool mx_implements(MxVal v, uint32_t iface_id);

// ---- Enums & Result ----
typedef struct MxEnum {
  MxHdr hdr;
  int32_t tag;
  int32_t argc;
  const char* ename;
  const char* tag_name;
  const char* const* field_names;
  MxVal args[];
} MxEnum;

MxVal mx_enum_new(uint32_t type_id, int32_t tag, const char* ename, const char* tag_name, const char* const* field_names, int32_t argc, ...);
MxVal mx_ok(MxVal v);
MxVal mx_err(MxVal e);
bool mx_is_ok(MxVal r);
bool mx_is_err(MxVal r);
MxVal mx_result_val(MxVal r);
MxVal mx_result_err(MxVal r);

// ---- Exceptions / Try / Scope Cleanup ----
typedef struct MxCleanupNode {
  MxVal* slot;
  struct MxCleanupNode* prev;
} MxCleanupNode;

typedef struct MxTryFrame {
  jmp_buf env;
  MxVal thrown;
  MxCleanupNode* cleanup_top;
  struct MxTryFrame* prev;
} MxTryFrame;

extern MxTryFrame* mx_try_top;
extern MxCleanupNode* mx_cleanup_top;

void mx_try_push(MxTryFrame* f);
void mx_try_pop(MxTryFrame* f);
void mx_throw(MxVal err) __attribute__((noreturn));
MxVal mx_force_unwrap(MxVal v);

static inline void mx_cleanup_push(MxCleanupNode* node, MxVal* slot) {
  node->slot = slot;
  node->prev = mx_cleanup_top;
  mx_cleanup_top = node;
}
static inline void mx_cleanup_pop(MxCleanupNode* node) {
  mx_cleanup_top = node->prev;
  mx_release(*node->slot);
  *node->slot = mx_nil();
}

// ---- Dynamic dispatch & builtin methods/functions ----
MxVal mx_method(MxVal recv, const char* name, size_t argc, MxVal* argv);
MxVal mx_get_prop(MxVal recv, const char* name);
void mx_set_prop(MxVal recv, const char* name, MxVal val);
MxVal mx_obj_with(MxVal recv, size_t n, const char** names, MxVal* vals);
MxVal mx_json_index(MxVal j, MxVal idx);
bool mx_in(MxVal item, MxVal container);
MxVal mx_iter_to_arr(MxVal container);
MxVal mx_range_to_arr(MxVal r);
MxVal mx_to_int(MxVal v);
MxVal mx_to_float(MxVal v);
MxVal mx_int_parse(MxVal s);
MxVal mx_float_parse(MxVal s);
MxVal mx_math_sqrt(double x);
MxVal mx_abs(MxVal v);
MxVal mx_min(MxVal a, MxVal b);
MxVal mx_max(MxVal a, MxVal b);
MxVal mx_sum(MxVal arr);
MxVal mx_sorted(MxVal arr);
MxVal mx_reversed(MxVal arr);
MxVal mx_enumerate(MxVal arr);
MxVal mx_zip(MxVal a, MxVal b);
bool mx_any(MxVal arr);
bool mx_all(MxVal arr);
MxVal mx_chr(int64_t cp);
int64_t mx_ord(MxVal s);
void mx_assert(bool cond, MxVal msg);
void mx_assert_eq(MxVal a, MxVal b, MxVal msg);

// ---- CLI args ----
extern int mx_argc;
extern char** mx_argv;
MxVal mx_args(void);

#endif
