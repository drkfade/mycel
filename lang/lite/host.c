// Mycel light runtime host (M9): QuickJS-ng + the embedded Mycel bundle (lite/out/bundle.c, bytecode made by qjsc).
// `mycel run file.myc` needs ~6-10 MB here instead of ~74 MB under Node. Anything the light runtime cannot do
// (other commands, --npm, std.http client, sqlite, worker isolation...) re-executes the Node CLI with the same argv
// before the program starts (lite/shim.js decides; the decision is exact, from the compiled program's imports).
//
// The native helpers below are what QuickJS's qjs:std / qjs:os lack: UTF-8 <-> bytes, SHA-1/SHA-256, random bytes,
// errno names, TCP sockets (POSIX), a spawn with captured pipes (POSIX) and exec of the Node fallback.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <fcntl.h>
#include "quickjs.h"
#include "quickjs-libc.h"
#if defined(_WIN32)
#include <windows.h>
#include <process.h>
#include <io.h>
#include <bcrypt.h>
#else
#include <unistd.h>
#include <signal.h>
#include <poll.h>
#include <spawn.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <sys/time.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <arpa/inet.h>
extern char **environ;
#endif

extern const uint8_t qjsc_bundle[];
extern const uint32_t qjsc_bundle_size;
extern const uint8_t *const lite_mods[];
extern const uint32_t lite_mod_sizes[];
extern const uint32_t lite_mod_count;

static JSValue throw_errno(JSContext *ctx, int e) { return JS_NewInt32(ctx, -e); }

// ---------- UTF-8 ----------
static JSValue h_utf8_encode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t len;
    const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
    if (!s) return JS_EXCEPTION;
    JSValue ab = JS_NewArrayBufferCopy(ctx, (const uint8_t *)s, len);
    JS_FreeCString(ctx, s);
    return ab;
}
static JSValue h_utf8_decode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t size;
    uint8_t *buf = JS_GetArrayBuffer(ctx, &size, argv[0]);
    if (!buf) return JS_EXCEPTION;
    uint32_t off = 0, len = (uint32_t)size;
    if (argc > 1) JS_ToUint32(ctx, &off, argv[1]);
    if (argc > 2) JS_ToUint32(ctx, &len, argv[2]);
    if (off > size) off = (uint32_t)size;
    if (len > size - off) len = (uint32_t)(size - off);
    return JS_NewStringLen(ctx, (const char *)buf + off, len);
}

// ---------- SHA-1 / SHA-256 ----------
typedef struct { uint32_t h[8]; uint64_t n; uint8_t buf[64]; size_t used; int alg; } Sha;
#define ROR(x, n) (((x) >> (n)) | ((x) << (32 - (n))))
#define ROL(x, n) (((x) << (n)) | ((x) >> (32 - (n))))
static const uint32_t K256[64] = {
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,
    0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,
    0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,
    0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
static void sha_block(Sha *s, const uint8_t *p) {
    uint32_t w[80];
    for (int i = 0; i < 16; i++) w[i] = (uint32_t)p[4*i] << 24 | (uint32_t)p[4*i+1] << 16 | (uint32_t)p[4*i+2] << 8 | p[4*i+3];
    if (s->alg == 256) {
        for (int i = 16; i < 64; i++) {
            uint32_t s0 = ROR(w[i-15], 7) ^ ROR(w[i-15], 18) ^ (w[i-15] >> 3), s1 = ROR(w[i-2], 17) ^ ROR(w[i-2], 19) ^ (w[i-2] >> 10);
            w[i] = w[i-16] + s0 + w[i-7] + s1;
        }
        uint32_t a = s->h[0], b = s->h[1], c = s->h[2], d = s->h[3], e = s->h[4], f = s->h[5], g = s->h[6], h = s->h[7];
        for (int i = 0; i < 64; i++) {
            uint32_t t1 = h + (ROR(e, 6) ^ ROR(e, 11) ^ ROR(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i];
            uint32_t t2 = (ROR(a, 2) ^ ROR(a, 13) ^ ROR(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
            h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        s->h[0] += a; s->h[1] += b; s->h[2] += c; s->h[3] += d; s->h[4] += e; s->h[5] += f; s->h[6] += g; s->h[7] += h;
    } else {
        for (int i = 16; i < 80; i++) w[i] = ROL(w[i-3] ^ w[i-8] ^ w[i-14] ^ w[i-16], 1);
        uint32_t a = s->h[0], b = s->h[1], c = s->h[2], d = s->h[3], e = s->h[4];
        for (int i = 0; i < 80; i++) {
            uint32_t f, k;
            if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
            else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
            else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
            else { f = b ^ c ^ d; k = 0xca62c1d6; }
            uint32_t t = ROL(a, 5) + f + e + k + w[i];
            e = d; d = c; c = ROL(b, 30); b = a; a = t;
        }
        s->h[0] += a; s->h[1] += b; s->h[2] += c; s->h[3] += d; s->h[4] += e;
    }
}
static void sha_init(Sha *s, int alg) {
    static const uint32_t i256[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
    static const uint32_t i1[5] = {0x67452301,0xefcdab89,0x98badcfe,0x10325476,0xc3d2e1f0};
    memset(s, 0, sizeof *s); s->alg = alg;
    memcpy(s->h, alg == 256 ? i256 : i1, alg == 256 ? 32 : 20);
}
static void sha_update(Sha *s, const uint8_t *p, size_t n) {
    s->n += n;
    while (n) {
        size_t k = 64 - s->used; if (k > n) k = n;
        memcpy(s->buf + s->used, p, k); s->used += k; p += k; n -= k;
        if (s->used == 64) { sha_block(s, s->buf); s->used = 0; }
    }
}
static int sha_final(Sha *s, uint8_t *out) {
    uint64_t bits = s->n * 8; uint8_t pad = 0x80, z = 0, L[8];
    sha_update(s, &pad, 1);
    while (s->used != 56) sha_update(s, &z, 1);
    for (int i = 0; i < 8; i++) L[i] = (uint8_t)(bits >> (56 - 8 * i));
    sha_update(s, L, 8);
    int words = s->alg == 256 ? 8 : 5;
    for (int i = 0; i < words; i++) { out[4*i] = s->h[i] >> 24; out[4*i+1] = s->h[i] >> 16; out[4*i+2] = s->h[i] >> 8; out[4*i+3] = s->h[i]; }
    return words * 4;
}
// sha(alg, ArrayBuffer[]) -> ArrayBuffer digest
static JSValue h_sha(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t alg; JS_ToInt32(ctx, &alg, argv[0]);
    if (alg != 1 && alg != 256) return JS_ThrowTypeError(ctx, "unsupported hash");
    Sha s; sha_init(&s, alg);
    int64_t n = 0; JS_GetLength(ctx, argv[1], &n);
    for (int64_t i = 0; i < n; i++) {
        JSValue part = JS_GetPropertyInt64(ctx, argv[1], i);
        size_t size; uint8_t *buf = JS_GetArrayBuffer(ctx, &size, part);
        if (buf) sha_update(&s, buf, size);
        JS_FreeValue(ctx, part);
        if (!buf) return JS_EXCEPTION;
    }
    uint8_t out[32]; int len = sha_final(&s, out);
    return JS_NewArrayBufferCopy(ctx, out, len);
}

// ---------- random ----------
static JSValue h_random_bytes(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    uint32_t n; JS_ToUint32(ctx, &n, argv[0]);
    uint8_t *b = malloc(n ? n : 1);
    if (!b) return JS_ThrowOutOfMemory(ctx);
#if defined(_WIN32)
    if (BCryptGenRandom(NULL, b, n, BCRYPT_USE_SYSTEM_PREFERRED_RNG) != 0) { free(b); return JS_ThrowInternalError(ctx, "no system random source"); }
#elif defined(__APPLE__) || defined(__FreeBSD__) || defined(__OpenBSD__)
    arc4random_buf(b, n);
#else
    FILE *f = fopen("/dev/urandom", "rb");
    if (!f || fread(b, 1, n, f) != n) { if (f) fclose(f); free(b); return JS_ThrowInternalError(ctx, "no system random source"); }
    fclose(f);
#endif
    JSValue ab = JS_NewArrayBufferCopy(ctx, b, n);
    free(b);
    return ab;
}

// ---------- errno ----------
static JSValue h_errno_name(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t e; JS_ToInt32(ctx, &e, argv[0]); if (e < 0) e = -e;
    const char *n = NULL;
    switch (e) {
    case ENOENT: n = "ENOENT"; break; case EACCES: n = "EACCES"; break; case EEXIST: n = "EEXIST"; break;
    case ENOTDIR: n = "ENOTDIR"; break; case EISDIR: n = "EISDIR"; break; case ENOTEMPTY: n = "ENOTEMPTY"; break;
    case EPERM: n = "EPERM"; break; case EBADF: n = "EBADF"; break; case EINVAL: n = "EINVAL"; break;
    case EMFILE: n = "EMFILE"; break; case ENOSPC: n = "ENOSPC"; break; case EROFS: n = "EROFS"; break;
    case EAGAIN: n = "EAGAIN"; break; case EPIPE: n = "EPIPE"; break; case ELOOP: n = "ELOOP"; break;
    case ENAMETOOLONG: n = "ENAMETOOLONG"; break; case EXDEV: n = "EXDEV"; break; case EBUSY: n = "EBUSY"; break;
#if !defined(_WIN32)
    case EADDRINUSE: n = "EADDRINUSE"; break; case ECONNRESET: n = "ECONNRESET"; break; case ETIMEDOUT: n = "ETIMEDOUT"; break;
    case EADDRNOTAVAIL: n = "EADDRNOTAVAIL"; break; case ECONNREFUSED: n = "ECONNREFUSED"; break;
#endif
    }
    if (!n) { char tmp[16]; snprintf(tmp, sizeof tmp, "E%d", e); return JS_NewString(ctx, tmp); }
    return JS_NewString(ctx, n);
}
static JSValue h_strerror(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t e; JS_ToInt32(ctx, &e, argv[0]); if (e < 0) e = -e;
    return JS_NewString(ctx, strerror(e));
}

// ---------- exec the Node fallback (argv array) ----------
static JSValue h_exec(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int64_t n = 0; JS_GetLength(ctx, argv[0], &n);
    if (n < 1 || n > 4096) return JS_ThrowTypeError(ctx, "exec: bad argv");
    char **av = calloc((size_t)n + 1, sizeof(char *));
    for (int64_t i = 0; i < n; i++) {
        JSValue v = JS_GetPropertyInt64(ctx, argv[0], i);
        const char *s = JS_ToCString(ctx, v);
        JS_FreeValue(ctx, v);
        av[i] = strdup(s ? s : "");
        if (s) JS_FreeCString(ctx, s);
    }
    fflush(stdout); fflush(stderr);
#if defined(_WIN32)
    // _spawnv joins argv with spaces: quote each argument the way CommandLineToArgvW / the MSVC CRT will split it
    for (int64_t i = 0; i < n; i++) {
        const char *a = av[i];
        if (*a && !strpbrk(a, " \t\n\v\"")) continue;
        size_t len = strlen(a), k = 0;
        char *q = malloc(len * 2 + 3);
        q[k++] = '"';
        for (size_t j = 0; ; j++) {
            size_t bs = 0;
            while (a[j] == '\\') { bs++; j++; }
            if (!a[j]) { for (size_t b = 0; b < bs * 2; b++) q[k++] = '\\'; break; }
            if (a[j] == '"') { for (size_t b = 0; b < bs * 2 + 1; b++) q[k++] = '\\'; q[k++] = '"'; }
            else { for (size_t b = 0; b < bs; b++) q[k++] = '\\'; q[k++] = a[j]; }
        }
        q[k++] = '"'; q[k] = 0;
        free(av[i]); av[i] = q;
    }
    intptr_t rc = _spawnv(_P_WAIT, av[0], (const char *const *)av);
    if (rc == -1) return throw_errno(ctx, errno);
    exit((int)rc);
#else
    execv(av[0], av);
    int e = errno;
    for (int64_t i = 0; i < n; i++) free(av[i]);
    free(av);
    return throw_errno(ctx, e);
#endif
}

#if !defined(_WIN32)
// ---------- TCP (POSIX; Windows sockets are not CRT fds, so the Windows light runtime falls back to Node) ----------
static int set_nonblock(int fd) { int fl = fcntl(fd, F_GETFL); return fcntl(fd, F_SETFL, fl | O_NONBLOCK); }
// listen(host, port) -> fd or -errno
static JSValue h_listen(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *host = JS_ToCString(ctx, argv[0]); int32_t port; JS_ToInt32(ctx, &port, argv[1]);
    struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons((uint16_t)port);
    int ok = inet_pton(AF_INET, host ? host : "127.0.0.1", &a.sin_addr);
    if (host) JS_FreeCString(ctx, host);
    if (ok != 1) return throw_errno(ctx, EINVAL);
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return throw_errno(ctx, errno);
    int one = 1; setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
    if (bind(fd, (struct sockaddr *)&a, sizeof a) < 0 || listen(fd, 128) < 0) { int e = errno; close(fd); return throw_errno(ctx, e); }
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    set_nonblock(fd);
    return JS_NewInt32(ctx, fd);
}
static JSValue h_local_port(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t fd; JS_ToInt32(ctx, &fd, argv[0]);
    struct sockaddr_in a; socklen_t l = sizeof a;
    if (getsockname(fd, (struct sockaddr *)&a, &l) < 0) return throw_errno(ctx, errno);
    return JS_NewInt32(ctx, ntohs(a.sin_port));
}
static JSValue h_accept(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t fd; JS_ToInt32(ctx, &fd, argv[0]);
    int c = accept(fd, NULL, NULL);
    if (c < 0) return throw_errno(ctx, errno);
    fcntl(c, F_SETFD, FD_CLOEXEC);
#ifdef SO_NOSIGPIPE
    int one = 1; setsockopt(c, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
#endif
    set_nonblock(c);
    return JS_NewInt32(ctx, c);
}
// recv(fd) -> ArrayBuffer, null at end of stream, or -errno
static JSValue h_recv(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t fd; JS_ToInt32(ctx, &fd, argv[0]);
    uint8_t buf[65536];
    ssize_t n = recv(fd, buf, sizeof buf, 0);
    if (n < 0) return throw_errno(ctx, errno);
    if (n == 0) return JS_NULL;
    return JS_NewArrayBufferCopy(ctx, buf, (size_t)n);
}
// send(fd, ArrayBuffer, offset) -> bytes written or -errno
static JSValue h_send(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t fd; JS_ToInt32(ctx, &fd, argv[0]); uint32_t off = 0; if (argc > 2) JS_ToUint32(ctx, &off, argv[2]);
    size_t size; uint8_t *buf = JS_GetArrayBuffer(ctx, &size, argv[1]);
    if (!buf) return JS_EXCEPTION;
    if (off >= size) return JS_NewInt32(ctx, 0);
#ifdef MSG_NOSIGNAL
    ssize_t n = send(fd, buf + off, size - off, MSG_NOSIGNAL);
#else
    ssize_t n = send(fd, buf + off, size - off, 0);
#endif
    if (n < 0) return throw_errno(ctx, errno);
    return JS_NewInt64(ctx, n);
}

// ---------- spawnSync with captured stdout/stderr (POSIX) ----------
// spawnSync(file, argv[], env[] | null, inputArrayBuffer, timeoutMs, maxBuffer) -> {status, signal, stdout, stderr, error}
static JSValue h_spawn_sync(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *file = JS_ToCString(ctx, argv[0]);
    int64_t na = 0; JS_GetLength(ctx, argv[1], &na);
    char **av = calloc((size_t)na + 2, sizeof(char *));
    av[0] = strdup(file);
    for (int64_t i = 0; i < na; i++) { JSValue v = JS_GetPropertyInt64(ctx, argv[1], i); const char *s = JS_ToCString(ctx, v); av[i + 1] = strdup(s ? s : ""); if (s) JS_FreeCString(ctx, s); JS_FreeValue(ctx, v); }
    char **ev = NULL;
    if (!JS_IsNull(argv[2])) {
        int64_t ne = 0; JS_GetLength(ctx, argv[2], &ne);
        ev = calloc((size_t)ne + 1, sizeof(char *));
        for (int64_t i = 0; i < ne; i++) { JSValue v = JS_GetPropertyInt64(ctx, argv[2], i); const char *s = JS_ToCString(ctx, v); ev[i] = strdup(s ? s : ""); if (s) JS_FreeCString(ctx, s); JS_FreeValue(ctx, v); }
    }
    size_t in_len = 0; uint8_t *in = JS_GetArrayBuffer(ctx, &in_len, argv[3]);
    double timeout_ms = 0; JS_ToFloat64(ctx, &timeout_ms, argv[4]);
    double max_buf = 5e6; if (argc > 5) JS_ToFloat64(ctx, &max_buf, argv[5]);
    JSValue res = JS_NewObject(ctx);
    int pin[2], pout[2], perr[2];
    pipe(pin); pipe(pout); pipe(perr);
    posix_spawn_file_actions_t fa; posix_spawn_file_actions_init(&fa);
    posix_spawn_file_actions_adddup2(&fa, pin[0], 0); posix_spawn_file_actions_adddup2(&fa, pout[1], 1); posix_spawn_file_actions_adddup2(&fa, perr[1], 2);
    int fds[6] = {pin[0], pin[1], pout[0], pout[1], perr[0], perr[1]};
    for (int i = 0; i < 6; i++) posix_spawn_file_actions_addclose(&fa, fds[i]);
    pid_t pid; int rc = posix_spawnp(&pid, file, &fa, NULL, av, ev ? ev : environ);
    posix_spawn_file_actions_destroy(&fa);
    close(pin[0]); close(pout[1]); close(perr[1]);
    char *ob = NULL, *eb = NULL; size_t ol = 0, el = 0;
    if (rc != 0) {
        close(pin[1]); close(pout[0]); close(perr[0]);
        JS_SetPropertyStr(ctx, res, "error", JS_NewInt32(ctx, rc));
        goto out;
    }
    {
        signal(SIGPIPE, SIG_IGN);
        set_nonblock(pin[1]);
        size_t in_off = 0; int in_open = 1, o_open = 1, e_open = 1, timed_out = 0, over = 0;
        if (!in || in_len == 0) { close(pin[1]); in_open = 0; }
        struct timeval t0; gettimeofday(&t0, NULL);
        while (o_open || e_open) {
            struct pollfd p[3]; int np = 0, io = -1, oo = -1, eo = -1;
            if (in_open) { p[np].fd = pin[1]; p[np].events = POLLOUT; io = np++; }
            if (o_open) { p[np].fd = pout[0]; p[np].events = POLLIN; oo = np++; }
            if (e_open) { p[np].fd = perr[0]; p[np].events = POLLIN; eo = np++; }
            int wait = -1;
            if (timeout_ms > 0) {
                struct timeval t; gettimeofday(&t, NULL);
                double el_ms = (t.tv_sec - t0.tv_sec) * 1e3 + (t.tv_usec - t0.tv_usec) / 1e3;
                if (el_ms >= timeout_ms) { timed_out = 1; break; }
                wait = (int)(timeout_ms - el_ms) + 1;
            }
            int r = poll(p, np, wait);
            if (r < 0) { if (errno == EINTR) continue; break; }
            if (io >= 0 && p[io].revents) {
                ssize_t w = write(pin[1], in + in_off, in_len - in_off);
                if (w > 0) in_off += (size_t)w;
                if (w < 0 && errno != EAGAIN) in_off = in_len;
                if (in_off >= in_len) { close(pin[1]); in_open = 0; }
            }
            char tmp[65536];
            if (oo >= 0 && p[oo].revents) { ssize_t k = read(pout[0], tmp, sizeof tmp); if (k <= 0) { close(pout[0]); o_open = 0; } else { ob = realloc(ob, ol + k); memcpy(ob + ol, tmp, k); ol += k; } }
            if (eo >= 0 && p[eo].revents) { ssize_t k = read(perr[0], tmp, sizeof tmp); if (k <= 0) { close(perr[0]); e_open = 0; } else { eb = realloc(eb, el + k); memcpy(eb + el, tmp, k); el += k; } }
            if (ol > max_buf || el > max_buf) { over = 1; break; }
        }
        if (in_open) close(pin[1]);
        if (o_open) close(pout[0]);
        if (e_open) close(perr[0]);
        if (timed_out || over) kill(pid, SIGTERM);
        int st = 0; while (waitpid(pid, &st, 0) < 0 && errno == EINTR) {}
        if (timed_out) JS_SetPropertyStr(ctx, res, "error", JS_NewInt32(ctx, ETIMEDOUT));
        if (over) JS_SetPropertyStr(ctx, res, "error", JS_NewInt32(ctx, ENOBUFS));
        if (WIFEXITED(st)) JS_SetPropertyStr(ctx, res, "status", JS_NewInt32(ctx, WEXITSTATUS(st)));
        else { JS_SetPropertyStr(ctx, res, "status", JS_NULL); JS_SetPropertyStr(ctx, res, "signal", JS_NewInt32(ctx, WTERMSIG(st))); }
    }
    JS_SetPropertyStr(ctx, res, "stdout", JS_NewArrayBufferCopy(ctx, (uint8_t *)(ob ? ob : ""), ol));
    JS_SetPropertyStr(ctx, res, "stderr", JS_NewArrayBufferCopy(ctx, (uint8_t *)(eb ? eb : ""), el));
out:
    free(ob); free(eb);
    for (int64_t i = 0; i < na + 1; i++) free(av[i]);
    free(av);
    if (ev) { for (char **e = ev; *e; e++) free(*e); free(ev); }
    JS_FreeCString(ctx, file);
    return res;
}
#endif

// evalScript(code, filename): vm.Script(...).runInThisContext() with the file name kept for stack traces (ply:bundle)
static JSValue h_eval(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t len; const char *code = JS_ToCStringLen(ctx, &len, argv[0]);
    if (!code) return JS_EXCEPTION;
    const char *name = JS_ToCString(ctx, argv[1]);
    JSValue r = JS_Eval(ctx, code, len, name ? name : "<eval>", JS_EVAL_TYPE_GLOBAL);
    JS_FreeCString(ctx, code); if (name) JS_FreeCString(ctx, name);
    return r;
}

// loadModule(i): read module i's bytecode (embedded by build.mjs) and evaluate it to its wrapper function
static JSValue h_load_module(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    uint32_t i; if (JS_ToUint32(ctx, &i, argv[0]) || i >= lite_mod_count) return JS_ThrowRangeError(ctx, "no such module");
    JSValue f = JS_ReadObject(ctx, lite_mods[i], lite_mod_sizes[i], JS_READ_OBJ_BYTECODE);
    if (JS_IsException(f)) return f;
    return JS_EvalFunction(ctx, f);
}

static JSValue h_rss(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    JSMemoryUsage m; JS_ComputeMemoryUsage(JS_GetRuntime(ctx), &m);
    return JS_NewFloat64(ctx, (double)m.malloc_size);
}

static const JSCFunctionListEntry host_funcs[] = {
    JS_CFUNC_DEF("utf8Encode", 1, h_utf8_encode),
    JS_CFUNC_DEF("utf8Decode", 3, h_utf8_decode),
    JS_CFUNC_DEF("sha", 2, h_sha),
    JS_CFUNC_DEF("randomBytes", 1, h_random_bytes),
    JS_CFUNC_DEF("errnoName", 1, h_errno_name),
    JS_CFUNC_DEF("strerror", 1, h_strerror),
    JS_CFUNC_DEF("exec", 1, h_exec),
    JS_CFUNC_DEF("heapBytes", 0, h_rss),
    JS_CFUNC_DEF("evalScript", 2, h_eval),
    JS_CFUNC_DEF("loadModule", 1, h_load_module),
#if !defined(_WIN32)
    JS_CFUNC_DEF("listen", 2, h_listen),
    JS_CFUNC_DEF("localPort", 1, h_local_port),
    JS_CFUNC_DEF("accept", 1, h_accept),
    JS_CFUNC_DEF("recv", 1, h_recv),
    JS_CFUNC_DEF("send", 3, h_send),
    JS_CFUNC_DEF("spawnSync", 6, h_spawn_sync),
#endif
};


// ---------- MYCEL_LITE_SAMPLE=1: a crude sampling profiler (development aid) ----------
// QuickJS calls the interrupt handler every ~10k bytecodes; each call records the top two JS frames.
static JSContext *sample_ctx;
#define NSAMP 4096
static struct { char *key; int n; } samples[NSAMP];
static int sample_total;
static int sample_handler(JSContext *cx, void *opaque) {
    static int busy;
    if (busy || !sample_ctx) return 0;
    busy = 1;
    JSValue e = JS_NewError(sample_ctx), st = JS_GetPropertyStr(sample_ctx, e, "stack");
    const char *s = JS_ToCString(sample_ctx, st);
    if (s) {
        char key[256]; const char *a = s; int lines = 0; size_t k = 0;
        while (*a && lines < 2 && k < sizeof key - 2) { if (*a == '\n') { lines++; if (lines < 2) key[k++] = '|'; } else if (*a != ' ') key[k++] = *a; a++; }
        key[k] = 0;
        unsigned h = 5381; for (char *c = key; *c; c++) h = h * 33 + (unsigned char)*c;
        for (unsigned i = 0; i < NSAMP; i++) { unsigned j = (h + i) % NSAMP;
            if (!samples[j].key) { samples[j].key = strdup(key); samples[j].n = 1; break; }
            if (!strcmp(samples[j].key, key)) { samples[j].n++; break; } }
        sample_total++;
        JS_FreeCString(sample_ctx, s);
    }
    JS_FreeValue(sample_ctx, st); JS_FreeValue(sample_ctx, e);
    busy = 0;
    return 0;
}
static void sample_dump(void) {
    if (!sample_total) return;
    fprintf(stderr, "lite samples: %d\n", sample_total);
    for (int r = 0; r < 30; r++) { int best = -1; for (int j = 0; j < NSAMP; j++) if (samples[j].key && samples[j].n > 0 && (best < 0 || samples[j].n > samples[best].n)) best = j;
        if (best < 0) break; fprintf(stderr, "%6d %5.1f%%  %s\n", samples[best].n, 100.0 * samples[best].n / sample_total, samples[best].key); samples[best].n = -samples[best].n; }
}

// Unhandled rejections go to process.__rejection(promise, reason, handled) (shim.js emits Node's events).
static void rejection_tracker(JSContext *ctx, JSValueConst promise, JSValueConst reason, bool is_handled, void *opaque) {
    JSValue g = JS_GetGlobalObject(ctx), proc = JS_GetPropertyStr(ctx, g, "process"), fn = JS_GetPropertyStr(ctx, proc, "__rejection");
    if (JS_IsFunction(ctx, fn)) {
        JSValue args[3] = {JS_DupValue(ctx, promise), JS_DupValue(ctx, reason), JS_NewBool(ctx, is_handled)};
        JSValue r = JS_Call(ctx, fn, proc, 3, args);
        if (JS_IsException(r)) js_std_dump_error(ctx);
        JS_FreeValue(ctx, r);
        for (int i = 0; i < 3; i++) JS_FreeValue(ctx, args[i]);
    }
    JS_FreeValue(ctx, fn); JS_FreeValue(ctx, proc); JS_FreeValue(ctx, g);
}

static int call_process(JSContext *ctx, const char *name) {
    JSValue g = JS_GetGlobalObject(ctx), proc = JS_GetPropertyStr(ctx, g, "process"), fn = JS_GetPropertyStr(ctx, proc, name);
    int32_t out = 0;
    if (JS_IsFunction(ctx, fn)) {
        JSValue r = JS_Call(ctx, fn, proc, 0, NULL);
        if (JS_IsException(r)) { js_std_dump_error(ctx); out = -1; }
        else JS_ToInt32(ctx, &out, r);
        JS_FreeValue(ctx, r);
    }
    JS_FreeValue(ctx, fn); JS_FreeValue(ctx, proc); JS_FreeValue(ctx, g);
    return out;
}

int main(int argc, char **argv) {
    JSRuntime *rt = JS_NewRuntime();
    if (!rt) { fprintf(stderr, "mycel: cannot start the light runtime\n"); return 70; }
    // Deep Mycel recursion needs a real stack (Node allows ~10k frames); the build links an 8 MB main stack on Windows.
    JS_SetMaxStackSize(rt, 7 * 1024 * 1024);
    js_std_set_worker_new_context_func(NULL);
    js_std_init_handlers(rt);
    JSContext *ctx = JS_NewContext(rt);
    if (!ctx) { fprintf(stderr, "mycel: cannot start the light runtime\n"); return 70; }
    JS_SetModuleLoaderFunc2(rt, NULL, js_module_loader, js_module_check_attributes, NULL);
    JS_SetHostPromiseRejectionTracker(rt, rejection_tracker, NULL);
    js_init_module_std(ctx, "qjs:std");
    js_init_module_os(ctx, "qjs:os");
    js_std_add_helpers(ctx, argc, argv);
    if (getenv("MYCEL_LITE_SAMPLE")) { sample_ctx = ctx; JS_SetInterruptHandler(rt, sample_handler, NULL); atexit(sample_dump); }
    JSValue g = JS_GetGlobalObject(ctx), h = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, h, host_funcs, sizeof host_funcs / sizeof host_funcs[0]);
#if defined(_WIN32)
    JS_SetPropertyStr(ctx, h, "O_BINARY", JS_NewInt32(ctx, _O_BINARY));
#else
    JS_SetPropertyStr(ctx, h, "O_BINARY", JS_NewInt32(ctx, 0));
#endif
    JS_SetPropertyStr(ctx, g, "__h", h);
    JS_FreeValue(ctx, g);
    const char *imports = "import * as std from 'qjs:std'; import * as os from 'qjs:os'; globalThis.std = std; globalThis.os = os;";
    JSValue v = JS_Eval(ctx, imports, strlen(imports), "<lite>", JS_EVAL_TYPE_MODULE);
    if (JS_IsException(v)) { js_std_dump_error(ctx); return 70; }
    v = js_std_await(ctx, v);
    JS_FreeValue(ctx, v);
    js_std_eval_binary(ctx, qjsc_bundle, qjsc_bundle_size, 0);
    // Node's event loop: run until idle; then 'beforeExit' listeners may schedule more work (cli.ts uses it to report
    // a deadlocked program).
    for (;;) {
        if (js_std_loop(ctx)) { fflush(stdout); js_std_dump_error(ctx); fflush(stderr); exit(1); }  // an uncaught throw in a timer/IO callback: Node prints it and exits 1
        int be = call_process(ctx, "__beforeExit");
        if (be <= 0 || (be == 2 && !JS_IsJobPending(rt))) break;
    }
    int code = call_process(ctx, "__exitCode");
    fflush(stdout); fflush(stderr);
    // exit(), not JS_FreeRuntime: the heap is not freed object by object (Node does not either); atexit handlers still run.
    exit(code < 0 ? 70 : code);
}
