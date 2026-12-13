#!/usr/bin/env python3
"""assist/train.py — train the M7 scorer on CPU (torch), quantise to int8, write the weights file src/assist.ts loads.

Model: hashed feature bag -> int8 embedding sum (D) -> ReLU -> D x H -> ReLU -> H x 4 logits [direct, ok, no, unsure].
Integer inference (see forward() in src/assist.ts and assist/c/m7.c): acc0 = sum E[f]; h0 = clamp(floor(relu(acc0+b0)*M0/2^S0));
acc1 = W1.h0 + b1; h1 = clamp(floor(relu(acc1)*M1/2^S1)); logits = W2.h1 + b2 (float logit = int / scale2).

usage: train.py --variant gist|nogist --B 65536 --D 32 --H 32 --out path.bin [--epochs 6] [--mode trace|direct]
"""
import argparse, glob, json, struct, sys, time
import numpy as np
import torch

ap = argparse.ArgumentParser()
ap.add_argument("--variant", default="gist")
ap.add_argument("--rows", default="/tmp/m7/rows")
ap.add_argument("--B", type=int, default=1 << 16)
ap.add_argument("--D", type=int, default=32)
ap.add_argument("--H", type=int, default=32)
ap.add_argument("--epochs", type=int, default=6)
ap.add_argument("--lr", type=float, default=3e-3)
ap.add_argument("--mode", default="trace")
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("--out", required=True)
ap.add_argument("--rules", default=None)
a = ap.parse_args()
torch.manual_seed(a.seed); np.random.seed(a.seed)
torch.set_num_threads(8)


def load(splits):
    G, Y, V, F, O = [], [], [], [], [0]
    for fi, p in enumerate(sorted(sum([glob.glob(f"{a.rows}/{sp}.{a.variant}.*.bin") for sp in splits], []))):
        b = open(p, "rb").read()
        off = 0
        while off < len(b):
            g, y, v, nf = struct.unpack_from("<IBBH", b, off); off += 8
            f = np.frombuffer(b, dtype="<u4", count=nf, offset=off); off += 4 * nf
            G.append((fi << 32) | g); Y.append(y); V.append(v); F.append(f); O.append(O[-1] + nf)
    F = np.concatenate(F).astype(np.int64) % a.B
    return np.array(G, dtype=np.int64), np.array(Y, dtype=np.float32), np.array(V, dtype=np.int64), F, np.array(O, dtype=np.int64)


t0 = time.time()
tr, dv = load(["train", "gtrain"]), load(["dev", "gdev"])
print(f"rows train {len(tr[0])} (pos {int(tr[1].sum())}) dev {len(dv[0])} (pos {int(dv[1].sum())}) load {time.time()-t0:.1f}s", flush=True)


class Net(torch.nn.Module):
    def __init__(s):
        super().__init__()
        s.E = torch.nn.EmbeddingBag(a.B, a.D, mode="sum")
        torch.nn.init.normal_(s.E.weight, std=0.05)
        s.b0 = torch.nn.Parameter(torch.zeros(a.D))
        s.l1 = torch.nn.Linear(a.D, a.H)
        s.l2 = torch.nn.Linear(a.H, 4)

    def forward(s, f, off, keep_h=False):
        h0 = torch.relu(s.E(f, off) + s.b0)
        h1 = torch.relu(s.l1(h0))
        out = s.l2(h1)
        return (out, h0, h1) if keep_h else out


net = Net()
opt = torch.optim.Adam(net.parameters(), lr=a.lr)
G, Y, V, F, O = tr
n = len(G)
pw = torch.tensor([1.0])
for ep in range(a.epochs):
    perm = np.random.permutation(n)
    tot = 0.0
    for i in range(0, n, 2048):
        idx = np.sort(perm[i:i + 2048])
        segs = [F[O[j]:O[j + 1]] for j in idx]
        off = torch.tensor(np.concatenate([[0], np.cumsum([len(x) for x in segs])[:-1]]), dtype=torch.long)
        f = torch.tensor(np.concatenate(segs), dtype=torch.long)
        out = net(f, off)
        y = torch.tensor(Y[idx]); v = torch.tensor(V[idx])
        loss = torch.nn.functional.binary_cross_entropy_with_logits(out[:, 0], y) + torch.nn.functional.cross_entropy(out[:, 1:], v)
        opt.zero_grad(); loss.backward(); opt.step()
        tot += loss.item() * len(idx)
    for g in opt.param_groups: g["lr"] *= 0.6
    print(f"epoch {ep} loss {tot/n:.4f} {time.time()-t0:.0f}s", flush=True)


def run_float(data):
    G, Y, V, F, O = data
    outs, h0s, h1s = [], [], []
    with torch.no_grad():
        for i in range(0, len(G), 8192):
            idx = np.arange(i, min(len(G), i + 8192))
            segs = [F[O[j]:O[j + 1]] for j in idx]
            off = torch.tensor(np.concatenate([[0], np.cumsum([len(x) for x in segs])[:-1]]), dtype=torch.long)
            o, h0, h1 = net(torch.tensor(np.concatenate(segs), dtype=torch.long), off, keep_h=True)
            outs.append(o.numpy()); h0s.append(h0.numpy()); h1s.append(h1.numpy())
    return np.concatenate(outs), np.concatenate(h0s), np.concatenate(h1s)


def group_top1(data, out, col):
    """Share of diagnostic groups with a positive candidate where that candidate ranks first."""
    G, Y = data[0], data[1]
    best = {}
    for i, g in enumerate(G):
        s = out[i, 0] if col == "direct" else out[i, 1] - np.logaddexp(out[i, 2], out[i, 3])
        if g not in best or s > best[g][0]: best[g] = (s, Y[i])
    haspos = {g for g, y in zip(G, Y) if y}
    return sum(1 for g in haspos if best[g][1]) / max(1, len(haspos))


fo, h0, h1 = run_float(dv)
print(f"dev float top1 direct {group_top1(dv, fo, 'direct'):.4f} trace {group_top1(dv, fo, 'trace'):.4f}", flush=True)

# ---------------- int8 quantisation (per-tensor, calibrated on train activations)
_, h0t, h1t = run_float((tr[0][:60000], tr[1][:60000], tr[2][:60000], tr[3], tr[4][:60001]))
E = net.E.weight.detach().numpy(); b0 = net.b0.detach().numpy()
W1 = net.l1.weight.detach().numpy(); b1 = net.l1.bias.detach().numpy()
W2 = net.l2.weight.detach().numpy(); b2 = net.l2.bias.detach().numpy()
s_e = np.abs(E).max() / 127; s_w1 = np.abs(W1).max() / 127; s_w2 = np.abs(W2).max() / 127
s_h0 = max(np.percentile(h0t, 99.99), 1e-6) / 127; s_h1 = max(np.percentile(h1t, 99.99), 1e-6) / 127
Eq = np.clip(np.round(E / s_e), -127, 127).astype(np.int8)
b0q = np.round(b0 / s_e).astype(np.int32)
W1q = np.clip(np.round(W1 / s_w1), -127, 127).astype(np.int8)
b1q = np.round(b1 / (s_w1 * s_h0)).astype(np.int32)
W2q = np.clip(np.round(W2 / s_w2), -127, 127).astype(np.int8)
b2q = np.round(b2 / (s_w2 * s_h1)).astype(np.int32)


def mult(r):
    S = 0
    while r * 2 ** (S + 1) < 32767 and S < 40: S += 1
    return int(round(r * 2 ** S)), S


M0, S0 = mult(s_e / s_h0)
M1, S1 = mult(s_w1 * s_h0 / s_h1)
scale2 = float(1.0 / (s_w2 * s_h1))


def run_int(data):
    G, Y, V, F, O = data
    outs = np.zeros((len(G), 4), dtype=np.int64)
    Ei = Eq.astype(np.int64)
    for i in range(0, len(G), 8192):
        idx = np.arange(i, min(len(G), i + 8192))
        acc = np.stack([Ei[F[O[j]:O[j + 1]]].sum(0) for j in idx]) + b0q
        h = np.where(acc > 0, np.clip(np.floor_divide(acc * M0, 2 ** S0), -127, 127), 0)
        a1 = h @ W1q.astype(np.int64).T + b1q
        h1 = np.where(a1 > 0, np.clip(np.floor_divide(a1 * M1, 2 ** S1), -127, 127), 0)
        outs[idx] = h1 @ W2q.astype(np.int64).T + b2q
    return outs


qo = run_int(dv)
print(f"dev int8 top1 direct {group_top1(dv, qo.astype(np.float64) / scale2, 'direct'):.4f} trace {group_top1(dv, qo.astype(np.float64) / scale2, 'trace'):.4f}", flush=True)

# ---------------- weights file
R = json.load(open(a.rules or __file__.replace("train.py", "data/rules.json")))
meta = {"rules": R["rules"], "vocab": R["vocab"], "meta": {"tau": 0.9, "tauTrace": 0.9, "mode": a.mode, "useGist": a.variant == "gist", "scale2": scale2,
        "version": f"m7-{a.variant}-B{a.B}-D{a.D}-H{a.H}"}}
js = json.dumps(meta, separators=(",", ":")).encode()
hdr = struct.pack("<IIIIIIiiiiI", 0x5743374d, 1, a.B, a.D, a.H, 4, M0, S0, M1, S1, len(js))
buf = bytearray(hdr + js)
pad = lambda: buf.extend(b"\0" * ((-len(buf)) % 4))
pad()
for arr in (Eq,):
    buf.extend(arr.tobytes()); pad()
buf.extend(b0q.astype("<i4").tobytes())
buf.extend(W1q.tobytes()); pad()
buf.extend(b1q.astype("<i4").tobytes())
buf.extend(W2q.tobytes()); pad()
buf.extend(b2q.astype("<i4").tobytes())
h = 0x811c9dc5
for x in bytes(buf):
    h ^= x; h = (h * 0x01000193) & 0xffffffff
buf.extend(struct.pack("<I", h))
open(a.out, "wb").write(bytes(buf))
params = a.B * a.D + a.D + a.D * a.H + a.H + a.H * 4 + 4
print(json.dumps({"out": a.out, "bytes": len(buf), "params": params, "M0": M0, "S0": S0, "M1": M1, "S1": S1, "scale2": scale2, "s": round(time.time() - t0)}))
