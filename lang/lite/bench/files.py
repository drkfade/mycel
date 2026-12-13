# Python twin of files.myc (M9 RAM/time comparison): same input, same output.
import json, math

def main():
    data = json.loads(open("orders.json").read())
    totals, counts, items = {}, {}, 0
    for order in data["orders"]:
        who = order["customer"]
        s = 0.0
        for it in order["items"]:
            s += it["qty"] * it["price"]
            items += 1
        totals[who] = totals.get(who, 0.0) + s
        counts[who] = counts.get(who, 0) + 1
    report, lines = {}, []
    for n in sorted(totals):
        cents = math.floor(totals[n] * 100.0 + 0.5) / 100.0
        report[n] = {"orders": counts[n], "total": cents}
        lines.append(f"{n}: {counts[n]} orders, {cents}")
    open("report.json", "w").write(json.dumps(report, indent=2))
    open("summary.txt", "w").write("\n".join(lines) + "\n")
    back = open("summary.txt").read()
    print(f"{items} items in {len(data['orders'])} orders")
    print(back)

main()
