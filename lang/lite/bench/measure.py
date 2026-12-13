"""M9 RAM/time comparison: peak RSS (macOS /usr/bin/time -l) and wall time, median of N runs, for
python3 vs `mycel run` on Node (bin/mycel) vs the light runtime (lite/out/mycel).

  python3 lang/lite/bench/measure.py [--runs 5] [--json out.json] [--skip-node]

Scripts run in a scratch directory holding orders.json. The web pair is started, sent 300 requests
(GET /, GET /api/notes, GET /hello/x, POST /notes, round robin, one connection each), then stopped with
SIGTERM; its RSS is the peak over the whole life, its time is the 300 requests' wall time."""
import json, os, re, shutil, signal, socket, statistics, subprocess, sys, tempfile, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
LANG = os.path.dirname(os.path.dirname(HERE))
LITE = os.environ.get("MYCEL_LITE_BIN", os.path.join(LANG, "lite", "out", "mycel"))
NODE = os.path.join(LANG, "bin", "mycel")
args = sys.argv[1:]
RUNS = int(args[args.index("--runs") + 1]) if "--runs" in args else 5


CACHE = tempfile.mkdtemp(prefix="m9-cache-")


def env_for(cold):
    # lite_cold: an empty compile cache every run; lite: the cache a previous run filled
    d = tempfile.mkdtemp(prefix="m9-cold-") if cold else CACHE
    return {**os.environ, "MYCEL_CACHE_DIR": d}


def timed(cmd, cwd, cold=False):
    env = env_for(cold)
    t0 = time.perf_counter()  # wall time from spawn to exit (/usr/bin/time's own "real" has 10 ms steps)
    r = subprocess.run(["/usr/bin/time", "-l", *cmd], cwd=cwd, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=120, env=env)
    real = time.perf_counter() - t0
    rss = int(re.search(r"(\d+)\s+maximum resident set size", r.stderr).group(1))
    return rss, real, r.stdout, r.returncode


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def web(cmd, cwd, cold=False):
    port = free_port()
    p = subprocess.Popen(["/usr/bin/time", "-l", *cmd, str(port)], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                         stdin=subprocess.DEVNULL, env=env_for(cold))
    deadline = time.time() + 20
    while time.time() < deadline:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
        except OSError:
            time.sleep(0.02)
    else:
        p.kill(); raise RuntimeError(f"server did not start: {p.stderr.read()}")
    base = f"http://127.0.0.1:{port}"
    bodies = []
    t0 = time.time()
    for i in range(300):
        k = i % 4
        if k == 3:
            req = urllib.request.Request(base + "/notes", data=f"text=note+{i}".encode(), method="POST", headers={"content-type": "application/x-www-form-urlencoded"})
        else:
            req = urllib.request.Request(base + ["/", "/api/notes", f"/hello/n{i}"][k])
        with urllib.request.urlopen(req) as r:  # follows the 303 to /
            bodies.append(r.read().decode())
    secs = time.time() - t0
    kids = subprocess.run(["pgrep", "-P", str(p.pid)], capture_output=True, text=True).stdout.split()
    for k in kids:
        os.kill(int(k), signal.SIGTERM)
    _, err = p.communicate(timeout=20)
    rss = int(re.search(r"(\d+)\s+maximum resident set size", err).group(1))
    return rss, secs, "\n".join(bodies[-4:]), 0


def main():
    work = tempfile.mkdtemp(prefix="m9-measure-")
    subprocess.run([sys.executable, os.path.join(HERE, "gen_orders.py"), os.path.join(work, "orders.json")], check=True)
    with open(os.path.join(work, "hello.myc"), "w") as f: f.write('fn main() {\n  print("hello")\n}\n')
    with open(os.path.join(work, "hello.py"), "w") as f: f.write('print("hello")\n')
    progs = [("hello", os.path.join(work, "hello.myc"), os.path.join(work, "hello.py"))]
    for n in ["files", "loop"]:
        progs.append((n, os.path.join(HERE, n + ".myc"), os.path.join(HERE, n + ".py")))
    rows = []
    for name, myc, py in progs + [("web", os.path.join(HERE, "webapp.myc"), os.path.join(HERE, "webapp.py"))]:
        runners = {"python3": ["python3", py], "lite_cold": [LITE, "run", myc, "--"], "lite": [LITE, "run", myc, "--"]}
        if "--skip-node" not in args: runners["node"] = [NODE, "run", myc, "--"]
        row = {"program": name}
        outs = {}
        for label, cmd in runners.items():
            if name != "web": cmd = [c for c in cmd if c != "--"]
            if label == "lite": (web if name == "web" else timed)(cmd, work)  # fill the cache once
            samples = [(web if name == "web" else timed)(cmd, work, label == "lite_cold") for _ in range(RUNS)]
            row[label] = {"rss_mb": round(statistics.median(s[0] for s in samples) / 2**20, 1), "secs": round(statistics.median(s[1] for s in samples), 4),
                          "rss_max_mb": round(max(s[0] for s in samples) / 2**20, 1)}
            outs[label] = samples[-1][2]
        row["same_output"] = len({o.replace("\r", "") for o in outs.values()}) == 1
        row["outputs"] = {k: v[-300:] for k, v in outs.items()} if not row["same_output"] else None
        rows.append(row)
        print(json.dumps(row), flush=True)
    shutil.rmtree(work, ignore_errors=True)
    if "--json" in args:
        with open(args[args.index("--json") + 1], "w") as f: json.dump(rows, f, indent=1)


main()
