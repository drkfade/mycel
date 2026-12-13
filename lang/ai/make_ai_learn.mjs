#!/usr/bin/env node

/**
 * make_ai_learn.mjs
 *
 * Generates the Cloud AI learning materials for Mycel:
 * 1. site/public/mycel/ai-learn/mycel-for-ai.md (complete self-contained reference)
 * 2. site/public/mycel/ai-learn/mycel-for-ai-short.md (llms.txt summary + copyable system prompt)
 * 3. site/public/mycel/ai-learn/index.html (page with download links, sizes, and prompt copy box)
 *
 * All examples and diagnostics are executed against real tools:
 * - myc file.myc
 * - mycel check
 */

import { stamp } from "../learn/build-tour.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../..");
const mycelBin = path.join(rootDir, "lang/bin/mycel");
const version = JSON.parse(fs.readFileSync(path.join(rootDir, "lang/package.json"), "utf8")).version;
const stdDir = path.join(rootDir, "lang/std");
const outDir = path.join(rootDir, "site/public/mycel/ai-learn");
const tmpDir = path.join("/tmp", `mycel_ai_${Date.now()}`);

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

console.log("=== Building Mycel Cloud AI Materials ===");

// Helper to run code with mycel
function runMycel(code, input = "") {
  const tmp = path.join(tmpDir, `ex_${Date.now()}_${Math.random().toString(36).slice(2)}.myc`);
  fs.writeFileSync(tmp, code, "utf8");
  try {
    const res = spawnSync(mycelBin, [tmp], {
      input,
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, NO_COLOR: "1" }
    });
    if (res.status !== 0) {
      console.error("FAIL:", res.stderr || res.stdout);
      throw new Error(`Execution failed (code ${res.status}):\n${code}\n${res.stderr}`);
    }
    return (res.stdout || "").trim();
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

// Helper to check code with mycel and capture compiler diagnostic
function checkMycel(code) {
  const tmp = path.join(tmpDir, `check_${Date.now()}_${Math.random().toString(36).slice(2)}.myc`);
  fs.writeFileSync(tmp, code, "utf8");
  try {
    const res = spawnSync(mycelBin, ["check", tmp], {
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, NO_COLOR: "1" }
    });
    const output = (res.stderr || res.stdout || "").trim();
    // Clean up temporary file path from compiler messages so output is deterministic
    const cleaned = output.replace(new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "snippet.myc");
    return cleaned;
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

// -------------------------------------------------------------
// 1. Verified Executable Examples
// -------------------------------------------------------------
const EXAMPLES = [
  {
    id: "ex01_hello",
    title: "Hello World and Top-Level Statements",
    category: "Basics",
    code: `print("Hello, Mycel!")\nprint("A file can just be top-level statements.")`
  },
  {
    id: "ex02_variables",
    title: "Variables and Immutability (`let` vs `var`)",
    category: "Basics",
    code: `let greeting = "Hello"\nvar counter = 10\ncounter += 5\nprint(f"{greeting}! Counter is now {counter}")`
  },
  {
    id: "ex03_division",
    title: "Division Semantics (`/` gives Float, `//` gives whole numbers)",
    category: "Basics & Arithmetic",
    code: `let a = 7\nlet b = 2\nprint(f"Float division: 7 / 2 = {a / b}")\nprint(f"Whole-number division: 7 // 2 = {a // b}")\nprint(f"Remainder: 7 % 2 = {a % b}")`
  },
  {
    id: "ex04_numbers",
    title: "Mixed Arithmetic, Percent and Number Properties",
    category: "Basics & Arithmetic",
    code: `let n = 42\nlet f = 2.5\nprint("Mixed Int * Float:", n * f)\nprint("Absolute value of -15:", (-15).abs)\nprint("Clamped value:", 120.clamp(0, 100))\nprint("20% is", 20%)\nprint("10 is what percent of 200:", 10 *% 200)`
  },
  {
    id: "ex05_fstrings",
    title: "F-Strings, Specifiers, and Expression Debugging",
    category: "Strings",
    code: `let item = "Notebook"\nlet price = 12.4567\nprint(f"Item: {item}, Price: \${price:.2f}")\nlet a = 14\nlet b = 28\nprint(f"Debug: {a + b = }")`
  },
  {
    id: "ex06_multiline_strings",
    title: "Multi-line Strings and Indentation Stripping",
    category: "Strings",
    code: `let query = """\n  SELECT id, name\n  FROM users\n  WHERE active = true\n  """\nprint(query)`
  },
  {
    id: "ex07_char_vs_string",
    title: "Chars (Single Quotes) vs Strings (Double Quotes)",
    category: "Strings",
    code: `let ch: Char = 'A'\nlet s: String = "Apple"\nprint("Character:", ch)\nprint("String first letter:", s[0])\nprint("Is Char matching:", s[0] == ch)`
  },
  {
    id: "ex08_if_expression",
    title: "If / Else as an Expression",
    category: "Control Flow",
    code: `let score = 88\nlet grade = if score >= 90 {\n  "A"\n} else if score >= 80 {\n  "B"\n} else {\n  "C"\n}\nprint(f"Score {score} earned grade {grade}")`
  },
  {
    id: "ex09_when_basic",
    title: "Matching Values with `when`",
    category: "Control Flow",
    code: `let httpStatus = 404\nlet message = when httpStatus {\n  200 => "OK"\n  301 => "Moved Permanently"\n  404 => "Not Found"\n  500 => "Internal Server Error"\n  _ => "Unknown Status"\n}\nprint(f"HTTP {httpStatus}: {message}")`
  },
  {
    id: "ex10_ranges_and_for",
    title: "For Loops and Ranges (both ends included)",
    category: "Control Flow",
    code: `# mycel: ranges=inclusive\nvar sum = 0\nfor i in 1..5 {\n  sum += i\n}\nprint("Sum 1..5 (both ends):", sum)\nlet items = ["pen", "cup", "bag"]\nfor i in items.indices {\n  print(i, items[i])\n}`
  },
  {
    id: "ex11_while_stop_skip",
    title: "While Loops with `stop` and `skip`",
    category: "Control Flow",
    code: `var n = 0\nvar evens: [Int] = []\nwhile true {\n  n += 1\n  if n > 10 { stop }\n  if n % 2 != 0 { skip }\n  evens.push(n)\n}\nprint("First evens:", evens)`
  },
  {
    id: "ex12_repeat_and_show",
    title: "`repeat` and `show` (debug print)",
    category: "Control Flow",
    code: `var total = 0\nrepeat 3 times {\n  total += 2\n}\nshow total\nshow total * 10`
  },
  {
    id: "ex13_function_defaults",
    title: "Functions with Default and Named Arguments",
    category: "Functions",
    code: `fn greet(name: String, greeting: String = "Hello", punctuation: String = "!") -> String {\n  return f"{greeting}, {name}{punctuation}"\n}\nprint(greet("Ada"))\nprint(greet("Grace", greeting: "Welcome", punctuation: "!!!"))`
  },
  {
    id: "ex14_expression_functions",
    title: "Expression-Bodied Functions (`=>`)",
    category: "Functions",
    code: `fn cube(x: Int) => x * x * x\nfn isPositive(x: Int) => x > 0\nprint("cube(3):", cube(3))\nprint("isPositive(-4):", isPositive(-4))`
  },
  {
    id: "ex15_variadic_functions",
    title: "Variadic Parameters (`...rest`)",
    category: "Functions",
    code: `fn maxOf(first: Int, ...rest: Int) -> Int {\n  var m = first\n  for x in rest {\n    if x > m { m = x }\n  }\n  return m\n}\nprint("Max of values:", maxOf(14, 82, 35, 99, 41))`
  },
  {
    id: "ex16_higher_order_functions",
    title: "Higher-Order Functions and Closures",
    category: "Functions",
    code: `fn transform(items: [Int], op: (Int) -> Int) -> [Int] {\n  var out: [Int] = []\n  for x in items {\n    out.push(op(x))\n  }\n  return out\n}\nlet numbers = [1, 2, 3, 4]\nlet squared = transform(numbers, x => x * x)\nprint("Squared:", squared)\nprint("Doubled:", numbers.map { it * 2 })`
  },
  {
    id: "ex17_array_basics",
    title: "Array Operations and Negative Indexing",
    category: "Collections",
    code: `var fruits = ["apple", "banana", "cherry"]\nfruits.push("date")\nprint("Length:", fruits.length)\nprint("First element:", fruits[0])\nprint("Last element (negative index):", fruits[-1])\nprint("Contains banana:", fruits.contains("banana"))`
  },
  {
    id: "ex18_array_functional",
    title: "Array Functional Methods (map, filter, reduce)",
    category: "Collections",
    code: `let nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]\nlet evens = nums.filter { it % 2 == 0 }\nlet tripled = evens.map { it * 3 }\nlet sum = tripled.reduce(0) { (acc, x) => acc + x }\nprint("Sum of tripled evens:", sum)`
  },
  {
    id: "ex19_list_comprehension",
    title: "List Comprehensions with Filtering",
    category: "Collections",
    code: `let nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]\nlet result = [x * x for x in nums if x > 4]\nprint("Squares > 4:", result)`
  },
  {
    id: "ex20_maps",
    title: "Maps and Default Values with `else`",
    category: "Collections",
    code: `var inventory = {"pens": 20, "notebooks": 15}\ninventory["erasers"] = 8\nprint("Pens:", inventory["pens"] else 0)\nprint("Rulers (missing):", inventory["rulers"] else 0)\nprint("Items kinds:", inventory.length)`
  },
  {
    id: "ex21_sets",
    title: "Sets and Set Arithmetic (| & -)",
    category: "Collections",
    code: `let primes = Set([2, 3, 5, 7, 11])\nlet odds = Set([1, 3, 5, 7, 9, 11])\nlet both = primes & odds\nlet all = primes | odds\nprint("Intersection:", both.sorted())\nprint("Total unique in union:", all.length)`
  },
  {
    id: "ex22_tuples",
    title: "Tuples, Dot Indexing (.0), and Destructuring",
    category: "Collections",
    code: `let record = ("Alice", 28, true)\nprint("Name via .0:", record.0)\nprint("Age via .1:", record.1)\nlet (name, age, active) = record\nprint(f"Destructured: {name}, age {age}, active={active}")\nprint("Swapped:", (1, "one").swap())`
  },
  {
    id: "ex23_list_helpers",
    title: "List Helpers: counts(), swap() and average()",
    category: "Collections",
    code: `var letters = ["b", "a", "b"]\nprint("Counts:", letters.counts())\nletters.swap()\nprint("Flipped:", letters)\nprint("Average:", [2, 4, 9].average())`
  },
  {
    id: "ex24_optionals_if_let",
    title: "Optionals and `if let` Binding",
    category: "Optionals & Safety",
    code: `fn lookupUser(id: Int) -> String? {\n  if id == 42 { return "Arthur Dent" }\n  return nil\n}\nif let user = lookupUser(42) {\n  print("User found:", user)\n} else {\n  print("User not found")\n}`
  },
  {
    id: "ex25_optional_chaining",
    title: "Optional Chaining (`?.`) and Fallback (`else`)",
    category: "Optionals & Safety",
    code: `class Address {\n  let city: String\n  new(city: String) { self.city = city }\n}\nclass Person {\n  let address: Address?\n  new(address: Address? = nil) { self.address = address }\n}\nlet p1 = Person(address: Address(city: "Edinburgh"))\nlet p2 = Person()\nprint("P1 city:", p1.address?.city else "Unknown")\nprint("P2 city:", p2.address?.city else "Unknown")`
  },
  {
    id: "ex26_records",
    title: "Records (Immutable Value Types and `.with(...)`)",
    category: "OOP & Types",
    code: `record Point {\n  let x: Int\n  let y: Int\n}\nlet p1 = Point(x: 10, y: 20)\nlet p2 = Point(x: 10, y: 20)\nlet p3 = p1.with(y: 99)\nprint("Structural equality p1 == p2:", p1 == p2)\nprint("Original p1:", p1.x, p1.y)\nprint("Copy with change p3:", p3.x, p3.y)`
  },
  {
    id: "ex27_classes_inheritance",
    title: "Classes, `parent.new(...)` and `replace`",
    category: "OOP & Types",
    code: `class Shape {\n  let color: String\n  new(color: String) { self.color = color }\n  fn describe() -> String { return f"{self.color} shape" }\n}\nclass Rectangle: Shape {\n  let width: Int\n  let height: Int\n  new(color: String, width: Int, height: Int) {\n    parent.new(color: color)\n    self.width = width\n    self.height = height\n  }\n  replace fn describe() -> String {\n    return f"{self.color} rectangle ({self.width}x{self.height})"\n  }\n}\nlet r = Rectangle(color: "blue", width: 10, height: 5)\nprint(r.describe())`
  },
  {
    id: "ex28_getters_setters",
    title: "Computed Properties (`get` and `set`)",
    category: "OOP & Types",
    code: `class Temperature {\n  var celsius: Float\n  new(celsius: Float) { self.celsius = celsius }\n  get fahrenheit: Float { return self.celsius * 1.8 + 32.0 }\n  set fahrenheit(f: Float) { self.celsius = (f - 32.0) / 1.8 }\n}\nlet t = Temperature(celsius: 25.0)\nprint("Celsius 25 is Fahrenheit:", t.fahrenheit)\nt.fahrenheit = 212.0\nprint("Fahrenheit 212 is Celsius:", t.celsius)`
  },
  {
    id: "ex29_choices_payloads",
    title: "Choices (Tagged Values with Payloads) and `when`",
    category: "OOP & Types",
    code: `choice WebResponse {\n  Success(body: String)\n  Redirect(url: String, code: Int)\n  Error(message: String)\n}\nfn formatResponse(res: WebResponse) -> String {\n  return when res {\n    .Success(body) => f"200 OK: {body}"\n    .Redirect(url, code) => f"{code} Redirect to {url}"\n    .Error(msg) => f"Error: {msg}"\n  }\n}\nprint(formatResponse(WebResponse.Success(body: "Welcome!")))\nprint(formatResponse(WebResponse.Redirect(url: "https://ol1x.xyz", code: 301)))`
  },
  {
    id: "ex30_contracts",
    title: "Contracts and Dynamic Polymorphism",
    category: "OOP & Types",
    code: `contract Printable {\n  fn format() -> String\n}\nclass Book: Printable {\n  let title: String\n  new(title: String) { self.title = title }\n  fn format() -> String { return f"Book: «{self.title}»" }\n}\nclass Song: Printable {\n  let name: String\n  new(name: String) { self.name = name }\n  fn format() -> String { return f"Song: ♫ {self.name} ♫" }\n}\nlet items: [Printable] = [Book(title: "The Odyssey"), Song(name: "Moonlight")]\nfor item in items {\n  print(item.format())\n}`
  },
  {
    id: "ex31_extensions",
    title: "Type Extensions (`extend Type { ... }`)",
    category: "OOP & Types",
    code: `extend String {\n  fn wrapQuotes() -> String { return f"\\"{self}\\"" }\n}\nextend Int {\n  fn squared() -> Int { return self * self }\n}\nprint("hello".wrapQuotes())\nprint(9.squared())`
  },
  {
    id: "ex32_operator_overloading",
    title: "Operator Overloading (`operator +`)",
    category: "OOP & Types",
    code: `class Money {\n  let cents: Int\n  new(cents: Int) { self.cents = cents }\n  operator +(other: Money) -> Money {\n    return Money(cents: self.cents + other.cents)\n  }\n  fn text() -> String {\n    let dollars = self.cents // 100\n    let rem = self.cents % 100\n    let remStr = if rem < 10 { f"0{rem}" } else { f"{rem}" }\n    return f"\${dollars}.{remStr}"\n  }\n}\nlet m1 = Money(cents: 1250)\nlet m2 = Money(cents: 750)\nlet total = m1 + m2\nprint("Total money:", total.text())`
  },
  {
    id: "ex33_generics",
    title: "Generics in Functions and Classes",
    category: "Generics",
    code: `class Container<T> {\n  let item: T\n  new(item: T) { self.item = item }\n  fn inspect() -> T { return self.item }\n}\nfn wrap<T>(val: T) -> Container<T> {\n  return Container(item: val)\n}\nlet c1 = wrap(100)\nlet c2 = wrap("Mycel Generics")\nprint("c1:", c1.inspect())\nprint("c2:", c2.inspect())`
  },
  {
    id: "ex34_then_pipeline",
    title: "`then` for Readable Pipelines",
    category: "Functional",
    code: `fn clean(s: String) => s.trim()\nfn uppercase(s: String) => s.upper()\nfn badge(s: String) => f"[TAG: {s}]"\nlet res = "   system alert   " then clean then uppercase then badge\nprint("Pipelined:", res)`
  },
  {
    id: "ex35_result_type",
    title: "Result Type and `?` Error Propagation",
    category: "Error Handling",
    code: `fn validateAge(input: String) -> Result<Int, Error> {\n  let num = Int.parse(input)\n  if num == nil {\n    return Err(Error("Invalid integer"))\n  }\n  let n = num\n  if n < 0 or n > 120 {\n    return Err(Error("Age out of reasonable bounds"))\n  }\n  return Ok(n)\n}\nfn parseUser(ageStr: String) -> Result<String, Error> {\n  let age = validateAge(ageStr)?\n  return Ok(f"Verified age: {age}")\n}\nprint(parseUser("25").unwrap())\nprint("Invalid:", parseUser("150").isErr)`
  },
  {
    id: "ex36_try_catch_always",
    title: "`fail`, `catch` and `always` (Errors and Cleanup)",
    category: "Error Handling",
    code: `fn risky(succeed: Bool) {\n  if not succeed {\n    fail Error("Connection timed out")\n  }\n  print("Operation completed")\n}\ntry {\n  risky(false)\n} catch err: Error {\n  print("Caught expected error:", err.message)\n} always {\n  print("Cleanup executed")\n}`
  },
  {
    id: "ex37_generators",
    title: "Generators with `gen fn` and `give`",
    category: "Control Flow & Async",
    code: `gen fn fibonacci(count: Int) -> Gen<Int> {\n  var a = 0\n  var b = 1\n  var i = 0\n  while i < count {\n    give a\n    let next = a + b\n    a = b\n    b = next\n    i += 1\n  }\n}\nvar sequence: [Int] = []\nfor num in fibonacci(7) {\n  sequence.push(num)\n}\nprint("Fibonacci sequence:", sequence)`
  },
  {
    id: "ex38_std_math",
    title: "Standard Library `math`",
    category: "Standard Library",
    code: `import math\nprint("PI:", math.PI > 3.14)\nprint("sqrt(144.0):", math.sqrt(144.0))\nprint("hypot(5.0, 12.0):", math.hypot(5.0, 12.0))\nprint("gcd(48, 18):", math.gcd(48, 18))`
  },
  {
    id: "ex39_std_json",
    title: "Standard Library `json` (Parse and Stringify)",
    category: "Standard Library",
    code: `import json\nlet raw = """{"title":"Dashboard","stars":142,"active":true}"""\nlet obj = json.parse(raw).unwrap()\nprint("Title:", obj["title"].asString else "")\nprint("Stars:", obj["stars"].asInt else 0)\nprint("Active:", obj["active"].asBool else false)\nlet serialized = json.stringify(obj)\nprint("Serialized length > 0:", serialized.length > 0)`
  },
  {
    id: "ex40_std_time",
    title: "Standard Library `time`",
    category: "Standard Library",
    code: `import time\nlet now = time.now()\nprint("Current timestamp is positive:", now > 0.0)\nlet dur = time.seconds(150.0)\nprint("Duration in minutes:", dur.toMinutes())`
  },
  {
    id: "ex41_std_crypto",
    title: "Standard Library `crypto` (SHA-256)",
    category: "Standard Library",
    code: `import crypto\nlet digest = crypto.sha256("mycel-standard-library")\nprint("SHA-256 length:", digest.length)\nprint("SHA-256 prefix:", digest.substring(0, 10))`
  },
  {
    id: "ex42_std_re",
    title: "Standard Library `re` (Regex Match and Groups)",
    category: "Standard Library",
    code: `import re\nlet pattern = re.Regex.compile("([a-zA-Z]+)-(\\\\d+)").unwrap()\nlet m = pattern.find("Order ID: ITEM-89421 in queue")\nif let found = m {\n  print("Full match:", found.text)\n  print("Prefix:", found.groups[0] else "")\n  print("Number:", found.groups[1] else "")\n}`
  },
  {
    id: "ex43_std_env",
    title: "Standard Library `env` (Platform and Args)",
    category: "Standard Library",
    code: `import env\nprint("Platform recognized:", env.platform().length > 0)\nprint("Args available:", env.args().length >= 0)`
  },
  {
    id: "ex44_std_fs",
    title: "Standard Library `fs` (Local File I/O)",
    category: "Standard Library",
    code: `import fs\nfn main() {\n  let file = "/tmp/mycel_demo_fs.txt"\n  fs.writeText(file, "Mycel local filesystem verified").unwrap()\n  let content = fs.readText(file).unwrap()\n  print("Read back:", content)\n  fs.remove(file).unwrap()\n  print("Cleaned up file:", not fs.exists(file).unwrap())\n}`
  },
  {
    id: "ex45_std_test",
    title: "Standard Library `test` (Unit Testing)",
    category: "Standard Library",
    code: `import test\ntest "arithmetic checks" {\n  test.assertEq(10 * 10, 100)\n  test.assertTrue("mycel".startsWith("my"))\n}\nprint("All tests registered clean")`
  },
  {
    id: "ex46_binary_search",
    title: "Algorithm: Binary Search",
    category: "Algorithms",
    code: `fn binarySearch(list: [Int], target: Int) -> Int? {\n  var low = 0\n  var high = list.length - 1\n  while low <= high {\n    let mid = (low + high) // 2\n    let val = list[mid]\n    if val == target {\n      return mid\n    } else if val < target {\n      low = mid + 1\n    } else {\n      high = mid - 1\n    }\n  }\n  return nil\n}\nlet items = [3, 9, 14, 25, 33, 47, 59, 81, 95]\nprint("Find 47:", binarySearch(items, 47) else -1)\nprint("Find 50 (missing):", binarySearch(items, 50) else -1)`
  },
  {
    id: "ex47_word_count",
    title: "Algorithm: Word Frequency Counter",
    category: "Algorithms",
    code: `let sentence = "to be or not to be that is the question"\nvar counts: {String: Int} = {}\nfor word in sentence.split(" ") {\n  let cur = counts[word] else 0\n  counts[word] = cur + 1\n}\nprint("'to' count:", counts["to"] else 0)\nprint("'be' count:", counts["be"] else 0)\nprint("'question' count:", counts["question"] else 0)`
  },
  {
    id: "ex48_inventory_calc",
    title: "Algorithm: Data Aggregation from JSON",
    category: "Algorithms",
    code: `import json\nlet rawData = """[\n  {"sku": "A10", "qty": 4, "price": 12.5},\n  {"sku": "B20", "qty": 0, "price": 50.0},\n  {"sku": "C30", "qty": 2, "price": 100.0}\n]"""\nlet items = json.parse(rawData).unwrap().asArray else []\nvar totalValue = 0.0\nfor item in items {\n  let qty = item["qty"].asInt else 0\n  if qty > 0 {\n    let price = item["price"].asFloat else 0.0\n    totalValue += price * qty.toFloat()\n  }\n}\nprint(f"Total inventory value: \${totalValue:.2f}")`
  }
];

console.log(`Running and verifying all ${EXAMPLES.length} code examples...`);
for (let i = 0; i < EXAMPLES.length; i++) {
  const ex = EXAMPLES[i];
  // A taught example must be warning-free as well as runnable: a warning is an old word or an unused name.
  const diag = checkMycel(ex.code);
  if (!/no problems found/.test(diag)) throw new Error(`${ex.id} is not clean:\n${diag}`);
  const out = runMycel(ex.code);
  ex.output = out;
  if ((i + 1) % 10 === 0 || i + 1 === EXAMPLES.length) {
    console.log(`  ✔ Verified [${i + 1}/${EXAMPLES.length}] examples`);
  }
}


// -------------------------------------------------------------
// 2. Common Errors with Real Diagnostics
// -------------------------------------------------------------
const COMMON_ERRORS = [
  {
    id: "err_def",
    title: "Using `def` (Python habit) instead of `fn`",
    broken: `def calculate(x, y):\n  return x + y`,
    fixed: `fn calculate(x: Int, y: Int) -> Int {\n  return x + y\n}`,
    desc: "Mycel uses `fn name(params) { ... }` with curly braces, never Python's `def` or colon `:` blocks."
  },
  {
    id: "err_elif",
    title: "Using `elif` (Python habit) instead of `else if`",
    broken: `let x = 10\nif x > 20 {\n  print("big")\n} elif x > 5 {\n  print("medium")\n}`,
    fixed: `let x = 10\nif x > 20 {\n  print("big")\n} else if x > 5 {\n  print("medium")\n}`,
    desc: "Mycel writes `else if` as two words, exactly like JavaScript, Rust, and Go."
  },
  {
    id: "err_slash_comment",
    title: "Starting a comment with `//` (C/JavaScript habit)",
    broken: `// the answer\nlet a = 42`,
    fixed: `# the answer\nlet a = 42`,
    desc: "Comments start with `#`. `//` is whole-number division in Mycel: `15 // 4` evaluates to `3`."
  },
  {
    id: "err_none",
    title: "Using `None` or `null` instead of `nil`",
    broken: `let name: String? = None`,
    fixed: `let name: String? = nil`,
    desc: "Mycel uses `nil` to represent the absence of a value. `None` and `null` are rejected with fix-it diagnostics."
  },
  {
    id: "err_single_quote_string",
    title: "Single quotes around multi-character text",
    broken: `let greeting = 'Hello, world!'`,
    fixed: `let greeting = "Hello, world!"`,
    desc: "Single quotes `'c'` are single-character `Char` literals. Strings use double quotes `\"...\"`."
  },
  {
    id: "err_function_kw",
    title: "Using JavaScript's `function` keyword",
    broken: `function add(a, b) {\n  return a + b;\n}`,
    fixed: `fn add(a: Int, b: Int) -> Int {\n  return a + b\n}`,
    desc: "The `function` keyword is a JavaScript habit. Mycel uses `fn`."
  },
  {
    id: "err_const_kw",
    title: "Using `const` instead of `let`",
    broken: `const maxItems = 100`,
    fixed: `let maxItems = 100`,
    desc: "Immutable bindings are declared with `let`, not `const` or `val`."
  },
  {
    id: "err_tuple_brackets",
    title: "Indexing tuples with brackets `[0]` instead of dot `.0`",
    broken: `let pair = ("Alice", 95)\nlet first = pair[0]`,
    fixed: `let pair = ("Alice", 95)\nlet first = pair.0`,
    desc: "Tuples use dot notation: `tup.0`, `tup.1`, or destructuring `let (a, b) = tup`."
  },
  {
    id: "err_optional_unwrap",
    title: "Calling methods on optional `T?` without `?.` or a fallback",
    broken: `let name: String? = "Mycel"\nlet len = name.length`,
    fixed: `let name: String? = "Mycel"\nlet len = name?.length else 0`,
    desc: "An optional `T?` may be nil. Use `?.` to chain, `else` to give a fallback, or `!` to force a value."
  },
  {
    id: "err_match_word",
    title: "Using `match` (old word) instead of `when`",
    broken: `let code = 404\nlet text = match code {\n  404 => "Not Found"\n  _ => "Other"\n}\nprint(text)`,
    fixed: `let code = 404\nlet text = when code {\n  404 => "Not Found"\n  _ => "Other"\n}\nprint(text)`,
    desc: "`when` picks a branch by value or pattern. `match` still runs, but the compiler warns and `mycel fmt --fix` rewrites it."
  },
  {
    id: "err_throw_word",
    title: "Using `throw` (old word) instead of `fail`",
    broken: `fn check(ok: Bool) {\n  if not ok { throw Error("bad") }\n}`,
    fixed: `fn check(ok: Bool) {\n  if not ok { fail Error("bad") }\n}`,
    desc: "`fail` raises an error. Catch it with `catch e: Error { ... }` and run cleanup with `always { ... }`."
  },
  {
    id: "err_nullish_word",
    title: "Using `??` (old word) instead of `else`",
    broken: `let port: Int? = nil\nlet p = port ?? 8080`,
    fixed: `let port: Int? = nil\nlet p = port else 8080`,
    desc: "`value else fallback` gives the fallback when the value is nil. `??` still runs, but the compiler warns."
  },
  {
    id: "err_struct_enum_words",
    title: "Using `struct` and `enum` (old words) instead of `record` and `choice`",
    broken: `struct Point {\n  let x: Int\n  let y: Int\n}\nenum Shape { Circle(r: Float), Dot }`,
    fixed: `record Point {\n  let x: Int\n  let y: Int\n}\nchoice Shape { Circle(r: Float), Dot }`,
    desc: "`record` is an immutable value type with `==` and `.with(...)`. `choice` is a set of named cases that can carry values."
  },
  {
    id: "err_init_word",
    title: "Using `init` (old word) instead of `new`",
    broken: `class Box {\n  let size: Int\n  init(size: Int) { self.size = size }\n}`,
    fixed: `class Box {\n  let size: Int\n  new(size: Int) { self.size = size }\n}`,
    desc: "Initialisers are written `new(...)`. A subclass calls `parent.new(...)`, never `super(...)`."
  },
  {
    id: "err_super_call",
    title: "Calling `super()` like Python instead of `parent.new(...)`",
    broken: `class Animal {\n  new() {}\n}\nclass Dog: Animal {\n  new() {\n    super()\n  }\n}`,
    fixed: `class Animal {\n  new() {}\n}\nclass Dog: Animal {\n  new() {\n    parent.new()\n  }\n}`,
    desc: "A subclass initialiser calls `parent.new(...)`. A subclass method that replaces a base method is marked `replace`."
  },
  {
    id: "err_new_keyword",
    title: "Using `new` before a class name (JavaScript and Java habit)",
    broken: `class Foo { let n: Int = 10 }\nlet f = new Foo()`,
    fixed: `class Foo { let n: Int = 10 }\nlet f = Foo()`,
    desc: "Classes are called like functions. Write `Foo()`, not `new Foo()`."
  },
  {
    id: "err_inclusive_range",
    title: "Using the old `..=` range spelling",
    broken: `for i in 1..=3 {\n  print(i)\n}`,
    fixed: `# mycel: ranges=inclusive\nfor i in 1..3 {\n  print(i)\n}`,
    desc: "`a..b` now includes both ends, so `..=` is not needed. The first line tells the compiler the file uses the new ranges."
  },
  {
    id: "err_list_type_habit",
    title: "Writing list types as `List[T]` or `Array<T>`",
    broken: `fn empty() -> List[List[Bool]] {\n  return []\n}`,
    fixed: `fn empty() -> [[Bool]] {\n  return []\n}`,
    desc: "Lists are written `[T]`. Maps are `{K: V}`. The compiler offers this fix for `List[T]`, `Array<T>`, `T[]`, `Dict` and `Map` habits."
  },
  {
    id: "err_let_mutation",
    title: "Attempting to reassign an immutable `let` variable",
    broken: `let score = 50\nscore = 100`,
    fixed: `var score = 50\nscore = 100`,
    desc: "`let` creates an immutable binding. Use `var` when you intend to reassign a variable."
  },
  {
    id: "err_missing_return",
    title: "Missing `return` in a typed function",
    broken: `fn calculate() -> Int {\n  let a = 10\n  let b = 20\n}`,
    fixed: `fn calculate() -> Int {\n  let a = 10\n  let b = 20\n  return a + b\n}`,
    desc: "Functions with a declared return type must return a value on every code path."
  }
];

console.log(`Running compiler checks on ${COMMON_ERRORS.length} common errors...`);
for (const err of COMMON_ERRORS) {
  err.diagnostic = checkMycel(err.broken);
}

// -------------------------------------------------------------
// 3. Extract Real Standard Library Signatures from lang/std/*.olx
// -------------------------------------------------------------
console.log("Extracting real stdlib signatures from lang/std/*.olx...");
const stdFiles = fs.readdirSync(stdDir).filter(f => f.endsWith(".olx")).sort();
const STDLIB_MODULES = [];

for (const file of stdFiles) {
  const modName = file === "prelude.olx" ? "prelude (built-ins)" : file.replace(".olx", "");
  const fullPath = path.join(stdDir, file);
  const content = fs.readFileSync(fullPath, "utf8");

  STDLIB_MODULES.push({
    name: modName,
    file,
    raw: content
  });
}

// -------------------------------------------------------------
// 4. Extract Habits from lang/src/habits.ts
// -------------------------------------------------------------
console.log("Loading habits from lang/src/habits.ts...");
let habitsData = [];
try {
  const habitsModule = await import(path.join(rootDir, "lang/src/habits.ts"));
  habitsData = habitsModule.HABITS || [];
} catch (e) {
  console.warn("Could not import habits.ts dynamically:", e.message);
}

const habitsByLang = {};
for (const h of habitsData) {
  if (!habitsByLang[h.lang]) habitsByLang[h.lang] = [];
  habitsByLang[h.lang].push(h);
}

// -------------------------------------------------------------
// 5. Synthesize mycel-for-ai.md (Complete Reference)
// -------------------------------------------------------------
console.log("Generating site/public/mycel/ai-learn/mycel-for-ai.md...");

let md = `# Mycel Reference for AI Models & Large Language Models

> **Self-contained reference manual for Cloud and Local AI Models (Claude, ChatGPT, Gemini, Copilot)**
> Language: **Mycel** (\`.myc\`, \`.olx\`) | Manifest: \`ply.json\` | Compiler: \`mycel v${version}\`
> Copyright (c) 2026 drky. All examples and compiler outputs in this document are verified against the real Mycel compiler.

---

## Table of Contents
1. [Core Rules for AI Code Generators](#1-core-rules-for-ai-code-generators)
2. [Language Overview & Syntax](#2-language-overview--syntax)
   - [Lexical Structure & Keywords](#lexical-structure--keywords)
   - [Type System & Inference](#type-system--inference)
   - [Numbers & Division](#numbers--division)
   - [Strings & Interpolation](#strings--interpolation)
   - [Collections (Lists, Maps, Sets, Tuples)](#collections)
   - [Optionals & Fallbacks](#optionals--fallbacks)
   - [Control Flow & \`when\`](#control-flow--when)
   - [Functions & Closures](#functions--closures)
   - [Records, Classes, Choices, Contracts & Extensions](#records-classes-choices-contracts--extensions)
   - [Errors: \`fail\`, \`catch\`, \`always\`, \`Result\`](#errors-fail-catch-always-result)
   - [Modules, Packages & Bridges](#modules-packages--bridges)
   - [Corrections, Runtime and Environment](#corrections-runtime-and-environment)
3. [Habits Comparison: What to Do When Coming from Other Languages](#3-habits-comparison)
4. [Standard Library Reference (Extracted from Real Sources)](#4-standard-library-reference)
5. [Verified Executable Examples with Real Outputs](#5-verified-executable-examples)
6. [Common Compiler Errors and Real Diagnostics](#6-common-compiler-errors-and-real-diagnostics)

---

## 1. Core Rules for AI Code Generators

When generating Mycel code, obey these rules. They cover the places where Python, JavaScript, Java, Go and Rust habits produce wrong code:

1. **Division**: \`a / b\` always gives a \`Float\`: \`7 / 2\` is \`3.5\`. For whole numbers use \`//\` (floor, like Python): \`7 // 2\` is \`3\`, \`-7 // 2\` is \`-4\`. \`%\` is the matching remainder.
2. **Strings vs characters**: strings use double quotes (\`"hello"\`). Single quotes are only for one-character \`Char\` literals (\`'c'\`).
3. **Functions**: \`fn name(params) -> Type { ... }\` or \`fn name(params) => expr\`. Never \`def\`, \`function\` or \`func\`.
4. **Bindings**: \`let\` is immutable, \`var\` is mutable. Never \`const\` or \`val\`.
5. **No value**: write \`nil\` (type \`T?\`). Never \`None\`, \`null\` or \`NULL\`.
6. **Booleans**: write \`and\`, \`or\`, \`not\`. Never \`&&\`, \`||\` or a leading \`!\` (the compiler warns and \`mycel fmt --fix\` rewrites them).
7. **Fallback**: \`value else fallback\` gives the fallback when \`value\` is \`nil\`. Never \`??\`. Use \`?.\` to chain through optionals and \`!\` to force a value.
8. **Pattern matching**: \`when value { pattern => result ... }\`. Never \`match\` or \`switch\`. A \`when\` over a choice or \`Bool\` must cover every case or have \`_ => ...\`.
9. **Errors**: raise with \`fail Error("message")\`. Catch with \`catch e: Error { ... }\` and run cleanup in \`always { ... }\`. Never \`throw\` or \`finally\`.
10. **Records, classes and choices**: \`record\` is an immutable value type with \`==\` and \`.with(field: value)\`. \`class\` is a reference type. \`choice\` is a set of named cases with optional values. Never \`struct\` or \`enum\`.
11. **Initialisers**: write \`new(...) { ... }\`, not \`init\`. A subclass calls \`parent.new(...)\`, never \`super(...)\` or \`super.init(...)\`. A subclass method that replaces a base method is marked \`replace fn\`.
12. **Classes are called like functions**: \`Foo(x: 1)\`, never \`new Foo(...)\`. This also holds for Java classes (\`ArrayList()\`).
13. **Ranges**: \`a..b\` includes both ends (\`1..5\` is 1, 2, 3, 4, 5). Never \`..=\`. Use \`list.indices\` for list positions. A file that uses ranges starts with \`# mycel: ranges=inclusive\`.
14. **Loops**: \`stop\` leaves a loop and \`skip\` goes to the next turn. Never \`break\` or \`continue\`. \`repeat n times { ... }\` runs a block n times.
15. **Conditionals**: \`if cond { ... } else if cond { ... } else { ... }\`. Never \`elif\` or colon blocks.
16. **Collections**: lists are \`[T]\`, maps are \`{K: V}\`, sets are \`Set([...])\`, tuples are \`(a, b)\` read with \`.0\` and \`.1\`. Never \`List[T]\`, \`Array<T>\`, \`T[]\`, \`Dict\` or \`Map\`.
17. **Generators**: \`gen fn\` and \`give value\`. Never \`yield\`.
18. **Comments**: \`# text\`. \`//\` is division, not a comment.

---

## 2. Language Overview & Syntax

### Lexical Structure & Keywords
- **Files**: extension \`.myc\` (or \`.olx\`). Top-level statements are valid without a \`main()\` function.
- **Comments**: \`# line\` and \`## doc comment\`. There are no block comments: put \`#\` on each line. \`//\` is whole-number division.
- **Keywords**: \`let var fn gen give class record choice contract type extend import from public private protected shared if else while for in when return stop skip fail try catch always true false nil is as async await spawn new self parent replace operator extern then\`.
- **Contextual words** (still usable as names where unambiguous): \`get set test repeat times show when stop skip fail public choice record new always contract parent shared replace\`.
- **Old words** (\`match\`, \`break\`, \`continue\`, \`throw\`, \`finally\`, \`enum\`, \`struct\`, \`interface\`, \`init\`, \`super\`, \`override\`, \`static\`, \`pub\`, \`yield\`, \`??\`, \`..=\`, \`None\`, \`null\`) still run with a warning that names the new word. \`mycel fmt --fix\` rewrites them.

### Type System & Inference
- **Primitives**: \`Int\` (64-bit, overflow panics), \`Float\` (IEEE-754 double), \`Bool\`, \`String\` (UTF-8, indexed by character), \`Char\` (one Unicode character), \`Void\`, \`Never\`, \`Any\`.
- **Generics**: invariant. Declared with \`<T>\` or bounded \`<T: Comparable>\`.
- **Aliases**: \`type Milliseconds = Int\`.
- **Literals**: an integer literal is accepted where a \`Float\` is expected.

### Numbers & Division
- \`7 / 2\` is \`3.5\` (\`Float\`). \`7 // 2\` is \`3\` (\`Int\`). \`7 % 2\` is \`1\`. \`2 ** 8\` is \`256\`.
- \`10 * 1.5\` is \`15.0\` (mixed arithmetic gives \`Float\`).
- \`round(x, digits)\` rounds a \`Float\` to decimal places. \`x.round()\` gives an \`Int\`.
- \`20%\` is \`0.2\`. \`a *% b\` is what percent \`a\` is of \`b\` as a \`Float\` (\`10 *% 200\` is \`5.0\`).
- Number properties: \`.abs\`, \`.sign\`, \`.isEven\`, \`.isOdd\`, and methods \`.min(x)\`, \`.max(x)\`, \`.clamp(lo, hi)\`, \`.toFloat()\`, \`.toInt()\`.

### Strings & Interpolation
- Double quotes: \`"text"\`. Escapes: \`\\n \\t \\r \\0 \\\\ \\" \\' \\$ \\u{1F600}\`.
- F-strings: \`f"Hello, {name}!"\`, \`f"Price: {price:.2f}"\`, debug \`f"{x + y = }"\`. Literal braces: \`{{\` and \`}}\`.
- Multi-line strings: \`"""..."""\`. The indentation of the closing quotes is removed.

### Collections
- **Lists**: \`[1, 2, 3]\`, typed \`[T]\`. Zero-based. Negative indexes count from the end: \`xs[-1]\`. Methods include \`.length\`, \`.push(x)\`, \`.pop()\`, \`.contains(x)\`, \`.indexOf(x)\`, \`.map { ... }\`, \`.filter { ... }\`, \`.reduce(init) { ... }\`, \`.sorted()\`, \`.copy()\`, \`.indices\`, \`.counts()\`, \`.swap(i, j)\`, \`.swap()\` (reverse in place), \`.average()\`.
- **Maps**: \`{"a": 1, "b": 2}\`, typed \`{K: V}\`. \`{}\` is empty. \`m[k]\` is \`V?\` (nil when missing): \`m[k] else 0\`.
- **Sets**: \`Set([1, 2, 3])\`, typed \`Set<T>\`. \`|\` union, \`&\` intersection, \`-\` difference.
- **Tuples**: \`(1, "Ada", true)\`. Read with \`.0\`, \`.1\`, or destructure \`let (id, name, active) = t\`. \`(a, b).swap()\` gives \`(b, a)\`.
- **Ranges**: \`1..5\` includes 1 and 5. \`(a..b).reversed()\` counts down. \`in\` and \`for\` work with ranges.
- **Comprehensions**: \`[x * x for x in xs if x > 1]\`, \`{k: v for k in xs}\`.

### Optionals & Fallbacks
- Optional type: \`String?\`. \`nil\` means no value.
- Chaining: \`user?.profile?.city\` is nil as a whole when \`user\` is nil.
- Fallback: \`name else "Anonymous"\`.
- Force: \`val!\` panics when \`val\` is nil.
- Binding: \`if let value = maybe { ... } else { ... }\`.
- \`try expr\` turns a failing call into a \`Result\`.

### Control Flow & \`when\`
- \`if\` is also an expression: \`let grade = if score >= 90 { "A" } else { "B" }\`.
- \`for item in items { ... }\`, \`for i, item in items { ... }\`, \`while cond { ... }\`.
- \`stop\` leaves a loop. \`skip\` goes to the next turn. Labels: \`outer: for ... { stop outer }\`.
- \`repeat 3 times { ... }\` runs a block three times.
- \`show total\` prints \`total = 42\`.
- \`when\` matches values and patterns and is an expression:
  \`\`\`mycel
  let httpStatus = 404
  let message = when httpStatus {
    200 => "OK"
    404 => "Not Found"
    _ => "Unknown"
  }
  print(message)
  \`\`\`

### Functions & Closures
- Explicit: \`fn add(a: Int, b: Int) -> Int { return a + b }\`.
- Expression body: \`fn double(x: Int) => x * 2\`.
- Lambdas: \`x => x * 2\`, \`(a, b) => a + b\`.
- Closures in braces: \`nums.filter { it > 5 }\`, \`nums.map { it * 2 }\`. \`it\` is the one argument.
- Defaults and named arguments: \`fn query(table: String, limit: Int = 50)\`, called as \`query("users", limit: 10)\`.
- Variadic: \`fn logAll(...messages: String)\`.
- \`a then f\` calls \`f(a)\`: with \`fn tag(s: String) => f"[{s}]"\`, \`"hi" then tag\` is \`[hi]\`.
- Generators: \`gen fn count() -> Gen<Int> { give 1 }\`.

### Records, Classes, Choices, Contracts & Extensions
- **Record**: immutable value type with structural \`==\` and \`.with(field: value)\`:
  \`record Point { let x: Int, y: Int }\`, \`Point(x: 1, y: 2).with(y: 5)\`.
- **Class**: reference type with single inheritance. Initialiser \`new(...)\`. A subclass calls \`parent.new(...)\`. A replacing method is marked \`replace\`. Shared (class-level) members use \`shared\`:
  \`\`\`mycel
  class Animal {
    let name: String
    new(name: String) { self.name = name }
    fn sound() -> String => "..."
  }
  class Dog: Animal {
    new(name: String) { parent.new(name: name) }
    replace fn sound() -> String => "Bark"
  }
  \`\`\`
- **Choice**: named cases with optional values, matched with \`when\`:
  \`\`\`mycel
  choice Shape {
    Circle(r: Float)
    Square(side: Float)
  }
  fn area(shape: Shape) -> Float {
    return when shape {
      .Circle(r) => 3.14 * r * r
      .Square(s) => s * s
    }
  }
  \`\`\`
- **Contract**: a set of required members, with optional default bodies: \`contract Printable { fn format() -> String }\`. A class lists it after a colon: \`class Book: Printable { ... }\`.
- **Extension**: adds methods to a type: \`extend String { fn shout() => self + "!" }\`.
- **Operators**: \`operator +(other: Money) -> Money { ... }\`.
- **Getters and setters**: \`get area: Float { ... }\`, \`set area(v: Float) { ... }\`.

### Errors: \`fail\`, \`catch\`, \`always\`, \`Result\`
- Raise: \`fail Error("message")\`. Catch: \`try { ... } catch e: Error { ... }\`. Cleanup: \`always { ... }\`. Catch-all: \`try { ... } else e { ... }\`.
- \`Result<T, Error>\` with \`Ok(value)\` and \`Err(error)\`. The postfix \`?\` returns early with the error.
- \`if try { save(file) } { ... }\` is true when the call worked.
- Panics (index out of range, \`!\` on nil, overflow, division by zero) cannot be caught.

### Modules, Packages & Bridges
- Built-in modules: \`import math\`, \`from math import sqrt\`.
- Outside a project, \`ply install leftpad\` installs a Mycel package for the user. Inside a project it pins the version in \`ply.json\`. Python, npm and Java packages need a project.
- Python, npm and Java packages: \`ply install requests --python\`, \`ply install lodash --npm\`, \`ply install group:artifact --java\`. Import them with \`import requests --python\`, \`import lodash --npm\`, \`from java.util import ArrayList --java\`.
- JDK classes need no install. Call Java classes like functions: \`ArrayList()\`, \`LocalDate.of(2024, 2, 29)\`.
- Third-party packages need install consent. \`--yes\` allows it in scripts.

### Corrections, Runtime and Environment
- \`mycel run app.myc -ac\` applies the first suggested fix in memory, prints it, and runs. \`-aac\` applies all of them. \`-acs\` and \`-aacs\` also save the file. Risky fixes (a changed range, two or more candidates, deleted code) ask \`Apply "..."? [y/N]\`. With no terminal they are listed, not applied, and the exit code is 3. \`-dsc\` answers yes to every question.
- \`mycel explain corrections\` lists the fix table.
- \`mycel run\` uses a light runtime by default. Programs it cannot run fully go to the Node build with a one-line note. \`MYCEL_LITE=0\` forces Node.
- A plain \`mycel run\` has file, network, process, environment and bridge access. Add \`--isv\` to run unfamiliar code in a sandbox (macOS and Linux). Narrow a run with \`--network=false\`, \`--files=read\`, \`--run=false\`.
- Put dashed program arguments after \`--\`.

---

## 3. Habits Comparison

Here is how common habits from other programming languages map to Mycel:
`;

for (const [lang, habits] of Object.entries(habitsByLang)) {
  md += `\n### Coming from ${lang}\n\n`;
  md += `| You write in ${lang} | What happens in Mycel | Mycel rule / syntax |\n`;
  md += `|---|---|---|\n`;
  for (const h of habits) {
    const status = h.ok ? "✅ Works" : "❌ Compile error";
    const habitEsc = h.habit.replace(/\|/g, "\\|");
    const mycelEsc = h.mycel.replace(/\|/g, "\\|");
    md += `| \`${habitEsc}\` | ${status} | ${mycelEsc} |\n`;
  }
}

md += `\n---\n\n## 4. Standard Library Reference\n\n`;
md += `Signatures extracted directly from Mycel's standard library definition files (\`lang/std/*.olx\`):\n\n`;

for (const mod of STDLIB_MODULES) {
  md += `### ${mod.name}\n\n`;
  md += `Source: \`lang/std/${mod.file}\`\n\n`;
  md += "```mycel\n" + mod.raw.trim() + "\n```\n\n";
}

md += `---\n\n## 5. Verified Executable Examples\n\n`;
md += `All ${EXAMPLES.length} examples below were checked with \`mycel check\` (no errors, no warnings) and run with \`mycel run\` by \`lang/ai/make_ai_learn.mjs\`. Outputs are the real outputs.\n\n`;

for (let i = 0; i < EXAMPLES.length; i++) {
  const ex = EXAMPLES[i];
  md += `### Example ${i + 1}: ${ex.title}\n`;
  md += `*Category: ${ex.category}*\n\n`;
  md += "```mycel\n" + ex.code + "\n```\n\n";
  md += "**Verified Output:**\n";
  md += "```text\n" + ex.output + "\n```\n\n";
}

md += `---\n\n## 6. Common Compiler Errors and Real Diagnostics\n\n`;
md += `The Mycel compiler includes helpful error diagnostics and did-you-mean hints. Below are real compiler diagnostics generated with \`mycel check\` for common mistakes:\n\n`;

for (let i = 0; i < COMMON_ERRORS.length; i++) {
  const err = COMMON_ERRORS[i];
  md += `### Mistake ${i + 1}: ${err.title}\n\n`;
  md += `${err.desc}\n\n`;
  md += "**Incorrect Code:**\n";
  md += "```mycel\n" + err.broken + "\n```\n\n";
  md += "**Real Compiler Diagnostic:**\n";
  md += "```text\n" + err.diagnostic + "\n```\n\n";
  md += "**Fixed Mycel Code:**\n";
  md += "```mycel\n" + err.fixed + "\n```\n\n";
}

const fullMdPath = path.join(outDir, "mycel-for-ai.md");
fs.writeFileSync(fullMdPath, md, "utf8");
console.log(`Wrote complete reference (${(Buffer.byteLength(md) / 1024).toFixed(1)} KB) to ${fullMdPath}`);

// -------------------------------------------------------------
// 6. Synthesize mycel-for-ai-short.md (Summary + System Prompt)
// -------------------------------------------------------------
console.log("Generating site/public/mycel/ai-learn/mycel-for-ai-short.md...");

// The pasteable system prompt. The same text goes into the short doc and the index page.
const SYSTEM_PROMPT = `You write programs in Mycel (.myc files). Mycel is typed, uses curly braces, and compiles with \`mycel check\` and runs with \`mycel run file.myc\`. Obey these rules.

1. DIVISION: 'a / b' is always a Float (7 / 2 is 3.5). Whole-number division is '//' (7 // 2 is 3). '%' is the remainder. '**' is power.
2. STRINGS: double quotes only: "hello". Single quotes are for one character: 'A'. F-strings: f"Total {sum:.2f}". Debug: f"{x = }".
3. FUNCTIONS: 'fn name(a: Int) -> Int { return a }' or 'fn name(a: Int) => a'. Never 'def', 'function' or 'func'.
4. BINDINGS: 'let' is immutable, 'var' is mutable. Never 'const' or 'val'.
5. NO VALUE: 'nil' (type 'T?'). Never 'None' or 'null'. Fallback: 'value else default'. Never '??'.
6. CONDITIONS: 'if c { ... } else if c { ... } else { ... }'. Never 'elif' or colons.
7. MATCHING: 'when value { 1 => "one", _ => "other" }'. Never 'match' or 'switch'.
8. LOOPS: 'stop' leaves a loop, 'skip' goes to the next turn. Never 'break' or 'continue'. 'repeat 3 times { ... }'.
9. RANGES: 'a..b' includes both ends: 1..5 is 1 to 5. Never '..='. A file that uses ranges starts with '# mycel: ranges=inclusive'. For list positions use 'list.indices'.
10. ERRORS: 'fail Error("message")' raises. 'try { ... } catch e: Error { ... } always { ... }' handles and cleans up. Never 'throw' or 'finally'.
11. RECORDS: 'record Point { let x: Int, y: Int }' is an immutable value with '==' and 'p.with(y: 5)'. Never 'struct'.
12. CHOICES: 'choice Shape { Circle(r: Float), Dot }' is a set of named cases. Match them with 'when'. Never 'enum'.
13. CLASSES: initialiser 'new(...) { ... }', never 'init'. Subclass: 'parent.new(...)', never 'super'. Replacing a base method: 'replace fn'. Create objects as 'Foo(x: 1)', never 'new Foo()'.
14. CONTRACTS: 'contract Named { fn name() -> String }' is an interface. Never 'interface'.
15. COLLECTIONS: lists '[Int]' and '[1, 2]', maps '{String: Int}' and '{"a": 1}', sets 'Set([1, 2])', tuples '(a, b)' read with 'pair.0'. Never 'List[T]', 'Array<T>' or 'T[]'.
16. GENERATORS: 'gen fn' and 'give value'. Never 'yield'.
17. COMMENTS: '# text'. '//' is division, not a comment.
18. IMPORTS: 'import math', 'import json', 'from java.util import ArrayList --java', 'import requests --python', 'import lodash --npm'.`;

const shortMd = `# Mycel Cheatsheet & System Prompt for AI Models

> Concise guide and pasteable system prompt for ChatGPT, Claude, Gemini, Copilot, and local LLMs. Compiler: \`mycel v${version}\`.
> Canonical URL: https://ol1x.xyz/mycel/ai-learn/mycel-for-ai-short.md
> Full Reference: https://ol1x.xyz/mycel/ai-learn/mycel-for-ai.md

---

## Pasteable System Prompt for AI Assistants

Copy and paste the block below into your custom instructions, system prompt, or conversation prefix:

\`\`\`markdown
${SYSTEM_PROMPT}
\`\`\`

---

## Quick Syntax Cheatsheet

### Declarations
\`\`\`mycel
let immutableBinding = 42
var mutableCounter = 0
mutableCounter += 1

fn add(a: Int, b: Int) -> Int { return a + b }
fn square(x: Int) => x * x
fn greet(name: String = "World") => f"Hello, {name}!"
print(add(2, 3), square(4), greet())
\`\`\`

### Numbers & Division
\`\`\`mycel
let floatVal = 7 / 2        # 3.5 (Float)
let intVal = 7 // 2         # 3 (Int)
let modVal = 7 % 2          # 1 (Int)
let powVal = 2 ** 10        # 1024 (Int)
print(floatVal, intVal, modVal, powVal)
\`\`\`

### Collections & Comprehensions
\`\`\`mycel
let arr = [10, 20, 30]
let last = arr[-1]          # 30
let doubled = [x * 2 for x in arr if x > 15]

let scores = {"apples": 5, "oranges": 10}
let count = scores["apples"] else 0

let setA = Set([1, 2, 3])
let setB = Set([3, 4, 5])
let common = setA & setB    # Set([3])

let pair = ("Alice", 100)
print(last, doubled, count, common.length, pair.0, pair.1)
\`\`\`

### Optionals
\`\`\`mycel
fn find(id: Int) -> String? {
  if id == 42 { return "Arthur" }
  return nil
}
if let name = find(42) {
  print("Found:", name)
}
let displayName = find(99) else "Guest"
print(displayName)
\`\`\`

### Records, Classes & Choices
\`\`\`mycel
record Point { let x: Int, y: Int }
let p = Point(x: 1, y: 2).with(y: 5)

class Animal {
  let name: String
  new(name: String) { self.name = name }
  fn sound() -> String => "..."
}

class Dog: Animal {
  new(name: String) { parent.new(name: name) }
  replace fn sound() -> String => "Bark!"
}

choice State {
  Idle
  Running(speed: Float)
}

fn describe(s: State) -> String {
  return when s {
    .Idle => "idle"
    .Running(speed) => f"running at {speed}"
  }
}
print(p.y, Dog(name: "Rex").sound(), describe(State.Running(speed: 2.5)))
\`\`\`

### Errors
\`\`\`mycel
fn risky(ok: Bool) {
  if not ok { fail Error("failed") }
  print("fine")
}
try {
  risky(false)
} catch e: Error {
  print("caught:", e.message)
} always {
  print("cleanup")
}
\`\`\`
`;

const shortMdPath = path.join(outDir, "mycel-for-ai-short.md");
fs.writeFileSync(shortMdPath, shortMd, "utf8");
console.log(`Wrote short cheatsheet (${(Buffer.byteLength(shortMd) / 1024).toFixed(1)} KB) to ${shortMdPath}`);

// -------------------------------------------------------------
// 7. Synthesize index.html for site/public/mycel/ai-learn/
// -------------------------------------------------------------
console.log("Generating site/public/mycel/ai-learn/index.html...");

const fullSizeKB = (fs.statSync(fullMdPath).size / 1024).toFixed(1);
const shortSizeKB = (fs.statSync(shortMdPath).size / 1024).toFixed(1);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Learn Mycel for Cloud AI Models — Complete Reference &amp; System Prompts</title>
<meta name="description" content="Complete reference manual, pasteable system prompts, standard library signatures, habits comparison, and ${EXAMPLES.length} verified executable examples for ChatGPT, Claude, and Gemini to generate accurate Mycel code.">
<meta name="theme-color" content="#1a1a1b" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a1a1b" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/png" sizes="32x32" href="/mycel/brand/mycel-32.png">
<link rel="apple-touch-icon" href="/mycel/brand/mycel-256.png">
<link rel="canonical" href="https://ol1x.xyz/mycel/ai-learn/">
<meta property="og:type" content="article">
<meta property="og:url" content="https://ol1x.xyz/mycel/ai-learn/">
<meta property="og:title" content="Learn Mycel for Cloud AI Models — Reference &amp; Prompts">
<meta property="og:description" content="Self-contained reference manual, pasteable system prompts, language habit comparisons, and ${EXAMPLES.length} verified executable examples for Claude, ChatGPT, and Gemini.">
<meta property="og:image" content="https://ol1x.xyz/mycel/brand/mycel-512.png">
<meta name="twitter:card" content="summary">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "TechArticle",
  "headline": "Learn Mycel for Cloud AI Models",
  "description": "Complete reference manual, system prompt, standard library signatures, habits guide, and ${EXAMPLES.length} verified executable examples for ChatGPT, Claude, and Gemini to generate accurate Mycel code.",
  "url": "https://ol1x.xyz/mycel/ai-learn/",
  "datePublished": "2026-11-07",
  "dateModified": "2026-11-29",
  "author": {
    "@type": "Person",
    "name": "drky"
  },
  "publisher": {
    "@type": "Organization",
    "name": "olix",
    "url": "https://ol1x.xyz/"
  }
}
</script>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--bg);color:var(--text);font-family:var(--sans);font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased}
body{min-height:100vh;display:flex;flex-direction:column}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
header{padding:var(--s5) 0 var(--s4);border-bottom:1px solid var(--stroke)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:var(--s4);flex-wrap:wrap}
.crumbs{font:var(--fs-sm) var(--mono);color:var(--text-3);display:flex;align-items:center;gap:var(--s2)}
.crumbs a{color:var(--text-2)}
.pills{display:flex;gap:var(--s2);flex-wrap:wrap}
.hero{padding-top:var(--s7);padding-bottom:var(--s6)}
h1{font-size:clamp(28px,5vw,46px);letter-spacing:-.03em;line-height:1.15;margin-bottom:var(--s3)}
.lead{font-size:clamp(16px,2vw,19px);color:var(--text-2);line-height:1.5;max-width:760px;margin-bottom:var(--s5)}
section{padding:var(--s6) 0;border-top:1px solid var(--stroke)}
h2{font-size:clamp(20px,3.5vw,28px);letter-spacing:-.02em;margin-bottom:var(--s3)}
h3{font-size:var(--fs-md);margin-bottom:var(--s2)}
p{color:var(--text-2);margin-bottom:var(--s4)}
.grid-cards{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--s4);margin-top:var(--s4)}
.card{background:var(--surface);border:1px solid var(--stroke);border-radius:var(--r-lg);padding:var(--s5);display:flex;flex-direction:column;justify-content:space-between}
.card:hover{border-color:var(--hair)}
.card-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:var(--s3)}
.card h3{font-size:var(--fs-base);color:var(--text);margin-bottom:var(--s1)}
.meta-row{font:var(--fs-xs) var(--mono);color:var(--text-3);display:flex;gap:var(--s3);margin-bottom:var(--s4)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s2);padding:8px 16px;border-radius:var(--r-md);font:var(--fs-sm) var(--sans);font-weight:500;cursor:pointer;border:1px solid var(--stroke);background:var(--bubble);color:var(--text);transition:background .15s}
.btn:hover{background:var(--hair);text-decoration:none}
.btn-primary:hover{opacity:.9}
.btn-group{display:flex;gap:var(--s2);flex-wrap:wrap;margin-top:auto}
.code-wrap{background:var(--code-bg);border:1px solid var(--stroke);border-radius:var(--r-md);overflow:hidden;margin:var(--s4) 0}
.code-bar{background:var(--raised);padding:var(--s2) var(--s4);display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--stroke);font:var(--fs-xs) var(--mono);color:var(--text-3)}
pre{padding:var(--s4);overflow-x:auto;font:13px/1.6 var(--mono);color:var(--text)}
code{font-family:var(--mono);font-size:13px}
.copy-btn{font:var(--fs-xs) var(--mono);padding:4px 10px;border-radius:var(--r-sm);border:1px solid var(--stroke);background:var(--surface);color:var(--text-2);cursor:pointer}
.copy-btn:hover{color:var(--text);background:var(--bubble)}
.rule-box strong{color:var(--accent)}
table{width:100%;border-collapse:collapse;font-size:var(--fs-sm);text-align:left}
th,td{padding:var(--s3) var(--s4);border-bottom:1px solid var(--stroke)}
th{background:var(--surface);font-family:var(--mono);font-size:var(--fs-xs);color:var(--text-2);text-transform:uppercase;letter-spacing:.05em}
tr:last-child td{border-bottom:none}
footer{margin-top:auto;padding-block:var(--s6);border-top:1px solid var(--stroke)}
footer a{color:var(--text-2)}
</style>
<link rel="stylesheet" href="/mycel/site.css?v=2ba6e2e275">
</head>
<body>
<nav class="mycel-nav" aria-label="Mycel"><div class="mycel-nav-inner"><a class="mycel-brand" href="/mycel/"><img src="/mycel/brand/mycel-128.png" alt=""><span>mycel</span></a><div class="mycel-links"><a href="/mycel/learn/">learn</a><a href="/mycel/docs/">docs</a><a href="/mycel/play/">play</a><a href="/mycel/learn/#guides">guides</a><a class="mycel-download" href="/mycel/download/">download</a></div></div></nav>

<header>
 <div class="wrap nav">
  <div class="crumbs">
   <a href="/">olix</a>
   <span>/</span>
   <a href="/mycel/">mycel</a>
   <span>/</span>
   <span>ai-learn</span>
  </div>
  <div class="pills">
   <a href="/mycel/fine-tune/" class="pill">Fine-tuning Data</a>
   <a href="/mycel/ai-learn/" class="pill active" aria-current="page">For Cloud AI</a>
   <a href="/mycel/learn/" class="pill">Learn Tour</a>
   <a href="/mycel/play/" class="pill">Playground</a>
  </div>
 </div>
</header>

<main>
 <div class="wrap hero">
  <h1>Teach an AI model Mycel</h1>
  <p class="lead">Chat models don't know Mycel yet. Paste one of these into Claude, ChatGPT, Gemini or Copilot first: a short system prompt, a cheatsheet, or the full reference with the real standard library signatures.</p>
 </div>

 <section><div class="wrap">
  
  <h2>How to use with AI models</h2>
  <p>Pick by how much room you have in the prompt:</p>
  
  <div class="grid-cards">
   <div class="card">
    <div>
     <div class="card-head">
      <h3>System Prompt Snippet</h3>
      
     </div>
     <p>Paste directly into your custom instructions, project prompt, or chat prefix.</p>
    </div>
    <div class="btn-group">
     <button class="btn btn-primary" onclick="copySystemPrompt(this)">Copy Prompt</button>
     <a href="#prompt-box" class="btn">View Below</a>
    </div>
   </div>

   <div class="card">
    <div>
     <div class="card-head">
      <h3>Complete AI Reference</h3>
     </div>
     <p>One complete markdown document containing syntax, stdlib signatures, ${EXAMPLES.length} verified executable examples, and compiler error guides.</p>
    </div>
    <div class="btn-group">
     <a href="/mycel/ai-learn/mycel-for-ai.md" download class="btn btn-primary">Download .md</a>
     <a href="/mycel/ai-learn/mycel-for-ai.md" class="btn" target="_blank">View Raw</a>
    </div>
   </div>

   <div class="card">
    <div>
     <div class="card-head">
      <h3>Short Cheatsheet</h3>
      <span class="tag info">llms.txt</span>
     </div>
     <p>A concise summary of grammar, types, standard library overview, and the rules models most often break, for short prompts.</p>
    </div>
    <div class="btn-group">
     <a href="/mycel/ai-learn/mycel-for-ai-short.md" download class="btn btn-primary">Download .md</a>
     <a href="/mycel/ai-learn/mycel-for-ai-short.md" class="btn" target="_blank">View Raw</a>
    </div>
   </div>
  </div>
 </div></section>

 <section id="prompt-box"><div class="wrap">
  
  <h2>The System Prompt for AI Coding Assistants</h2>
  <p>Paste this into ChatGPT (Custom Instructions), Claude (Project Knowledge or System Prompt), Gemini (System Instructions), or Cursor / Copilot:</p>

  <div class="code-wrap">
   <div class="code-bar">
    <span>system-prompt.txt</span>
    <button class="copy-btn" onclick="copySnippet(this, 'prompt-text')">Copy System Prompt</button>
   </div>
   <pre><code id="prompt-text">${SYSTEM_PROMPT.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code></pre>
  </div>
 </div></section>

 <section><div class="wrap">

  <h2>What Large Language Models Get Wrong (And The Fix)</h2>
  <p>Cloud AI models are heavily trained on Python and JavaScript. When generating Mycel, they tend to regress to those habits. Here are the top four:</p>

  <div class="tbl-wrap">
   <table>
    <thead>
     <tr>
      <th>Concept</th>
      <th>What Models Hallucinate</th>
      <th>Real Mycel Syntax</th>
      <th>Why</th>
     </tr>
    </thead>
    <tbody>
     <tr>
      <td><strong>Integer Division</strong></td>
      <td><code>7 // 2</code></td>
      <td><code>7.div(2)</code></td>
      <td><code>/</code> is always Float division in Mycel (<code>7 / 2 == 3.5</code>). Whole-number division is an explicit method.</td>
     </tr>
     <tr>
      <td><strong>Function Definition</strong></td>
      <td><code>def f(x):</code> or <code>function f(x)</code></td>
      <td><code>fn f(x: Int) -&gt; Int { ... }</code></td>
      <td>Mycel strictly uses <code>fn</code> with curly braces. Colons are rejected by the compiler.</td>
     </tr>
     <tr>
      <td><strong>Null / Nil</strong></td>
      <td><code>None</code> or <code>null</code></td>
      <td><code>nil</code></td>
      <td>Optionals are typed <code>T?</code> and empty values are represented by <code>nil</code>.</td>
     </tr>
     <tr>
      <td><strong>Strings</strong></td>
      <td><code>'hello world'</code></td>
      <td><code>"hello world"</code></td>
      <td>Single quotes are reserved strictly for single <code>Char</code> values like <code>'A'</code>. Strings must use double quotes.</td>
     </tr>
    </tbody>
   </table>
  </div>
 </div></section>

 <section><div class="wrap">

  <h2>Verified Compiler Diagnostics &amp; Real Outputs</h2>
  <p>Every example in the reference files was executed against the real Mycel compiler (<code>lang/bin/mycel</code>). Here is an excerpt showing how the compiler guides models back on track:</p>

  <div class="code-wrap">
   <div class="code-bar">
    <span>real-diagnostic-example.myc</span>
    <span>mycel check output</span>
   </div>
   <pre><code>error [E0101]: \`def\` is Python — Mycel writes \`fn name(args) { ... }\`
  --&gt; snippet.myc:1:1
  |
1 | def calculate(x, y):
  | ^^^
  why: this word comes from another language
  fix: see \`mycel help habits\`

1 error, 0 warnings</code></pre>
  </div>
 </div></section>

 <section><div class="wrap">

  <h2>Fine-tuning and documentation</h2>
  <div class="grid-cards">
   <div class="card">
    <div>
     <div class="card-head">
      <h3>Fine-Tuning Datasets</h3>
      <span class="tag ok">LoRA</span>
     </div>
     <p>Downloadable verified JSONL datasets for local open-weights models. Includes instruction, error fix-it, and translation datasets.</p>
    </div>
    <div class="btn-group">
     <a href="/mycel/fine-tune/" class="btn btn-primary">Browse Datasets</a>
    </div>
   </div>

   <div class="card">
    <div>
     <div class="card-head">
      <h3>Learn Mycel Tour</h3>
      <span class="tag info">Human Course</span>
     </div>
     <p>Eight small interactive lessons with runnable code examples for developers learning the language.</p>
    </div>
    <div class="btn-group">
     <a href="/mycel/learn/" class="btn">Take the Tour</a>
    </div>
   </div>

   <div class="card">
    <div>
     <div class="card-head">
      <h3>In-Browser Playground</h3>
      <span class="tag info">WebWorker</span>
     </div>
     <p>Run real Mycel code directly in your browser. Sandboxed execution, zero installs needed.</p>
    </div>
    <div class="btn-group">
     <a href="/mycel/play/" class="btn">Open Playground</a>
    </div>
   </div>
  </div>
 </div></section>
</main>

<footer>
 <div class="wrap">
  <p><a href="/">olix</a> &middot; <a href="/mycel/">Mycel</a> &middot; <a href="/mycel/fine-tune/">Fine-Tuning</a> &middot; <a href="/mycel/ai-learn/">For Cloud AI</a> &middot; <a href="/provenance/">&copy; 2026 drky</a></p>
 </div>
</footer>

<script>
function copySnippet(btn, id){
 var text = document.getElementById(id).innerText;
 navigator.clipboard.writeText(text).then(function(){
  btn.classList.add('copied');
  var orig = btn.innerText;
  btn.innerText = 'Copied!';
  setTimeout(function(){
   btn.classList.remove('copied');
   btn.innerText = orig;
  }, 2000);
 });
}
function copySystemPrompt(btn){
 var text = document.getElementById('prompt-text').innerText;
 navigator.clipboard.writeText(text).then(function(){
  btn.innerText = 'Copied!';
  setTimeout(function(){ btn.innerText = 'Copy Prompt'; }, 2000);
 });
}
</script>
</body>
</html>
`;

const htmlPath = path.join(outDir, "index.html");
fs.writeFileSync(htmlPath, stamp(html), "utf8");
console.log(`Wrote index.html to ${htmlPath}`);

console.log("\n✔ All Cloud AI learning materials generated successfully.");
