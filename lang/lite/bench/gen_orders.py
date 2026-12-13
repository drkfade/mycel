# Deterministic input for files.myc / files.py: 2000 orders, ~300 KB of JSON.
import json, random, sys
rnd = random.Random(7)
names = ["ada", "bob", "cy", "dee", "eli", "fay", "gus", "hal", "ivy", "jo", "kai", "lee"]
orders = [{"id": i, "customer": rnd.choice(names), "items": [{"sku": f"S{rnd.randrange(100)}", "qty": rnd.randrange(1, 5), "price": round(rnd.uniform(1, 50), 2)} for _ in range(rnd.randrange(1, 6))]} for i in range(2000)]
json.dump({"orders": orders}, open(sys.argv[1] if len(sys.argv) > 1 else "orders.json", "w"))
