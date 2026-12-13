/* assist/c/m7.c — portable C99 int8 reference inference for the M7 Mycel correction model.
 * No malloc: the weights file is read once into a fixed static buffer at init; every activation buffer is static.
 * Bit-identical to forward() in lang/src/assist.ts (integer-only: int8 weights, int32/int64 accumulators, floor shifts).
 *
 *   cc -std=c99 -O2 -o m7 m7.c
 *   ./m7 weights.bin feats.bin > logits.txt      feats.bin: u32 n; then n x (u16 nf, u32 idx[nf]) — indices already mod B
 *
 * Budget target (owner, 10 Dec): ESP32-S3 with 8 MB PSRAM. WBUF holds the whole model (<= 4 MB); the gist (fixed 4096 counters
 * plus <= 256 names) and one candidate's features fit in the static buffers below.
 */
#include <stdio.h>
#include <stdint.h>
#include <string.h>

#define WMAX (4u * 1024u * 1024u + 512u * 1024u) /* model file, <= 4.5 MB incl. rule table */
#define DMAX 64
#define HMAX 128
#define OMAX 4
#define FMAX 512                                   /* features per candidate */
#define GIST_NG 4096
#define GIST_NAMES 256

static uint8_t WBUF[WMAX];
static uint8_t GIST_COUNTS[GIST_NG];               /* the gist's hashed n-gram counters (filled by the host) */
static uint8_t GIST_NAME_BYTES[GIST_NAMES * 40];   /* name table: len, bytes, count, kind, line */
static int32_t acc0[DMAX], h0[DMAX], h1[HMAX], logits[OMAX];
static uint32_t feats[FMAX];

typedef struct { uint32_t B, D, H, O; int32_t M0, S0, M1, S1; const int8_t *E, *W1, *W2; const uint8_t *b0, *b1, *b2; } Model;

static uint32_t rd32(const uint8_t *p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }
static int32_t rdi32(const uint8_t *p) { return (int32_t)rd32(p); }
/* floor(x / 2^s) for signed 64-bit x, without relying on implementation-defined right shifts of negatives */
static int64_t floor_shift(int64_t x, int32_t s) {
  int64_t d = (int64_t)1 << s;
  if (x >= 0) return x / d;
  return -((-x + d - 1) / d);
}
static int32_t clamp8(int64_t x) { return x > 127 ? 127 : x < -127 ? -127 : (int32_t)x; }

static int load(const char *path, Model *m) {
  FILE *f = fopen(path, "rb");
  size_t n, off;
  uint32_t h = 0x811c9dc5u, jlen;
  size_t i;
  if (!f) return -1;
  n = fread(WBUF, 1, WMAX, f);
  if (n == WMAX && fgetc(f) != EOF) { fclose(f); return -2; } /* too big for the budget */
  fclose(f);
  if (n < 64 || rd32(WBUF) != 0x5743374du || rd32(WBUF + 4) != 1u) return -3;
  for (i = 0; i + 4 < n; i++) { h ^= WBUF[i]; h *= 0x01000193u; }
  if (h != rd32(WBUF + n - 4)) return -4; /* corrupt file: the host falls back to the rules */
  m->B = rd32(WBUF + 8); m->D = rd32(WBUF + 12); m->H = rd32(WBUF + 16); m->O = rd32(WBUF + 20);
  m->M0 = rdi32(WBUF + 24); m->S0 = rdi32(WBUF + 28); m->M1 = rdi32(WBUF + 32); m->S1 = rdi32(WBUF + 36);
  if (m->D > DMAX || m->H > HMAX || m->O != OMAX) return -5;
  jlen = rd32(WBUF + 40);
  off = 44 + jlen; off = (off + 3) & ~(size_t)3;
  m->E = (const int8_t *)(WBUF + off); off += (size_t)m->B * m->D; off = (off + 3) & ~(size_t)3;
  m->b0 = WBUF + off; off += 4u * m->D;
  m->W1 = (const int8_t *)(WBUF + off); off += (size_t)m->H * m->D; off = (off + 3) & ~(size_t)3;
  m->b1 = WBUF + off; off += 4u * m->H;
  m->W2 = (const int8_t *)(WBUF + off); off += (size_t)m->O * m->H; off = (off + 3) & ~(size_t)3;
  m->b2 = WBUF + off; off += 4u * m->O;
  return off + 4 == n ? 0 : -6;
}

static void forward(const Model *m, const uint32_t *fx, uint32_t nf) {
  uint32_t k, d, j, o;
  memset(acc0, 0, sizeof acc0);
  for (k = 0; k < nf; k++) { const int8_t *row = m->E + (size_t)fx[k] * m->D; for (d = 0; d < m->D; d++) acc0[d] += row[d]; }
  for (d = 0; d < m->D; d++) { int64_t v = (int64_t)acc0[d] + rdi32(m->b0 + 4 * d); h0[d] = v > 0 ? clamp8(floor_shift(v * m->M0, m->S0)) : 0; }
  for (j = 0; j < m->H; j++) {
    int64_t a = rdi32(m->b1 + 4 * j);
    for (d = 0; d < m->D; d++) a += (int64_t)m->W1[j * m->D + d] * h0[d];
    h1[j] = a > 0 ? clamp8(floor_shift(a * m->M1, m->S1)) : 0;
  }
  for (o = 0; o < m->O; o++) {
    int64_t a = rdi32(m->b2 + 4 * o);
    for (j = 0; j < m->H; j++) a += (int64_t)m->W2[o * m->H + j] * h1[j];
    logits[o] = (int32_t)a;
  }
}

int main(int argc, char **argv) {
  Model m;
  FILE *f;
  uint8_t hdr[4];
  uint32_t n, c;
  int rc;
  if (argc < 3) { fprintf(stderr, "usage: m7 weights.bin feats.bin\n"); return 2; }
  rc = load(argv[1], &m);
  if (rc) { fprintf(stderr, "weights rejected (%d): fall back to rules\n", rc); return 3; }
  (void)GIST_COUNTS; (void)GIST_NAME_BYTES;
  f = fopen(argv[2], "rb");
  if (!f || fread(hdr, 1, 4, f) != 4) return 4;
  n = rd32(hdr);
  for (c = 0; c < n; c++) {
    uint8_t b2[2], b4[4];
    uint32_t nf, k;
    if (fread(b2, 1, 2, f) != 2) return 5;
    nf = (uint32_t)b2[0] | ((uint32_t)b2[1] << 8);
    if (nf > FMAX) return 6;
    for (k = 0; k < nf; k++) { if (fread(b4, 1, 4, f) != 4) return 7; feats[k] = rd32(b4); if (feats[k] >= m.B) return 8; }
    forward(&m, feats, nf);
    printf("%ld %ld %ld %ld\n", (long)logits[0], (long)logits[1], (long)logits[2], (long)logits[3]);
  }
  fclose(f);
  return 0;
}
