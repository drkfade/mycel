#!/usr/bin/env python3
"""Benchmark fib(35), string-heavy, map-heavy, and class-heavy programs:
Mycel --native vs `mycel run` (JS) vs Python 3.12 (median of 5 runs).
"""
import json, os, pathlib, statistics, subprocess, tempfile, time

ROOT = pathlib.Path(__file__).resolve().parents[3]
MYCEL = ROOT / "lang/bin/mycel"
COMPILER = ROOT / "lang/native/compiler.cjs"

BENCHMARKS = {
    "fib(35)": {
        "myc": """fn fib(n: Int) -> Int {
  if n < 2 { return n }
  return fib(n - 1) + fib(n - 2)
}
print(fib(35))
""",
        "py": """def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)
print(fib(35))
""",
    },
    "string-heavy": {
        "myc": """var total = 0
for i in 0..50000 {
  let s = f"item-{i}-value".upper().replace("-", "_")
  if s.contains("VALUE") {
    total += s.length
  }
}
print(total)
""",
        "py": """total = 0
for i in range(50000):
    s = f"item-{i}-value".upper().replace("-", "_")
    if "VALUE" in s:
        total += len(s)
print(total)
""",
    },
    "map-heavy": {
        "myc": """var m: {String: Int} = {}
for i in 0..20000 {
  let k = f"k{i % 2000}"
  m[k] = m.getOr(k, 0) + 1
}
var sum = 0
for _, v in m {
  sum += v
}
print(m.length, sum)
""",
        "py": """m = {}
for i in range(20000):
    k = f"k{i % 2000}"
    m[k] = m.get(k, 0) + 1
s = 0
for v in m.values():
    s += v
print(len(m), s)
""",
    },
    "class-heavy": {
        "myc": """class Vec2 {
  var x: Float
  var y: Float
  new(x: Float, y: Float) {
    self.x = x
    self.y = y
  }
  fn add(dx: Float, dy: Float) {
    self.x += dx
    self.y += dy
  }
  fn mag2() -> Float {
    return self.x * self.x + self.y * self.y
  }
}
var acc = 0.0
for i in 0..40000 {
  let v = Vec2(x: i.toFloat(), y: (i + 1).toFloat())
  v.add(1.5, -0.5)
  acc += v.mag2()
}
print(acc.round())
""",
        "py": """class Vec2:
    def __init__(self, x, y):
        self.x = x
        self.y = y
    def add(self, dx, dy):
        self.x += dx
        self.y += dy
    def mag2(self):
        return self.x * self.x + self.y * self.y

acc = 0.0
for i in range(40000):
    v = Vec2(float(i), float(i + 1))
    v.add(1.5, -0.5)
    acc += v.mag2()
print(round(acc))
""",
    },
}


def run_once(cmd, cwd):
    start = time.monotonic()
    p = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    elapsed = time.monotonic() - start
    if p.returncode != 0:
        raise RuntimeError(f"{cmd} failed ({p.returncode}): {p.stderr}")
    return elapsed, p.stdout.strip()


def main():
    report = {}
    with tempfile.TemporaryDirectory(prefix="mycel-n1-bench-") as d:
        d = pathlib.Path(d)
        for name, spec in BENCHMARKS.items():
            myc_file = d / f"{name}.myc"
            py_file = d / f"{name}.py"
            nat_bin = d / f"{name}.bin"
            myc_file.write_text(spec["myc"])
            py_file.write_text(spec["py"])
            subprocess.run(["node", str(COMPILER), str(myc_file), str(nat_bin)], check=True)

            runs = {}
            outputs = {}
            for backend, cmd in [
                ("native", [str(nat_bin)]),
                ("mycel_js", [str(MYCEL), "run", str(myc_file)]),
                ("python3.12", ["python3", str(py_file)]),
            ]:
                times = []
                for _ in range(5):
                    t, out = run_once(cmd, d)
                    times.append(t)
                    outputs.setdefault(backend, out)
                    assert out == outputs[backend], (name, backend, out)
                runs[backend] = {
                    "median_s": round(statistics.median(times), 4),
                    "runs_s": [round(x, 4) for x in times],
                    "output": outputs[backend],
                }
            assert len(set(outputs.values())) == 1, f"Output mismatch in {name}: {outputs}"
            nat_m = runs["native"]["median_s"]
            js_m = runs["mycel_js"]["median_s"]
            py_m = runs["python3.12"]["median_s"]
            runs["speedup_vs_js"] = round(js_m / nat_m, 2) if nat_m > 0 else 0
            runs["speedup_vs_python"] = round(py_m / nat_m, 2) if nat_m > 0 else 0
            report[name] = runs
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
