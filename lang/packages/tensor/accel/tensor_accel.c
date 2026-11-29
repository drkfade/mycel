// Node-API only. All arrays have row-major layout and stay owned by JavaScript.
#include <Accelerate/Accelerate.h>
#include <limits.h>
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    napi_typedarray_type type;
    size_t length;
    void *data;
} View;

static bool view(napi_env env, napi_value value, View *out) {
    return napi_get_typedarray_info(env, value, &out->type, &out->length, &out->data, NULL, NULL) == napi_ok &&
           (out->type == napi_float32_array || out->type == napi_float64_array) && out->data;
}

static bool index_arg(napi_env env, napi_value value, size_t max, size_t *out) {
    double number;
    if (napi_get_value_double(env, value, &number) != napi_ok || !(number >= 0 && number <= (double)max)) return false;
    *out = (size_t)number;
    return (double)*out == number;
}

static bool fits(View v, size_t offset, size_t count) {
    return offset <= v.length && count <= v.length - offset;
}

static napi_value invalid(napi_env env, const char *message) {
    napi_throw_type_error(env, NULL, message);
    return NULL;
}

static napi_value undefined(napi_env env) {
    napi_value result;
    return napi_get_undefined(env, &result) == napi_ok ? result : NULL;
}

// Small f64 products use the same four-term groups as the JS loop. This keeps
// roundoff from compounding across hundreds of updates in narrow models.
static bool ordered_gemm(const double *a, const double *b, double *c, size_t m, size_t k, size_t n,
                         bool ta, bool tb, bool accumulate) {
    double *packed = NULL;
    if (tb) {
        packed = malloc(k * n * sizeof(*packed));
        if (!packed) return false;
        for (size_t p = 0; p < k; p++) {
            for (size_t j = 0; j < n; j++) packed[p * n + j] = b[j * k + p];
        }
        b = packed;
    }
    if (!accumulate) memset(c, 0, m * n * sizeof(*c));
    const size_t stride = ta ? m : 1;
    for (size_t i = 0; i < m; i++) {
        const double *arow = a + (ta ? i : i * k);
        double *crow = c + i * n;
        size_t p = 0;
        for (; p + 3 < k; p += 4) {
            const double a0 = arow[p * stride], a1 = arow[(p + 1) * stride];
            const double a2 = arow[(p + 2) * stride], a3 = arow[(p + 3) * stride];
            const double *b0 = b + p * n, *b1 = b0 + n, *b2 = b1 + n, *b3 = b2 + n;
            for (size_t j = 0; j < n; j++) crow[j] += a0 * b0[j] + a1 * b1[j] + a2 * b2[j] + a3 * b3[j];
        }
        for (; p < k; p++) {
            const double ap = arow[p * stride], *bp = b + p * n;
            for (size_t j = 0; j < n; j++) crow[j] += ap * bp[j];
        }
    }
    free(packed);
    return true;
}

// gemm(A, ao, B, bo, C, co, m, k, n, transposeA, transposeB, accumulate)
static napi_value gemm(napi_env env, napi_callback_info info) {
    napi_value args[12];
    size_t argc = 12, ao, bo, co, m, k, n;
    bool ta, tb, accumulate;
    View a, b, c;
    if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 12 ||
        !view(env, args[0], &a) || !view(env, args[2], &b) || !view(env, args[4], &c) ||
        a.type != b.type || a.type != c.type ||
        !index_arg(env, args[1], a.length, &ao) || !index_arg(env, args[3], b.length, &bo) ||
        !index_arg(env, args[5], c.length, &co) || !index_arg(env, args[6], INT_MAX, &m) ||
        !index_arg(env, args[7], INT_MAX, &k) || !index_arg(env, args[8], INT_MAX, &n) ||
        !m || !k || !n || !fits(a, ao, m * k) || !fits(b, bo, k * n) || !fits(c, co, m * n) ||
        napi_get_value_bool(env, args[9], &ta) != napi_ok || napi_get_value_bool(env, args[10], &tb) != napi_ok ||
        napi_get_value_bool(env, args[11], &accumulate) != napi_ok) {
        return invalid(env, "invalid tensor GEMM arguments");
    }
    const enum CBLAS_TRANSPOSE at = ta ? CblasTrans : CblasNoTrans, bt = tb ? CblasTrans : CblasNoTrans;
    const int lda = (int)(ta ? m : k), ldb = (int)(tb ? k : n);
    if (a.type == napi_float32_array) {
        cblas_sgemm(CblasRowMajor, at, bt, (int)m, (int)n, (int)k, 1,
                    (float *)a.data + ao, lda, (float *)b.data + bo, ldb, accumulate, (float *)c.data + co, (int)n);
    } else {
        const double *ap = (double *)a.data + ao, *bp = (double *)b.data + bo;
        double *cp = (double *)c.data + co;
        if (m * k <= (1u << 21) / n && ordered_gemm(ap, bp, cp, m, k, n, ta, tb, accumulate)) return undefined(env);
        cblas_dgemm(CblasRowMajor, at, bt, (int)m, (int)n, (int)k, 1, ap, lda, bp, ldb, accumulate, cp, (int)n);
    }
    return undefined(env);
}

enum BinaryOp { ADD, SUB, MUL };

static napi_value binary(napi_env env, napi_callback_info info) {
    napi_value args[4];
    size_t argc = 4, op;
    View a, b, c;
    if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 4 ||
        !view(env, args[0], &a) || !view(env, args[1], &b) || !view(env, args[2], &c) ||
        a.type != b.type || a.type != c.type || a.length != b.length || a.length != c.length ||
        !index_arg(env, args[3], MUL, &op)) {
        return invalid(env, "invalid tensor vector arguments");
    }
    if (!c.length) return undefined(env);
    if (a.type == napi_float32_array) {
        if (op == ADD) vDSP_vadd(a.data, 1, b.data, 1, c.data, 1, c.length);
        if (op == SUB) vDSP_vsub(b.data, 1, a.data, 1, c.data, 1, c.length);
        if (op == MUL) vDSP_vmul(a.data, 1, b.data, 1, c.data, 1, c.length);
    } else {
        if (op == ADD) vDSP_vaddD(a.data, 1, b.data, 1, c.data, 1, c.length);
        if (op == SUB) vDSP_vsubD(b.data, 1, a.data, 1, c.data, 1, c.length);
        if (op == MUL) vDSP_vmulD(a.data, 1, b.data, 1, c.data, 1, c.length);
    }
    return undefined(env);
}

static napi_value sum_f32(napi_env env, napi_callback_info info) {
    napi_value x, result;
    size_t argc = 1;
    View a;
    if (napi_get_cb_info(env, info, &argc, &x, NULL, NULL) != napi_ok || argc != 1 ||
        !view(env, x, &a) || a.type != napi_float32_array) {
        return invalid(env, "expected a Float32Array");
    }
    float sum = 0;
    if (a.length) vDSP_sve(a.data, 1, &sum, a.length);
    return napi_create_double(env, sum, &result) == napi_ok ? result : NULL;
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor properties[] = {
        { "gemm", NULL, gemm, NULL, NULL, NULL, napi_default, NULL },
        { "binary", NULL, binary, NULL, NULL, NULL, napi_default, NULL },
        { "sumF32", NULL, sum_f32, NULL, NULL, NULL, napi_default, NULL },
    };
    return napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]), properties) == napi_ok ? exports : NULL;
}
