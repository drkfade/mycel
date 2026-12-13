// Exact source patches applied to the pinned QuickJS-ng v0.18.0 quickjs.c by lite/build.mjs (M9). Each one replaces
// a string that must occur exactly once (the build fails loudly if upstream changes), and none changes JS semantics:
// they only add fast paths and a better hash. lite/qjs-patch-test.mjs checks them against Node on edge values.
//
// Why: Mycel compiles Int to BigInt. In QuickJS a BigInt that fits in int32 is an inline "short" BigInt, but the
// interpreter's fast paths only cover numbers, so every Int `<`, `+`, `%` went through the generic slow path
// (js_relational_slow / js_binary_arith_slow), and the int64 overflow guard (x > I64_MAX, a heap BigInt) always did.
// Separately, Map hashed an integer key from the high word of its double, times 3163: every small integer landed in
// one bucket, so a {Int: ...} map was a linear list (js_strict_eq2 was 40% of a profile).

const SHORT = 'JS_TAG_SHORT_BIG_INT';

// 1. Map key hash: finish with murmur3's fmix32 so small integer keys spread over the buckets.
const hashOld = `    return h ^ ctx->hash_seed ^ hash32(tag);
}

static JSMapRecord *map_find_record(`;
const hashNew = `    h = h ^ ctx->hash_seed ^ hash32(tag);
    /* mycel-lite: avalanche (fmix32); the bucket is the low bits and the float64 hash above leaves them 0 for small integers */
    h ^= h >> 16; h *= 0x85ebca6bu; h ^= h >> 13; h *= 0xc2b2ae35u; h ^= h >> 16;
    return h;
}

static JSMapRecord *map_find_record(`;

// 2. Comparisons: short BigInt pairs, float64 pairs, and short BigInt vs heap BigInt (a heap BigInt with >= 2 limbs is
// outside int32, so its sign decides the order and it never equals a short one).
const cmpOld = `                if (likely(JS_VALUE_IS_BOTH_INT(op1, op2))) {           \\
                    sp[-2] = js_bool(JS_VALUE_GET_INT(op1) binary_op JS_VALUE_GET_INT(op2)); \\
                    sp--;                                               \\
                } else {                                                \\`;
const cmpNew = `                if (likely(JS_VALUE_IS_BOTH_INT(op1, op2))) {           \\
                    sp[-2] = js_bool(JS_VALUE_GET_INT(op1) binary_op JS_VALUE_GET_INT(op2)); \\
                    sp--;                                               \\
                } else if (JS_VALUE_GET_TAG(op1) == ${SHORT} && JS_VALUE_GET_TAG(op2) == ${SHORT}) { \\
                    sp[-2] = js_bool(JS_VALUE_GET_SHORT_BIG_INT(op1) binary_op JS_VALUE_GET_SHORT_BIG_INT(op2)); \\
                    sp--;                                               \\
                } else if (JS_VALUE_IS_BOTH_FLOAT(op1, op2)) {          \\
                    sp[-2] = js_bool(JS_VALUE_GET_FLOAT64(op1) binary_op JS_VALUE_GET_FLOAT64(op2)); \\
                    sp--;                                               \\
                } else if (lite_short_vs_big(op1, op2) != 2) {          \\
                    sp[-2] = js_bool(lite_short_vs_big(op1, op2) binary_op 0); \\
                    JS_FreeValue(ctx, op1); JS_FreeValue(ctx, op2);     \\
                    sp--;                                               \\
                } else {                                                \\`;
const helperAnchor = `static JSValue __JS_NewShortBigInt(JSContext *ctx, int32_t d)
{
    (void)&ctx;
    return JS_MKVAL(JS_TAG_SHORT_BIG_INT, d);
}
`;
const helper = `${helperAnchor}
/* mycel-lite: order of a short BigInt against a normalized heap BigInt of >= 2 limbs (|v| >= 2^31): -1/1, or 2 when
   the pair is anything else. */
static inline int lite_short_vs_big(JSValueConst a, JSValueConst b)
{
    int ta = JS_VALUE_GET_TAG(a), tb = JS_VALUE_GET_TAG(b);
    if (ta == ${SHORT} && tb == JS_TAG_BIG_INT) {
        JSBigInt *p = JS_VALUE_GET_PTR(b);
        if (p->len < 2) return 2;
        return (js_slimb_t)p->tab[p->len - 1] < 0 ? 1 : -1;
    }
    if (ta == JS_TAG_BIG_INT && tb == ${SHORT}) {
        JSBigInt *p = JS_VALUE_GET_PTR(a);
        if (p->len < 2) return 2;
        return (js_slimb_t)p->tab[p->len - 1] < 0 ? -1 : 1;
    }
    return 2;
}
`;

// 3. +, -, *, % on two short BigInts: exact in int64; a result outside int32 becomes a heap BigInt (JS_NewBigInt64),
// % by zero keeps the slow path (it throws RangeError).
const arith = (op, expr, guard = '') => [
  `        CASE(${op}):
            {
                JSValue op1, op2;${op === 'OP_mul' ? '\n                double d;' : ''}
                op1 = sp[-2];
                op2 = sp[-1];
`,
  `        CASE(${op}):
            {
                JSValue op1, op2;${op === 'OP_mul' ? '\n                double d;' : ''}
                op1 = sp[-2];
                op2 = sp[-1];
                if (JS_VALUE_GET_TAG(op1) == ${SHORT} && JS_VALUE_GET_TAG(op2) == ${SHORT}${guard}) { /* mycel-lite */
                    int64_t a1 = JS_VALUE_GET_SHORT_BIG_INT(op1), a2 = JS_VALUE_GET_SHORT_BIG_INT(op2), r1 = ${expr};
                    if (r1 >= INT32_MIN && r1 <= INT32_MAX) sp[-2] = __JS_NewShortBigInt(ctx, (int32_t)r1);
                    else { sp[-2] = JS_NewBigInt64(ctx, r1); if (JS_IsException(sp[-2])) { sp--; goto exception; } }
                    sp--;
                    BREAK;
                }
`,
];

// 4. Backtraces: up to 200 frames (QuickJS stops at 64). Mycel sets Error.stackTraceLimit to 200 so a deep recursion
// panic reports "[repeated 198 times]" as under Node.
const btOld = '    JSCallSiteData csd[64];\n';
const btNew = '    JSCallSiteData csd[200]; /* mycel-lite: Error.stackTraceLimit 200, as Node */\n';

export const PATCHES = [
  ['backtrace depth', btOld, btNew],
  ['map hash mix', hashOld, hashNew],
  ['short/heap BigInt order helper', helperAnchor, helper],
  ['comparison fast paths', cmpOld, cmpNew],
  ['short BigInt +', ...arith('OP_add', 'a1 + a2')],
  ['short BigInt -', ...arith('OP_sub', 'a1 - a2')],
  ['short BigInt *', ...arith('OP_mul', 'a1 * a2')],
  ['short BigInt %', ...arith('OP_mod', 'a1 % a2', ' && JS_VALUE_GET_SHORT_BIG_INT(op2) != 0')],
];

export function patchQuickjs(src, only) {
  for (const [name, from, to] of PATCHES) {
    if (only && !only.includes(name)) continue;
    const at = src.indexOf(from);
    if (at < 0 || src.indexOf(from, at + 1) >= 0) throw new Error(`quickjs.c patch "${name}": anchor not found exactly once (QuickJS-ng changed?)`);
    src = src.slice(0, at) + to + src.slice(at + from.length);
  }
  return src;
}
