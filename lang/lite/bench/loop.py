# Python twin of loop.myc (M9 RAM/time comparison): same output.
def main():
    people = []
    seed = 12345
    for i in range(10000):
        seed = (seed * 1103515245 + 12345) % 2147483648
        people.append({"id": i, "age": 18 + seed % 60, "city": seed % 37, "score": seed % 1000})
    by_city = {}
    for p in people:
        by_city.setdefault(p.get("city", 0), []).append(p.get("score", 0))
    best = []
    for city, scores in by_city.items():
        total = 0
        for s in scores:
            total += s
        best.append((total // len(scores)) * 100 + city)
    ranked = sorted(best, reverse=True)
    print("\n".join(f"city {k % 100}: avg {k // 100}" for k in ranked[:5]))
    adults = [p.get("score", 0) for p in people if p.get("age", 0) >= 30]
    asum = 0
    for a in adults:
        asum += a
    words = {}
    for i in range(10000):
        w = f"w{i % 97}"
        words[w] = words.get(w, 0) + 1
    print(f"adults {len(adults)}, sum {asum}, words {len(words)}, w5 {words.get('w5', 0)}")

main()
