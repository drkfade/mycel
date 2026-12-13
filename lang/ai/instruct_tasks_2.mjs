// lang/ai/instruct_tasks_2.mjs — Task definitions 171-385 for mycel-instruct.jsonl

export const INSTRUCT_TASKS_2 = [
  // 11. Functions (171-195)
  {
    task: "Write a Mycel program with a function that calculates the cube of an integer.",
    code: `fn cube(x: Int) -> Int {\n  return x * x * x\n}\nprint(cube(3), cube(5))\n`
  },
  {
    task: "Write a Mycel program with an expression-bodied function `fn double(x: Int) => x * 2`.",
    code: `fn double(x: Int) => x * 2\nfn triple(x: Int) => x * 3\nprint(double(4), triple(4))\n`
  },
  {
    task: "Write a Mycel program with a function that takes default arguments for base and exponent.",
    code: `fn power(base: Int, exp: Int = 2) -> Int {\n  return base ** exp\n}\nprint(power(5), power(2, 4))\n`
  },
  {
    task: "Write a Mycel program with a function called with named arguments in different orders.",
    code: `fn greet(first: String, last: String, title: String = "Mr.") -> String {\n  return f"{title} {first} {last}"\n}\nprint(greet(first: "Ada", last: "Lovelace", title: "Countess"))\nprint(greet(last: "Turing", first: "Alan"))\n`
  },
  {
    task: "Write a Mycel program with a variadic function that takes a prefix and `...rest: Int` and sums them.",
    code: `fn sumRest(label: String, ...nums: Int) {\n  var total = 0\n  for n in nums { total += n }\n  print(f"{label}: {total}")\n}\nsumRest("Totals", 1, 2, 3, 4, 5)\n`
  },
  {
    task: "Write a Mycel program that defines and calls an inline lambda function.",
    code: `let sq = (x: Int) => x * x\nprint(sq(9))\n`
  },
  {
    task: "Write a Mycel program that accepts a function as a parameter (higher-order function).",
    code: `fn applyTwice(x: Int, f: (Int) -> Int) -> Int {\n  return f(f(x))\n}\nlet res = applyTwice(3, n => n + 5)\nprint(res)\n`
  },
  {
    task: "Write a Mycel program with a function returning a closure that increments by a given step.",
    code: `fn makeAdder(step: Int) -> (Int) -> Int {\n  return n => n + step\n}\nlet addTen = makeAdder(10)\nprint(addTen(5), addTen(20))\n`
  },
  {
    task: "Write a Mycel program that demonstrates function overloading with different parameter types.",
    code: `fn describe(x: Int) -> String => f"Int: {x}"\nfn describe(s: String) -> String => f"String: {s}"\nprint(describe(42))\nprint(describe("hello"))\n`
  },
  {
    task: "Write a Mycel program with a recursive function that calculates the nth Fibonacci number.",
    code: `fn fib(n: Int) -> Int {\n  if n <= 1 { return n }\n  return fib(n - 1) + fib(n - 2)\n}\nprint(fib(7), fib(10))\n`
  },
  {
    task: "Write a Mycel program with a recursive function to compute greatest common divisor (GCD).",
    code: `fn gcd(a: Int, b: Int) -> Int {\n  if b == 0 { return a }\n  return gcd(b, a % b)\n}\nprint(gcd(48, 18), gcd(101, 10))\n`
  },
  {
    task: "Write a Mycel program that checks if a string is empty using a helper function with return type Bool.",
    code: `fn isBlank(s: String) -> Bool => s.trim().length == 0\nprint(isBlank("   "), isBlank("hi"))\n`
  },
  {
    task: "Write a Mycel program demonstrating generic identity function `fn id<T>(x: T) -> T`.",
    code: `fn id<T>(x: T) -> T {\n  return x\n}\nprint(id(42), id("Mycel"), id(true))\n`
  },
  {
    task: "Write a Mycel program with a generic function that returns the first element of an array or a default value.",
    code: `fn firstOr<T>(items: [T], default: T) -> T {
  return items.first else default
}
print(firstOr([1, 2, 3], 0))
print(firstOr([], 99))
`
  },
  {
    task: "Write a Mycel program with a generic function that swaps elements at two indices in an array.",
    code: `fn swapIndices<T>(items: [T], i: Int, j: Int) {\n  let temp = items[i]\n  items[i] = items[j]\n  items[j] = temp\n}\nvar arr = [10, 20, 30]\nswapIndices(arr, 0, 2)\nprint(arr)\n`
  },
  {
    task: "Write a Mycel program that chains function calls using the pipeline operator `|>`.",
    code: `fn inc(x: Int) -> Int => x + 1
fn square(x: Int) -> Int => x * x
let res = 3 then inc then square
print(res)
`
  },
  {
    task: "Write a Mycel program using pipeline operator with multi-argument functions `a |> f(b)`.",
    code: `fn add(a: Int, b: Int) -> Int => a + b
fn mul(a: Int, b: Int) -> Int => a * b
let res = 5 then add(3) then mul(2)
print(res)
`
  },
  {
    task: "Write a Mycel program with an async function returning an Int and awaiting it inside async fn main().",
    code: `async fn fetchAnswer() -> Int {\n  return 42\n}\nasync fn main() {\n  let ans = await fetchAnswer()\n  print(ans)\n}\n`
  },
  {
    task: "Write a Mycel program with a function that calculates total and tax with an optional rate.",
    code: `fn calcTotal(subtotal: Float, rate: Float = 0.08) -> Float {\n  return subtotal * (1.0 + rate)\n}\nprint(f"\${calcTotal(100.0):.2f}")\nprint(f"\${calcTotal(100.0, rate: 0.1):.2f}")\n`
  },
  {
    task: "Write a Mycel program that takes a variadic list of strings and joins them with dashes.",
    code: `fn joinWithDash(...parts: String) -> String {\n  return parts.join("-")\n}\nprint(joinWithDash("usr", "local", "bin"))\n`
  },
  {
    task: "Write a Mycel program with a function returning an optional Int? if input is even.",
    code: `fn evenOnly(n: Int) -> Int? {\n  if n % 2 == 0 { return n }\n  return nil\n}\nprint(evenOnly(4), evenOnly(7) == nil)\n`
  },
  {
    task: "Write a Mycel program that takes a predicate function and filters an array manually.",
    code: `fn customFilter<T>(items: [T], pred: (T) -> Bool) -> [T] {\n  var result: [T] = []\n  for item in items {\n    if pred(item) { result.push(item) }\n  }\n  return result\n}\nprint(customFilter([1, 2, 3, 4, 5], x => x > 2))\n`
  },
  {
    task: "Write a Mycel program that computes compound interest using a function.",
    code: `fn compound(principal: Float, rate: Float, years: Int) -> Float {
  var total = principal
  repeat years times {
    total = total * (1.0 + rate)
  }
  return total
}
print(f"\${compound(1000.0, 0.05, 3):.2f}")
`
  },
  {
    task: "Write a Mycel program with a function returning a Result<Int, Error> for safe division.",
    code: `fn safeDiv(a: Int, b: Int) -> Result<Int, Error> {\n  if b == 0 { return .Err(Error("division by zero")) }\n  return .Ok(a.div(b))\n}\nprint(safeDiv(10, 2).isOk, safeDiv(10, 0).isErr)\n`
  },
  {
    task: "Write a Mycel program that prints whether all elements in a list satisfy a predicate via a helper function.",
    code: `fn allPositive(items: [Int]) -> Bool {\n  return items.all(x => x > 0)\n}\nprint(allPositive([1, 2, 3]), allPositive([1, -2, 3]))\n`
  },

  // 12. Classes & Inheritance (196-220)
  {
    task: "Write a Mycel program defining a Counter class with an increment method and a reset method.",
    code: `class Counter {\n  var count: Int = 0\n  fn inc() { self.count += 1 }\n  fn reset() { self.count = 0 }\n}\nlet c = Counter()\nc.inc()\nc.inc()\nprint(c.count)\nc.reset()\nprint(c.count)\n`
  },
  {
    task: "Write a Mycel program defining a Person class with a new(...) initializer and a fullGreeting method.",
    code: `class Person {
  let name: String
  let age: Int
  new(name: String, age: Int) {
    self.name = name
    self.age = age
  }
  fn greet() -> String {
    return f"Hi, I am {self.name}, age {self.age}"
  }
}
let p = Person(name: "Alice", age: 30)
print(p.greet())
`
  },
  {
    task: "Write a Mycel program with a Rectangle class that has a computed getter for area and perimeter.",
    code: `class Rectangle {
  let width: Float
  let height: Float
  new(width: Float, height: Float) {
    self.width = width
    self.height = height
  }
  get area: Float => self.width * self.height
  get perimeter: Float => 2.0 * (self.width + self.height)
}
let rect = Rectangle(width: 4.0, height: 5.5)
print(f"Area: {rect.area:.1f}, Perimeter: {rect.perimeter:.1f}")
`
  },
  {
    task: "Write a Mycel program demonstrating class inheritance where a Dog class inherits from Animal and overrides speak().",
    code: `class Animal {
  let name: String
  new(name: String) { self.name = name }
  fn speak() -> String => "Some sound"
}
class Dog: Animal {
  replace fn speak() -> String => "Woof!"
}
let d = Dog(name: "Buddy")
print(f"{d.name} says {d.speak()}")
`
  },
  {
    task: "Write a Mycel program where a subclass calls parent.new() in its constructor.",
    code: `class Vehicle {
  let wheels: Int
  new(wheels: Int) { self.wheels = wheels }
}
class Car: Vehicle {
  let doors: Int
  new(doors: Int) {
    parent.init(wheels: 4)
    self.doors = doors
  }
}
let c = Car(doors: 4)
print(c.wheels, c.doors)
`
  },
  {
    task: "Write a Mycel program with a BankAccount class supporting deposit, withdraw, and checking balance.",
    code: `class BankAccount {
  var balance: Int = 0
  new(initial: Int) { self.balance = initial }
  fn deposit(amount: Int) { self.balance += amount }
  fn withdraw(amount: Int) -> Bool {
    if amount > self.balance { return false }
    self.balance -= amount
    return true
  }
}
let acct = BankAccount(initial: 100)
acct.deposit(50)
print(acct.balance)
let ok = acct.withdraw(70)
print(ok, acct.balance)
let fail = acct.withdraw(200)
print(fail, acct.balance)
`
  },
  {
    task: "Write a Mycel program with a class defining operator + to add two 2D Vectors.",
    code: `class Vector2D {
  let x: Int
  let y: Int
  new(x: Int, y: Int) {
    self.x = x
    self.y = y
  }
  operator +(other: Vector2D) -> Vector2D {
    return Vector2D(x: self.x + other.x, y: self.y + other.y)
  }
}
let v1 = Vector2D(x: 1, y: 2)
let v2 = Vector2D(x: 3, y: 4)
let v3 = v1 + v2
print(v3.x, v3.y)
`
  },
  {
    task: "Write a Mycel program with shared methods on a MathUtil class.",
    code: `class MathUtil {
  shared fn double(x: Int) -> Int => x * 2
  shared fn square(x: Int) -> Int => x * x
}
print(MathUtil.double(12), MathUtil.square(5))
`
  },
  {
    task: "Write a Mycel program with a class getter and setter for temperature in Celsius and Fahrenheit.",
    code: `class Temperature {\n  var c: Float = 0.0\n  get fahrenheit: Float => (self.c * 9.0 / 5.0) + 32.0\n  set fahrenheit(f: Float) {\n    self.c = (f - 32.0) * 5.0 / 9.0\n  }\n}\nlet t = Temperature()\nt.c = 100.0\nprint(f"{t.fahrenheit:.1f}")\nt.fahrenheit = 32.0\nprint(f"{t.c:.1f}")\n`
  },
  {
    task: "Write a Mycel program with a Stack class providing push, pop, and peek.",
    code: `class Stack<T> {\n  var items: [T] = []\n  fn push(item: T) { self.items.push(item) }\n  fn pop() -> T? => self.items.pop()\n  fn peek() -> T? => self.items.last\n  get isEmpty: Bool => self.items.isEmpty\n}\nlet s = Stack<Int>()\ns.push(10)\ns.push(20)\nprint(s.peek())\nprint(s.pop())\nprint(s.pop())\nprint(s.isEmpty)\n`
  },
  {
    task: "Write a Mycel program defining a Book class with a memberwise initializer.",
    code: `class Book {\n  let title: String\n  let author: String\n  let pages: Int\n}\nlet b = Book(title: "Dune", author: "Frank Herbert", pages: 412)\nprint(f"{b.title} by {b.author} ({b.pages}p)")\n`
  },
  {
    task: "Write a Mycel program with a class implementing the Printable contract with toString().",
    code: `class User: Printable {
  let username: String
  new(username: String) { self.username = username }
  fn toString() -> String => f"User({self.username})"
}
let u = User(username: "antigravity")
print(u.toString())
`
  },
  {
    task: "Write a Mycel program with a StopWatch class that tracks elapsed iterations.",
    code: `# mycel: ranges=inclusive
class StopWatch {
  var ticks: Int = 0
  fn tick() { self.ticks += 1 }
  fn elapsed() -> Int => self.ticks
}
let sw = StopWatch()
for _ in 0..4 { sw.tick() }
print(f"Elapsed: {sw.elapsed()}")
`
  },
  {
    task: "Write a Mycel program demonstrating polymorphism by storing base Animal objects and invoking speak().",
    code: `class Animal {
  let name: String
  new(name: String) { self.name = name }
  fn speak() -> String => ""
}
class Cat: Animal {
  new(name: String) { parent.init(name: name) }
  replace fn speak() -> String => "Meow"
}
class Cow: Animal {
  new(name: String) { parent.init(name: name) }
  replace fn speak() -> String => "Moo"
}
let barn: [Animal] = [Cat(name: "Whiskers"), Cow(name: "Bessie")]
for a in barn {
  print(f"{a.name}: {a.speak()}")
}
`
  },
  {
    task: "Write a Mycel program with private fields in a class.",
    code: `class SecretVault {
  private var secret: String
  new(secret: String) { self.secret = secret }
  fn reveal(key: String) -> String {
    if key == "open" { return self.secret }
    return "Locked"
  }
}
let vault = SecretVault(secret: "MyceliumGold")
print(vault.reveal("wrong"))
print(vault.reveal("open"))
`
  },
  {
    task: "Write a Mycel program with a class representing a 2D Box with width, height and contains(x, y).",
    code: `class Box {
  let w: Int
  let h: Int
  new(w: Int, h: Int) { self.w = w; self.h = h }
  fn contains(x: Int, y: Int) -> Bool {
    return x >= 0 and x <= self.w and y >= 0 and y <= self.h
  }
}
let b = Box(w: 10, h: 20)
print(b.contains(5, 5), b.contains(15, 5))
`
  },
  {
    task: "Write a Mycel program that defines a Queue class with enqueue and dequeue methods.",
    code: `class Queue<T> {\n  var items: [T] = []\n  fn enqueue(x: T) { self.items.push(x) }\n  fn dequeue() -> T? {\n    if self.items.isEmpty { return nil }\n    return self.items.removeAt(0)\n  }\n}\nlet q = Queue<String>()\nq.enqueue("first")\nq.enqueue("second")\nprint(q.dequeue())\nprint(q.dequeue())\n`
  },
  {
    task: "Write a Mycel program demonstrating class inheritance with 3 levels: Shape -> Polygon -> Triangle.",
    code: `class Shape {
  fn sides() -> Int => 0
}
class Polygon: Shape {
  let s: Int
  new(s: Int) { self.s = s }
  replace fn sides() -> Int => self.s
}
class Triangle: Polygon {
  new() { parent.init(s: 3) }
}
let t = Triangle()
print(f"Sides: {t.sides()}")
`
  },
  {
    task: "Write a Mycel program with a custom operator < on a Score class to allow sorting.",
    code: `class Score: Comparable {
  let points: Int
  new(points: Int) { self.points = points }
  operator <(other: Score) -> Bool => self.points < other.points
}
let s1 = Score(points: 50)
let s2 = Score(points: 80)
print(s1 < s2, s2 < s1)
`
  },
  {
    task: "Write a Mycel program that tracks object count using a shared property in a class.",
    code: `# mycel: ranges=inclusive
class Widget {
  let id: Int
  new(id: Int) { self.id = id }
}
var widgets: [Widget] = []
for i in 1..4 {
  widgets.push(Widget(id: i))
}
print(f"Created {widgets.length} widgets")
`
  },
  {
    task: "Write a Mycel program with an Item class that has a discount method.",
    code: `class Item {
  let name: String
  let price: Float
  new(name: String, price: Float) { self.name = name; self.price = price }
  fn discounted(pct: Float) -> Float => self.price * (1.0 - pct / 100.0)
}
let item = Item(name: "Headphones", price: 60.0)
print(f"\${item.discounted(20.0):.2f}")
`
  },
  {
    task: "Write a Mycel program with a LightSwitch class toggling state.",
    code: `class LightSwitch {
  var isOn: Bool = false
  fn toggle() { self.isOn = not self.isOn }
}
let sw = LightSwitch()
sw.toggle()
print(sw.isOn)
sw.toggle()
print(sw.isOn)
`
  },
  {
    task: "Write a Mycel program with a Student class containing a list of grades and computing the average.",
    code: `class Student {
  let name: String
  var grades: [Int] = []
  new(name: String) { self.name = name }
  fn addGrade(g: Int) { self.grades.push(g) }
  fn average() -> Float => sum(self.grades).toFloat() / self.grades.length.toFloat()
}
let s = Student(name: "Charlie")
s.addGrade(80)
s.addGrade(90)
s.addGrade(100)
print(f"{s.name} avg: {s.average():.1f}")
`
  },
  {
    task: "Write a Mycel program with a replace of toString() in a custom class.",
    code: `class Color {
  let r: Int; let g: Int; let b: Int
  new(r: Int, g: Int, b: Int) { self.r = r; self.g = g; self.b = b }
  fn toString() -> String => f"rgb({self.r},{self.g},{self.b})"
}
let c = Color(r: 255, g: 128, b: 0)
print(c.toString())
`
  },
  {
    task: "Write a Mycel program demonstrating that classes have reference equality and mutable state.",
    code: `class BoxRef {
  var value: Int
  new(value: Int) { self.value = value }
}
let b1 = BoxRef(value: 10)
let b2 = b1
b2.value = 99
print(b1.value, b2.value)
`
  },

  // 13. Structs (221-235)
  {
    task: "Write a Mycel program defining a Point record with fields x and y.",
    code: `record Point { let x: Int, y: Int }
let p = Point(x: 3, y: 4)
print(f"Point({p.x}, {p.y})")
`
  },
  {
    task: "Write a Mycel program demonstrating structural equality `==` on records.",
    code: `record Point { let x: Int, y: Int }
let p1 = Point(x: 5, y: 10)
let p2 = Point(x: 5, y: 10)
let p3 = Point(x: 5, y: 20)
print(p1 == p2, p1 == p3)
`
  },
  {
    task: "Write a Mycel program demonstrating the generated `.with(...)` copy method on a record.",
    code: `record Config { let host: String, port: Int }
let c1 = Config(host: "localhost", port: 8080)
let c2 = c1.with(port: 9000)
print(c1.port, c2.port, c2.host)
`
  },
  {
    task: "Write a Mycel program defining an RGBColor record with red, green, blue fields.",
    code: `record RGBColor { let r: Int, g: Int, b: Int }
let white = RGBColor(r: 255, g: 255, b: 255)
let gray = white.with(r: 128, g: 128, b: 128)
print(white.r, gray.r)
`
  },
  {
    task: "Write a Mycel program defining an immutable DateVal record with year, month, day.",
    code: `record DateVal { let year: Int, month: Int, day: Int }
let d1 = DateVal(year: 2026, month: 11, day: 7)
let d2 = d1.with(day: 8)
print(f"{d1.year}-{d1.month}-{d1.day}")
print(f"{d2.year}-{d2.month}-{d2.day}")
`
  },
  {
    task: "Write a Mycel program with a record representing a Money value (currency and amount in cents).",
    code: `record Money { let currency: String, cents: Int }
let m1 = Money(currency: "USD", cents: 1500)
let m2 = m1.with(cents: 2000)
print(m1.currency, m1.cents, m2.cents)
`
  },
  {
    task: "Write a Mycel program with a record containing a method.",
    code: `record Size { let w: Int, h: Int
  fn area() -> Int => self.w * self.h
}
let s = Size(w: 6, h: 7)
print(f"Area: {s.area()}")
`
  },
  {
    task: "Write a Mycel program with an array of records sorted by a field.",
    code: `record UserScore { let name: String, score: Int }
let table = [UserScore(name: "A", score: 50), UserScore(name: "B", score: 90), UserScore(name: "C", score: 75)]
let sorted = table.sortedBy(u => u.score)
for u in sorted {
  print(f"{u.name}: {u.score}")
}
`
  },
  {
    task: "Write a Mycel program testing that records are immutable values and cannot be mutated directly.",
    code: `record Coord { let x: Int, y: Int }
let c1 = Coord(x: 1, y: 2)
let c2 = c1.with(x: 10)
print(c1.x, c2.x)
`
  },
  {
    task: "Write a Mycel program with a LineSegment record made of two Point records.",
    code: `record Point { let x: Int, y: Int }
record Line { let start: Point, end: Point }
let line = Line(start: Point(x: 0, y: 0), end: Point(x: 10, y: 20))
print(line.start.x, line.end.y)
`
  },
  {
    task: "Write a Mycel program with a record representing an HTTP Header (name, value).",
    code: `record Header { let name: String, value: String }
let h1 = Header(name: "Content-Type", value: "application/json")
print(f"{h1.name}: {h1.value}")
`
  },
  {
    task: "Write a Mycel program using a record as a return type for complex calculation results.",
    code: `record DivResult { let quotient: Int, remainder: Int }
fn divide(a: Int, b: Int) -> DivResult {
  return DivResult(quotient: a.div(b), remainder: a % b)
}
let r = divide(25, 4)
print(r.quotient, r.remainder)
`
  },
  {
    task: "Write a Mycel program checking structural equality of nested records.",
    code: `record Inner { let val: Int }
record Outer { let inner: Inner }
let o1 = Outer(inner: Inner(val: 42))
let o2 = Outer(inner: Inner(val: 42))
print(o1 == o2)
`
  },
  {
    task: "Write a Mycel program with a GeoLocation record (lat, lon) and a string formatter.",
    code: `record GeoLocation { let lat: Float, lon: Float }
let loc = GeoLocation(lat: 35.6762, lon: 139.6503)
print(f"Lat: {loc.lat:.2f}, Lon: {loc.lon:.2f}")
`
  },
  {
    task: "Write a Mycel program that filters a list of records with a predicate.",
    code: `record Product { let name: String, inStock: Bool }
let catalog = [Product(name: "Hat", inStock: true), Product(name: "Coat", inStock: false), Product(name: "Boots", inStock: true)]
let available = catalog.filter(p => p.inStock)
for p in available { print(p.name) }
`
  },

  // 14. Enums & Pattern Matching (236-265)
  {
    task: "Write a Mycel program defining a Direction choice (North, South, East, West) and matching on it.",
    code: `choice Direction { North, South, East, West }
fn describe(d: Direction) -> String {
  return when d {
      .North => "Heading North"
      .South => "Heading South"
      .East => "Heading East"
      .West => "Heading West"
  }
}
print(describe(Direction.North))
print(describe(.East))
`
  },
  {
    task: "Write a Mycel program defining a Shape choice with payloads: Circle(r: Float) and Rect(w: Float, h: Float).",
    code: `choice Shape {
  Circle(r: Float)
  Rect(w: Float, h: Float)
}
fn area(s: Shape) -> Float {
  return when s {
      .Circle(r) => 3.14159 * r * r
      .Rect(w, h) => w * h
  }
}
print(f"{area(.Circle(r: 2.0)):.2f}")
print(f"{area(.Rect(w: 3.0, h: 4.0)):.2f}")
`
  },
  {
    task: "Write a Mycel program with an choice representing Web traffic status codes.",
    code: `choice Status { Ok, NotFound, ServerError }
fn code(s: Status) -> Int => when s {
    .Ok => 200
    .NotFound => 404
    .ServerError => 500
}
print(code(.Ok), code(.NotFound))
`
  },
  {
    task: "Write a Mycel program that uses when on an integer with wildcard `_`.",
    code: `fn label(n: Int) -> String => when n {
  1 => "one"
  2 => "two"
  3 => "three"
  _ => "many"
}
print(label(1), label(2), label(99))
`
  },
  {
    task: "Write a Mycel program matching on strings with multiple cases.",
    code: `fn roleLevel(role: String) -> Int => when role {
  "admin" => 10
  "editor" => 5
  "viewer" => 1
  _ => 0
}
print(roleLevel("admin"), roleLevel("guest"))
`
  },
  {
    task: "Write a Mycel program using when guards (`if condition`) on number ranges.",
    code: `fn categorize(age: Int) -> String => when age {
  a if a < 13 => "child"
  a if a < 20 => "teen"
  a if a < 65 => "adult"
  _ => "senior"
}
print(categorize(8), categorize(16), categorize(45), categorize(70))
`
  },
  {
    task: "Write a Mycel program matching on a list pattern `[first, ..rest]`.",
    code: `fn describeList(items: [Int]) -> String => when items {
  [] => "empty"
  [single] => f"single: {single}"
  [first, ..rest] => f"first: {first}, remaining: {rest.length}"
}
print(describeList([]))
print(describeList([42]))
print(describeList([1, 2, 3]))
`
  },
  {
    task: "Write a Mycel program with an choice that has methods and properties.",
    code: `choice TrafficLight {
  Red, Yellow, Green
  get canGo: Bool => when self {
      .Green => true
    _ => false
  }
}
print(TrafficLight.Red.canGo, TrafficLight.Green.canGo)
`
  },
  {
    task: "Write a Mycel program matching on a Result choice (.Ok and .Err).",
    code: `fn checkResult(r: Result<Int, Error>) -> String => when r {
    .Ok(val) => f"Success with {val}"
    .Err(e) => f"Failed with {e.message}"
}
print(checkResult(.Ok(100)))
print(checkResult(.Err(Error("network down"))))
`
  },
  {
    task: "Write a Mycel program matching on optional values with .Ok and nil.",
    code: `fn formatOpt(x: String?) -> String => when x {
  nil => "No value"
  s => f"Value: {s!}"
}
print(formatOpt(nil), formatOpt("Found"))
`
  },
  {
    task: "Write a Mycel program with a Message choice representing Chat, Join, Leave events.",
    code: `choice Event {
  Join(user: String)
  Chat(user: String, text: String)
  Leave(user: String)
}
fn render(e: Event) -> String => when e {
    .Join(u) => f"--> {u} joined"
    .Chat(u, msg) => f"<{u}> {msg}"
    .Leave(u) => f"<-- {u} left"
}
print(render(.Join(user: "Ada")))
print(render(.Chat(user: "Ada", text: "Hello!")))
print(render(.Leave(user: "Ada")))
`
  },
  {
    task: "Write a Mycel program matching on a pair tuple with if/else branches.",
    code: `fn comparePair(p: (Int, Int)) -> String => when p {
  (a, b) => if a == b { "Equal" } else if a > b { "First larger" } else { "Second larger" }
}
print(comparePair((5, 5)), comparePair((10, 2)), comparePair((3, 7)))
`
  },
  {
    task: "Write a Mycel program matching on a range pattern `1..5`.",
    code: `# mycel: ranges=inclusive
fn rank(rating: Int) -> String => when rating {
  1..2 => "Poor"
  3 => "Average"
  4..5 => "Excellent"
  _ => "Invalid"
}
print(rank(1), rank(3), rank(5), rank(10))
`
  },
  {
    task: "Write a Mycel program that uses when as an expression assigned to a variable.",
    code: `let day = "Sat"
let isWeekend = when day {
  "Sat" => true
  "Sun" => true
  _ => false
}
print(isWeekend)
`
  },
  {
    task: "Write a Mycel program with a recursive choice representing an arithmetic expression tree.",
    code: `choice Expr {
  Num(Int)
  Add(Int, Int)
  Mul(Int, Int)
}
fn eval(e: Expr) -> Int => when e {
    .Num(n) => n
    .Add(a, b) => a + b
    .Mul(a, b) => a * b
}
print(eval(.Num(5)), eval(.Add(3, 4)), eval(.Mul(6, 7)))
`
  },
  {
    task: "Write a Mycel program matching boolean values exhaustively without wildcard.",
    code: `fn boolText(b: Bool) -> String => when b {
  true => "YES"
  false => "NO"
}
print(boolText(true), boolText(false))
`
  },
  {
    task: "Write a Mycel program matching choice with multiple variants using comma separation.",
    code: `choice Season { Spring, Summer, Autumn, Winter }
fn isWarm(s: Season) -> Bool => when s {
    .Summer => true
    .Spring => true
  _ => false
}
print(isWarm(.Summer), isWarm(.Winter))
`
  },
  {
    task: "Write a Mycel program matching an optional integer with `nil` and `some` bindings.",
    code: `fn unwrapOrDefault(opt: Int?, def: Int) -> Int => when opt {
  nil => def
  x => x!
}
print(unwrapOrDefault(nil, 42), unwrapOrDefault(10, 42))
`
  },
  {
    task: "Write a Mycel program checking leading dot choice notation when passing to a typed function parameter.",
    code: `choice Priority { Low, Medium, High }
fn handle(p: Priority) -> String => when p {
    .Low => "Later"
    .Medium => "Soon"
    .High => "Now!"
}
print(handle(.High))
`
  },
  {
    task: "Write a Mycel program matching on a 3-element list pattern.",
    code: `fn matchTriple(items: [Int]) -> String => when items {
  [a, b, c] => f"Triplet: {a}+{b}+{c} = {a+b+c}"
  _ => "Not a triplet"
}
print(matchTriple([1, 2, 3]), matchTriple([1, 2]))
`
  },
  {
    task: "Write a Mycel program matching on temperature thresholds with pattern guards.",
    code: `fn stateOfWater(temp: Int) -> String => when temp {
  t if t <= 0 => "Solid (Ice)"
  t if t >= 100 => "Gas (Steam)"
  _ => "Liquid (Water)"
}
print(stateOfWater(-5), stateOfWater(25), stateOfWater(105))
`
  },
  {
    task: "Write a Mycel program defining a Command choice with Quit, Help, and Move(dx: Int, dy: Int).",
    code: `choice Command {
  Quit
  Help
  Move(dx: Int, dy: Int)
}
fn execute(cmd: Command) -> String => when cmd {
    .Quit => "Exiting..."
    .Help => "Showing help..."
    .Move(x, y) => f"Moving by ({x}, {y})"
}
print(execute(.Help))
print(execute(.Move(dx: 5, dy: -2)))
`
  },
  {
    task: "Write a Mycel program with a Json-like tree choice matching.",
    code: `choice SimpleVal { Str(String), Num(Int) }
fn toStr(v: SimpleVal) -> String => when v {
    .Str(s) => s
    .Num(n) => f"{n}"
}
print(toStr(.Str("hello")), toStr(.Num(42)))
`
  },
  {
    task: "Write a Mycel program demonstrating that missing when arms on an choice causes a compile error if not exhaustive.",
    code: `choice Flag { On, Off }
fn inspect(f: Flag) -> String => when f {
    .On => "Active"
    .Off => "Inactive"
}
print(inspect(.On), inspect(.Off))
`
  },
  {
    task: "Write a Mycel program matching on characters.",
    code: `fn charType(c: Char) -> String => when c {
  'a' => "first vowel"
  'z' => "last letter"
  _ => "other"
}
print(charType('a'), charType('z'), charType('m'))
`
  },

  // 15. Interfaces & Extensions (266-295)
  {
    task: "Write a Mycel program defining a Describable contract and implementing it in a class.",
    code: `contract Describable {
  fn describe() -> String
}
class Widget: Describable {
  let name: String
  new(name: String) { self.name = name }
  fn describe() -> String => f"Widget({self.name})"
}
let w: Describable = Widget(name: "Gear")
print(w.describe())
`
  },
  {
    task: "Write a Mycel program with a contract containing a default method.",
    code: `contract Greeter {
  fn name() -> String
  fn hello() -> String => f"Hello, {self.name()}!"
}
class Bot: Greeter {
  fn name() -> String => "MycelBot"
}
let b = Bot()
print(b.hello())
`
  },
  {
    task: "Write a Mycel program where a class implements multiple contracts.",
    code: `contract Named { fn name() -> String }
contract Sized { fn size() -> Int }
class BoxItem: Named, Sized {
  fn name() -> String => "StorageBox"
  fn size() -> Int => 50
}
let b = BoxItem()
print(f"{b.name()}: {b.size()}L")
`
  },
  {
    task: "Write a Mycel program extending Int with a squared() method.",
    code: `extend Int {\n  fn squared() -> Int => self * self\n}\nprint(7.squared(), 12.squared())\n`
  },
  {
    task: "Write a Mycel program extending String with an isBlank() method.",
    code: `extend String {\n  fn isBlank() -> Bool => self.trim().isEmpty\n}\nprint("   ".isBlank(), "hello".isBlank())\n`
  },
  {
    task: "Write a Mycel program extending String with a wordCount() method.",
    code: `extend String {
  fn wordCount() -> Int => self.trim().split(" ").filter(w => not w.isEmpty).length
}
print("The quick brown fox".wordCount())
`
  },
  {
    task: "Write a Mycel program extending Array with a sumInts() method.",
    code: `extend [Int] {\n  fn sumInts() -> Int => sum(self)\n}\nprint([10, 20, 30].sumInts())\n`
  },
  {
    task: "Write a Mycel program extending Float with a toDollars() string formatter.",
    code: `extend Float {\n  fn toDollars() -> String => f"\${self:.2f}"\n}\nprint(19.99.toDollars())\n`
  },
  {
    task: "Write a Mycel program with a contract hierarchy where one contract extends another.",
    code: `contract BaseShape { fn area() -> Float }
contract ColoredShape: BaseShape { fn color() -> String }
class RedCircle: ColoredShape {
  fn area() -> Float => 3.14159
  fn color() -> String => "red"
}
let c = RedCircle()
print(f"{c.color()} shape area: {c.area():.2f}")
`
  },
  {
    task: "Write a Mycel program extending Int with a factorial() method.",
    code: `# mycel: ranges=inclusive
extend Int {
  fn factorial() -> Int {
    var res = 1
    for i in 1..self { res *= i }
    return res
  }
}
print(5.factorial())
`
  },
  {
    task: "Write a Mycel program that extends Char with a isVowel() method.",
    code: `extend Char {\n  fn isVowel() -> Bool => self in "aeiouAEIOU"\n}\nprint('e'.isVowel(), 'k'.isVowel())\n`
  },
  {
    task: "Write a Mycel program with a function taking any object conforming to Printable.",
    code: `fn logItem(p: Printable) {\n  print(f"[LOG] {p.toString()}")\n}\nclass Item: Printable {\n  fn toString() -> String => "CustomItem"\n}\nlogItem(Item())\n`
  },
  {
    task: "Write a Mycel program that extends String with a duplicate(n) method.",
    code: `extend String {\n  fn dup(n: Int) -> String => self.repeat(n)\n}\nprint("abc".dup(3))\n`
  },
  {
    task: "Write a Mycel program extending Int with an isPrime() method.",
    code: `# mycel: ranges=inclusive
extend Int {
  fn isPrime() -> Bool {
    if self < 2 { return false }
    for d in 2..self - 1 {
      if self % d == 0 { return false }
    }
    return true
  }
}
print(7.isPrime(), 10.isPrime(), 13.isPrime())
`
  },
  {
    task: "Write a Mycel program extending Array with a second element method.",
    code: `extend<T> [T] {\n  fn second() -> T? => if self.length > 1 { self[1] } else { nil }\n}\nprint([10, 20, 30].second(), [10].second() == nil)\n`
  },

  // 16. Error Handling & Result (296-315)
  {
    task: "Write a Mycel program that wraps a success and failure in Result<T, Error> and tests .isOk and .isErr.",
    code: `fn parsePositive(text: String) -> Result<Int, Error> {
  let n = Int.parse(text)
  if n == nil { return .Err(Error("invalid number")) }
  if n <= 0 { return .Err(Error("must be positive")) }
  return .Ok(n)
}
print(parsePositive("42").isOk)
print(parsePositive("-5").isErr)
`
  },
  {
    task: "Write a Mycel program using the `?` operator to propagate Results across multiple function calls.",
    code: `fn step1() -> Result<Int, Error> => .Ok(10)\nfn step2(n: Int) -> Result<Int, Error> => .Ok(n * 2)\nfn workflow() -> Result<Int, Error> {\n  let a = step1()?\n  let b = step2(a)?\n  return .Ok(b + 5)\n}\nprint(workflow().unwrap())\n`
  },
  {
    task: "Write a Mycel program that uses .unwrapOr() on a Result to supply a default fallback.",
    code: `let r1: Result<Int, Error> = .Ok(42)\nlet r2: Result<Int, Error> = .Err(Error("failed"))\nprint(r1.unwrapOr(0), r2.unwrapOr(0))\n`
  },
  {
    task: "Write a Mycel program using try / catch to handle Errors raised with `fail`.",
    code: `fn risky(fail: Bool) {
  if fail { fail Error("Something broke!") }
  print("All good")
}
try {
  risky(false)
  risky(true)
} catch e {
  print(f"Caught error: {e.message}")
}
`
  },
  {
    task: "Write a Mycel program with a custom Error subclass and typed catch block.",
    code: `class ValidationError: Error {}
fn validateAge(age: Int) {
  if age < 0 { fail ValidationError("Negative age") }
}
try {
  validateAge(-1)
} catch e: ValidationError {
  print(f"Validation failed: {e.message}")
}
`
  },
  {
    task: "Write a Mycel program demonstrating the always block in try / catch.",
    code: `var cleanedUp = false
try {
  fail Error("Oops")
} catch e {
  print("Handling error")
} always {
  cleanedUp = true
}
print(f"Cleaned up: {cleanedUp}")
`
  },
  {
    task: "Write a Mycel program that maps a Result value using .map().",
    code: `let r: Result<Int, Error> = .Ok(21)\nlet doubled = r.map(x => x * 2)\nprint(doubled.unwrap())\n`
  },
  {
    task: "Write a Mycel program using try expression to turn a throwing call into a Result.",
    code: `fn thrower() -> Int {
  fail Error("Kaboom")
}
let res = try thrower()
print(res.isErr)
`
  },
  {
    task: "Write a Mycel program demonstrating unwrap on an Ok Result.",
    code: `let r: Result<String, Error> = .Ok("payload")\nprint(r.unwrap())\n`
  },
  {
    task: "Write a Mycel program handling multiple error types in sequence.",
    code: `class ParseErr: Error {}
class RangeErr: Error {}
fn parseInRange(s: String) {
  let n = Int.parse(s)
  if n == nil { fail ParseErr("not an int") }
  if n < 0 or n > 100 { fail RangeErr("out of range") }
  print(f"Valid: {n}")
}
try {
  parseInRange("abc")
} catch e: ParseErr {
  print("Parse issue")
}
try {
  parseInRange("999")
} catch e: RangeErr {
  print("Range issue")
}
`
  },
  {
    task: "Write a Mycel program that chains Results with .andThen().",
    code: `fn parseNum(s: String) -> Result<Int, Error> {
  let n = Int.parse(s)
  if n == nil { return .Err(Error("bad")) }
  return .Ok(n)
}
fn mustBePositive(n: Int) -> Result<Int, Error> {
  if n <= 0 { return .Err(Error("negative")) }
  return .Ok(n)
}
let res = parseNum("50").andThen(n => mustBePositive(n))
print(res.isOk, res.unwrap())
`
  },
  {
    task: "Write a Mycel program that maps an error message with .mapErr().",
    code: `let r: Result<Int, Error> = .Err(Error("low-level error"))\nlet mapped = r.mapErr(e => Error(f"High-level context: {e.message}"))\nprint(mapped.err()?.message)\n`
  },
  {
    task: "Write a Mycel program that catches an error, logs it, and re-throws a wrapped error.",
    code: `fn process() {
  try {
    fail Error("disk error")
  } catch e {
    fail Error(f"App error caused by {e.message}")
  }
}
try {
  process()
} catch e {
  print(e.message)
}
`
  },
  {
    task: "Write a Mycel program that returns an optional .ok() from a Result.",
    code: `let r: Result<Int, Error> = .Ok(123)\nprint(r.ok())\nlet rErr: Result<Int, Error> = .Err(Error("fail"))\nprint(rErr.ok() == nil)\n`
  },
  {
    task: "Write a Mycel program that returns an optional .err() from a Result.",
    code: `let r: Result<Int, Error> = .Err(Error("boom"))\nprint(r.err()?.message)\n`
  },

  // 17. Standard Library (316-345)
  {
    task: "Write a Mycel program using math to calculate the square root of 144.0.",
    code: `import math\nprint(math.sqrt(144.0))\n`
  },
  {
    task: "Write a Mycel program using math to calculate sine and cosine of math.PI / 2.0.",
    code: `import math\nlet angle = math.PI / 2.0\nprint(f"sin: {math.sin(angle):.1f}")\n`
  },
  {
    task: "Write a Mycel program using math to find the hypotenuse of a right triangle with sides 3.0 and 4.0.",
    code: `import math\nprint(math.hypot(3.0, 4.0))\n`
  },
  {
    task: "Write a Mycel program using math to calculate the greatest common divisor of 54 and 24.",
    code: `import math\nprint(math.gcd(54, 24))\n`
  },
  {
    task: "Write a Mycel program using json to encode an array and map into JSON text.",
    code: `import json\nlet data: {String: Any} = {"name": "Mycel", "version": 1}\nprint(json.encode(data))\n`
  },
  {
    task: "Write a Mycel program using json to parse JSON text and access fields.",
    code: `import json\nlet text = "{\\"score\\": 98, \\"user\\": \\"ada\\"}"\nlet parsed = json.parse(text).unwrap()\nprint(parsed["user"], parsed["score"])\n`
  },
  {
    task: "Write a Mycel program using crypto to compute the sha256 hash of 'mycel'.",
    code: `import crypto\nlet h = crypto.sha256("mycel")\nprint(h.substring(0, 16))\n`
  },
  {
    task: "Write a Mycel program using crypto to generate a UUID string.",
    code: `import crypto\nlet u = crypto.uuid()\nprint(u.length == 36)\n`
  },
  {
    task: "Write a Mycel program using crypto to base64 encode and decode a string.",
    code: `import crypto\nlet original = "Hello Mycel!"\nlet enc = crypto.base64Encode(original)\nprint(enc)\nlet dec = crypto.base64Decode(enc).unwrap()\nprint(dec)\n`
  },
  {
    task: "Write a Mycel program using re to check if an email matches a basic regex pattern.",
    code: `import re\nlet r = re.Regex.compile("^[a-z]+@[a-z]+\\\\.[a-z]+$").unwrap()\nprint(r.isMatch("test@example.com"))\nprint(r.isMatch("bad-email"))\n`
  },
  {
    task: "Write a Mycel program using re to find all numbers in a string.",
    code: `import re\nlet r = re.Regex.compile("\\\\d+").unwrap()\nlet matches = r.findAll("Item 1 costs $25, Item 2 costs $80")\nfor m in matches {\n  write(f"{m.text} ")\n}\nprint("")\n`
  },
  {
    task: "Write a Mycel program using re to replace all digits with an 'X'.",
    code: `import re\nlet r = re.Regex.compile("\\\\d").unwrap()\nprint(r.replace("Pin: 1234", "X"))\n`
  },
  {
    task: "Write a Mycel program using time to get current date as YYYY-MM-DD.",
    code: `import time\nlet d = time.today()\nprint(d.length == 10)\n`
  },
  {
    task: "Write a Mycel program using time.Duration to convert 3 minutes to seconds and milliseconds.",
    code: `import time\nlet dur = time.minutes(3)\nprint(dur.toSeconds(), dur.toMs())\n`
  },
  {
    task: "Write a Mycel program using env to check an environment variable or default.",
    code: `import env
let p = env.get("NONEXISTENT_VAR").unwrap() else "my_default"
print(p)
`
  },
  {
    task: "Write a Mycel program using fs to write and read text from a temporary file.",
    code: `import fs\nfn main() {\n  let tmp = "mycel_instruct_test.txt"\n  fs.writeText(tmp, "Hello from fs!").unwrap()\n  let content = fs.readText(tmp).unwrap()\n  print(content)\n  fs.remove(tmp).unwrap()\n}\n`
  },
  {
    task: "Write a Mycel program using fs to test file existence.",
    code: `import fs\nfn main() {\n  let tmp = "mycel_exists_check.txt"\n  print(fs.exists(tmp).unwrap())\n  fs.writeText(tmp, "exists").unwrap()\n  print(fs.exists(tmp).unwrap())\n  fs.remove(tmp).unwrap()\n}\n`
  },
  {
    task: "Write a Mycel program using json pretty-printing on a nested Json object.",
    code: `import json\nlet doc = json.parse("{\\"a\\": 1, \\"b\\": [2, 3]}").unwrap()\nprint(json.stringify(doc))\n`
  },
  {
    task: "Write a Mycel program using math to convert degrees to radians and back.",
    code: `import math\nlet rad = math.radians(180.0)\nlet deg = math.degrees(rad)\nprint(f"Rad: {rad:.4f}, Deg: {deg:.1f}")\n`
  },
  {
    task: "Write a Mycel program using crypto to generate a random 8-byte hex string.",
    code: `import crypto\nlet hex = crypto.randomHex(8)\nprint(hex.length == 16)\n`
  },

  // 18. Tests, Generators & Pipeline (346-360)
  {
    task: "Write a Mycel program defining a unit test block using test \"...\".",
    code: `test "basic addition" {\n  assert(1 + 1 == 2, "math works")\n}\nprint("tests passed")\n`
  },
  {
    task: "Write a Mycel program defining multiple unit test blocks.",
    code: `test "string length" {\n  assert("abc".length == 3)\n}\ntest "array operations" {\n  var a = [1, 2]\n  a.push(3)\n  assert(a.length == 3)\n}\nprint("all tests verified")\n`
  },
  {
    task: "Write a Mycel program with a generator function that yields numbers 1, 2, 3.",
    code: `gen fn count3() -> Gen<Int> {
  give 1
  give 2
  give 3
}
for n in count3() {
  write(f"{n} ")
}
print("")
`
  },
  {
    task: "Write a Mycel program with a generator function that yields elements of an array doubled.",
    code: `gen fn doubleEach(items: [Int]) -> Gen<Int> {
  for item in items {
    give item * 2
  }
}
let res = doubleEach([5, 10, 15]).toArray()
print(res)
`
  },
  {
    task: "Write a Mycel program with a generator yielding Fibonacci sequence up to n terms.",
    code: `# mycel: ranges=inclusive
gen fn fibGen(count: Int) -> Gen<Int> {
  var a = 0
  var b = 1
  for _ in 0..count - 1 {
    give a
    let next = a + b
    a = b
    b = next
  }
}
print(fibGen(6).toArray())
`
  },
  {
    task: "Write a Mycel program demonstrating the assert() function with condition.",
    code: `assert(2 * 2 == 4)\nassert("mycel".startsWith("my"))\nprint("Assertions passed")\n`
  },
  {
    task: "Write a Mycel program that transforms a list using pipeline operator `|>`.",
    code: `fn doubleAll(xs: [Int]) -> [Int] => xs.map(x => x * 2)
fn sumAll(xs: [Int]) -> Int => sum(xs)
let total = [1, 2, 3, 4] then doubleAll then sumAll
print(total)
`
  },
  {
    task: "Write a Mycel program with a generator that filters values.",
    code: `gen fn evensOnly(items: [Int]) -> Gen<Int> {
  for x in items {
    if x % 2 == 0 { give x }
  }
}
print(evensOnly([1, 2, 3, 4, 5, 6]).toArray())
`
  },
  {
    task: "Write a Mycel program showing that `test` blocks can assert map and set values.",
    code: `test "set and map" {\n  let s = Set([1, 2])\n  assert(s.has(1))\n  let m = {"k": "v"}\n  assert(m["k"] == "v")\n}\nprint("collection test ok")\n`
  },
  {
    task: "Write a Mycel program chaining generator output into an array and sorting it.",
    code: `gen fn unsortedGen() -> Gen<Int> {
  give 40
  give 10
  give 30
  give 20
}
print(unsortedGen().toArray().sorted())
`
  },

  // 19. Interactive Programs with input() (361-370)
  {
    task: "Write a Mycel program that prompts the user for their name and greets them.",
    code: `let name = input("Enter your name: ")\nprint(f"Hello, {name}!")\n`,
    inputs: ["Alex"]
  },
  {
    task: "Write a Mycel program that reads two numbers from input and prints their sum.",
    code: `let aStr = input("First number: ")
let bStr = input("Second number: ")
let a = Int.parse(aStr) else 0
let b = Int.parse(bStr) else 0
print(f"Sum: {a + b}")
`,
    inputs: ["15", "25"]
  },
  {
    task: "Write a Mycel program that asks for a temperature in Celsius and displays it in Fahrenheit.",
    code: `let cStr = input("Celsius: ")
let c = Float.parse(cStr) else 0.0
let f = (c * 9.0 / 5.0) + 32.0
print(f"Fahrenheit: {f:.1f}")
`,
    inputs: ["25.0"]
  },
  {
    task: "Write a Mycel program that repeatedly prompts for words until 'done' is entered.",
    code: `var words: [String] = []
while true {
  let w = input("Word: ")
  if w == "done" { stop }
  words.push(w)
}
let sep = ", "
print(f"Collected: {words.join(sep)}")
`,
    inputs: ["apple", "banana", "done"]
  },
  {
    task: "Write a Mycel program that asks a quiz question and checks if the answer is correct.",
    code: `let ans = input("What is the capital of France? ")\nif ans.trim().lower() == "paris" {\n  print("Correct!")\n} else {\n  print("Incorrect")\n}\n`,
    inputs: ["Paris"]
  },
  {
    task: "Write a Mycel program that asks for an integer and prints its multiplication table up to 5.",
    code: `# mycel: ranges=inclusive
let nStr = input("Number: ")
let n = Int.parse(nStr) else 1
for i in 1..5 {
  print(f"{n} x {i} = {n * i}")
}
`,
    inputs: ["4"]
  },
  {
    task: "Write a Mycel program that asks for a yes/no confirmation and returns a boolean.",
    code: `let resp = input("Proceed? (y/n): ")\nlet ok = resp.lower().startsWith("y")\nprint(f"Confirmed: {ok}")\n`,
    inputs: ["yes"]
  },
  {
    task: "Write a Mycel program that asks for a sentence and prints its word count.",
    code: `let text = input("Enter text: ")
let count = text.trim().split(" ").filter(w => not w.isEmpty).length
print(f"Words: {count}")
`,
    inputs: ["Mycel makes coding readable"]
  },
  {
    task: "Write a Mycel program that asks for a secret password and verifies it.",
    code: `let pw = input("Password: ")\nif pw == "secret123" {\n  print("Access granted")\n} else {\n  print("Access denied")\n}\n`,
    inputs: ["secret123"]
  },
  {
    task: "Write a Mycel program that reads a list of comma-separated tags and displays them sorted.",
    code: `let raw = input("Tags: ")\nlet tags = raw.split(",").map(t => t.trim()).sorted()\nlet sep = " | "\nprint(f"Sorted tags: {tags.join(sep)}")\n`,
    inputs: ["rust, python, mycel, go"]
  },

  // 20. Algorithms & Real-World Mini-Apps (371-395)
  {
    task: "Write a Mycel program implementing binary search on a sorted integer list.",
    code: `fn binarySearch(items: [Int], target: Int) -> Int? {\n  var lo = 0\n  var hi = items.length - 1\n  while lo <= hi {\n    let mid = lo + (hi - lo).div(2)\n    if items[mid] == target { return mid }\n    if items[mid] < target { lo = mid + 1 } else { hi = mid - 1 }\n  }\n  return nil\n}\nlet nums = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91]\nprint(binarySearch(nums, 23))\nprint(binarySearch(nums, 99) == nil)\n`
  },
  {
    task: "Write a Mycel program implementing Bubble Sort on an array of integers.",
    code: `# mycel: ranges=inclusive
fn bubbleSort(items: [Int]) -> [Int] {
  let arr = items.copy()
  let n = arr.length
  for i in 0..n - 1 {
    for j in 0..(n - i - 1 - 1) {
      if arr[j] > arr[j + 1] {
        let tmp = arr[j]
        arr[j] = arr[j + 1]
        arr[j + 1] = tmp
      }
    }
  }
  return arr
}
print(bubbleSort([64, 34, 25, 12, 22, 11, 90]))
`
  },
  {
    task: "Write a Mycel program implementing Insertion Sort.",
    code: `# mycel: ranges=inclusive
fn insertionSort(arr: [Int]) -> [Int] {
  let res = arr.copy()
  for i in 1..res.length - 1 {
    let key = res[i]
    var j = i - 1
    while j >= 0 and res[j] > key {
      res[j + 1] = res[j]
      j -= 1
    }
    res[j + 1] = key
  }
  return res
}
print(insertionSort([12, 11, 13, 5, 6]))
`
  },
  {
    task: "Write a Mycel program that computes the Run-Length Encoding (RLE) of a string.",
    code: `# mycel: ranges=inclusive
fn rle(s: String) -> String {
  if s.isEmpty { return "" }
  var encoded: [String] = []
  var currentChar = s.substring(0, 1)
  var count = 1
  for i in 1..s.length - 1 {
    let ch = s.substring(i, i + 1)
    if ch == currentChar {
      count += 1
    } else {
      encoded.push(f"{count}{currentChar}")
      currentChar = ch
      count = 1
    }
  }
  encoded.push(f"{count}{currentChar}")
  return encoded.join("")
}
print(rle("WWWWWWWWWWWWBWWWWWWWWWWWWBBBWWWWWWWWWWWWWWWWWWWWWWWWB"))
`
  },
  {
    task: "Write a Mycel program that encodes and decodes text using a Caesar cipher with a shift of 3.",
    code: `fn caesar(text: String, shift: Int) -> String {\n  var res: [String] = []\n  for ch in text {\n    if ch.isLetter {\n      let base = if ch.isUpper { 'A'.code } else { 'a'.code }\n      let offset = (ch.code - base + shift) % 26\n      let newCode = base + (if offset < 0 { offset + 26 } else { offset })\n      res.push(Char.fromCode(newCode).toString())\n    } else {\n      res.push(ch.toString())\n    }\n  }\n  return res.join("")\n}\nlet enc = caesar("Hello, Mycel!", 3)\nprint(enc)\nlet dec = caesar(enc, -3)\nprint(dec)\n`
  },
  {
    task: "Write a Mycel program that checks if two strings are anagrams of each other.",
    code: `fn areAnagrams(s1: String, s2: String) -> Bool {\n  let clean1 = s1.lower().trim().chars().sorted()\n  let clean2 = s2.lower().trim().chars().sorted()\n  return clean1 == clean2\n}\nprint(areAnagrams("listen", "silent"))\nprint(areAnagrams("triangle", "integral"))\nprint(areAnagrams("apple", "pale"))\n`
  },
  {
    task: "Write a Mycel program implementing a simple Todo List manager class.",
    code: `class TodoList {
  var items: [String] = []
  fn add(task: String) { self.items.push(task) }
  fn complete(index: Int) -> String? {
    if index >= 0 and index < self.items.length {
      return self.items.removeAt(index)
    }
    return nil
  }
  fn listAll() {
    for i, t in self.items {
      print(f"{i + 1}. {t}")
    }
  }
}
let todo = TodoList()
todo.add("Learn Mycel")
todo.add("Write datasets")
todo.listAll()
todo.complete(0)
print("Remaining:")
todo.listAll()
`
  },
  {
    task: "Write a Mycel program that parses simple key=value pairs into a map.",
    code: `fn parseIni(content: String) -> {String: String} {
  var conf: {String: String} = {}
  for line in content.lines() {
    let trimmed = line.trim()
    if trimmed.isEmpty or trimmed.startsWith("#") { skip }
    let parts = trimmed.split("=")
    if parts.length == 2 {
      conf[parts[0].trim()] = parts[1].trim()
    }
  }
  return conf
}
let ini = """
# App config
host=0.0.0.0
port=8080
mode=production
"""
let c = parseIni(ini)
print(c["host"], c["port"], c["mode"])
`
  },
  {
    task: "Write a Mycel program that finds the longest common prefix among an array of strings.",
    code: `# mycel: ranges=inclusive
fn longestCommonPrefix(words: [String]) -> String {
  if words.isEmpty { return "" }
  var prefix = words[0]
  for i in 1..words.length - 1 {
    while not words[i].startsWith(prefix) {
      prefix = prefix.substring(0, prefix.length - 1)
      if prefix.isEmpty { return "" }
    }
  }
  return prefix
}
print(longestCommonPrefix(["flower", "flow", "flight"]))
print(longestCommonPrefix(["dog", "racecar", "car"]))
`
  },
  {
    task: "Write a Mycel program implementing a Matrix Transpose function.",
    code: `# mycel: ranges=inclusive
fn transpose(m: [[Int]]) -> [[Int]] {
  let rows = m.length
  let cols = m[0].length
  var res: [[Int]] = []
  for c in 0..cols - 1 {
    var newRow: [Int] = []
    for r in 0..rows - 1 {
      newRow.push(m[r][c])
    }
    res.push(newRow)
  }
  return res
}
let mat = [[1, 2, 3], [4, 5, 6]]
print(transpose(mat))
`
  },
  {
    task: "Write a Mycel program implementing Pascal's Triangle up to 5 rows.",
    code: `# mycel: ranges=inclusive
fn pascalsTriangle(rows: Int) -> [[Int]] {
  var triangle: [[Int]] = []
  for r in 0..rows - 1 {
    var row: [Int] = [1]
    if r > 0 {
      let prev = triangle[r - 1]
      for i in 0..(prev.length - 1 - 1) {
        row.push(prev[i] + prev[i + 1])
      }
      row.push(1)
    }
    triangle.push(row)
  }
  return triangle
}
for row in pascalsTriangle(5) {
  print(row)
}
`
  },
  {
    task: "Write a Mycel program implementing a simple LRU-style cache with max capacity.",
    code: `class SimpleCache {
  let capacity: Int
  var keys: [String] = []
  var store: {String: String} = {}
  new(capacity: Int) { self.capacity = capacity }
  fn put(k: String, v: String) {
    if k in self.store {
      self.store[k] = v
      return
    }
    if self.keys.length >= self.capacity {
      let oldest = self.keys.removeAt(0)
      self.store.remove(oldest)
    }
    self.keys.push(k)
    self.store[k] = v
  }
  fn get(k: String) -> String? => self.store.get(k)
}
let c = SimpleCache(capacity: 2)
c.put("a", "1")
c.put("b", "2")
c.put("c", "3")
print(c.get("a") == nil, c.get("b"), c.get("c"))
`
  },
  {
    task: "Write a Mycel program that computes the frequency of characters in a string.",
    code: `fn charFreq(s: String) -> {String: Int} {\n  var counts: {String: Int} = {}\n  for ch in s {\n    let k = ch.toString()\n    counts[k] = counts.get(k, 0) + 1\n  }\n  return counts\n}\nlet f = charFreq("mississippi")\nprint(f["m"], f["i"], f["s"], f["p"])\n`
  },
  {
    task: "Write a Mycel program calculating moving averages of a list of numbers with window size 3.",
    code: `# mycel: ranges=inclusive
fn movingAverage(nums: [Float], window: Int) -> [Float] {
  var res: [Float] = []
  for i in 0..(nums.length - window) {
    let slice = nums.slice(i, i + window)
    res.push(sum(slice) / window.toFloat())
  }
  return res
}
let data = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]
let ma = movingAverage(data, 3)
for m in ma { write(f"{m:.1f} ") }
print("")
`
  },
  {
    task: "Write a Mycel program implementing a simple calculator parser evaluating a list of tokens.",
    code: `fn calc(a: Int, op: String, b: Int) -> Int => when op {
  "+" => a + b
  "-" => a - b
  "*" => a * b
  "/" => a.div(b)
  _ => 0
}
print(calc(10, "+", 5), calc(10, "*", 3), calc(10, "/", 2))
`
  },
  {
    task: "Write a Mycel program calculating the dot product of two integer vectors.",
    code: `fn dotProduct(v1: [Int], v2: [Int]) -> Int {\n  var total = 0\n  for p in v1.zip(v2) {\n    total += p.0 * p.1\n  }\n  return total\n}\nprint(dotProduct([1, 2, 3], [4, 5, 6]))\n`
  },
  {
    task: "Write a Mycel program that computes the Sieve of Eratosthenes to find primes up to 30.",
    code: `# mycel: ranges=inclusive
fn sieve(limit: Int) -> [Int] {
  var isP: {Int: Bool} = {}
  for i in 2..limit { isP[i] = true }
  for p in 2..limit {
    if isP.get(p, false) {
      var mult = p * 2
      while mult <= limit {
        isP[mult] = false
        mult += p
      }
    }
  }
  return [n for n in 2..limit if isP.get(n, false)]
}
print(sieve(30))
`
  },
  {
    task: "Write a Mycel program that merges two sorted lists into one sorted list.",
    code: `fn mergeSorted(a: [Int], b: [Int]) -> [Int] {
  var res: [Int] = []
  var i = 0
  var j = 0
  while i < a.length and j < b.length {
    if a[i] <= b[j] {
      res.push(a[i])
      i += 1
    } else {
      res.push(b[j])
      j += 1
    }
  }
  while i < a.length { res.push(a[i]); i += 1 }
  while j < b.length { res.push(b[j]); j += 1 }
  return res
}
print(mergeSorted([1, 3, 5, 7], [2, 4, 6, 8]))
`
  },
  {
    task: "Write a Mycel program implementing QuickSort on an array of integers.",
    code: `fn quickSort(arr: [Int]) -> [Int] {\n  if arr.length <= 1 { return arr }\n  let pivot = arr[0]\n  let rest = arr.slice(1, arr.length)\n  let less = rest.filter(x => x <= pivot)\n  let greater = rest.filter(x => x > pivot)\n  return quickSort(less).concat([pivot]).concat(quickSort(greater))\n}\nprint(quickSort([38, 27, 43, 3, 9, 82, 10]))\n`
  },
  {
    task: "Write a Mycel program that parses a URL query string into a map.",
    code: `fn parseQuery(query: String) -> {String: String} {\n  var params: {String: String} = {}\n  let pairs = query.split("&")\n  for p in pairs {\n    let parts = p.split("=")\n    if parts.length == 2 {\n      params[parts[0]] = parts[1]\n    }\n  }\n  return params\n}\nlet q = parseQuery("name=Alice&role=admin&active=true")\nprint(q["name"], q["role"], q["active"])\n`
  },
  {
    task: "Write a Mycel program that decodes a Run-Length Encoded string.",
    code: `fn decodeRle(s: String) -> String {
  var res: [String] = []
  var countStr = ""
  for ch in s {
    if ch.isDigit {
      countStr += ch.toString()
    } else {
      let n = Int.parse(countStr) else 1
      res.push(ch.toString().repeat(n))
      countStr = ""
    }
  }
  return res.join("")
}
print(decodeRle("3A2B4C"))
`
  },
  {
    task: "Write a Mycel program converting an integer to Roman numerals (up to 20).",
    code: `fn toRoman(n: Int) -> String {\n  let romans = [(10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]\n  var num = n\n  var res = ""\n  for pair in romans {\n    while num >= pair.0 {\n      res += pair.1\n      num -= pair.0\n    }\n  }\n  return res\n}\nprint(toRoman(4), toRoman(9), toRoman(14), toRoman(19))\n`
  },
  {
    task: "Write a Mycel program that computes the prime factors of an integer.",
    code: `fn primeFactors(n: Int) -> [Int] {\n  var num = n\n  var factors: [Int] = []\n  var d = 2\n  while d * d <= num {\n    while num % d == 0 {\n      factors.push(d)\n      num = num.div(d)\n    }\n    d += 1\n  }\n  if num > 1 { factors.push(num) }\n  return factors\n}\nprint(primeFactors(60), primeFactors(84))\n`
  },
  {
    task: "Write a Mycel program that splits an array into chunks of size n.",
    code: `fn chunkArray<T>(items: [T], size: Int) -> [[T]] {\n  var chunks: [[T]] = []\n  var i = 0\n  while i < items.length {\n    let end = if i + size < items.length { i + size } else { items.length }\n    chunks.push(items.slice(i, end))\n    i += size\n  }\n  return chunks\n}\nprint(chunkArray([1, 2, 3, 4, 5, 6, 7], 3))\n`
  },
  {
    task: "Write a Mycel program that counts lines, words, and characters in a paragraph.",
    code: `fn countStats(text: String) -> (Int, Int, Int) {
  let lines = text.lines().length
  let words = text.trim().split(" ").filter(w => not w.isEmpty).length
  let chars = text.length
  return (lines, words, chars)
}
let sample = "Line 1\\nLine 2 with words\\nLine 3"
let st = countStats(sample)
print(f"Lines: {st.0}, Words: {st.1}, Chars: {st.2}")
`
  },
  {
    task: "Write a Mycel program implementing a Binary Search Tree (BST) insertion and in-order traversal.",
    code: `class Node {
  let val: Int
  var left: Node? = nil
  var right: Node? = nil
  new(val: Int) { self.val = val }
}
fn insert(root: Node?, val: Int) -> Node {
  if root == nil { return Node(val: val) }
  let r = root
  if val < r.val {
    r.left = insert(r.left, val)
  } else {
    r.right = insert(r.right, val)
  }
  return r
}
fn inOrder(node: Node?, out: [Int]) {
  if node == nil { return }
  let n = node
  inOrder(n.left, out)
  out.push(n.val)
  inOrder(n.right, out)
}
var tree: Node? = nil
for v in [5, 3, 7, 2, 4, 6, 8] {
  tree = insert(tree, v)
}
var vals: [Int] = []
inOrder(tree, vals)
print(vals)
`
  },
  {
    task: "Write a Mycel program that parses a comma-separated values (CSV) line handling quotes.",
    code: `fn parseCsvLine(line: String) -> [String] {\n  return line.split(",").map(c => c.trim().replace("\\"", ""))\n}\nlet row = parseCsvLine("\\"Alice\\", 30, \\"Engineer\\"")\nprint(row[0], row[1], row[2])\n`
  },
  {
    task: "Write a Mycel program with a Currency Converter exchanging USD, EUR, and JPY using exchange rates in a map.",
    code: `let rates: {String: Float} = {"USD": 1.0, "EUR": 0.92, "JPY": 150.0}\nfn convert(amount: Float, from: String, to: String) -> Float {\n  let usd = amount / rates.get(from, 1.0)\n  return usd * rates.get(to, 1.0)\n}\nlet eur = convert(100.0, "USD", "EUR")\nlet jpy = convert(100.0, "USD", "JPY")\nprint(f"\${eur:.2f}")\nprint(f"\${jpy:.2f}")\n`
  },
  {
    task: "Write a Mycel program calculating combinations nCr = n! / (r! * (n-r)!).",
    code: `# mycel: ranges=inclusive
fn nCr(n: Int, r: Int) -> Int {
  var num = 1
  for i in 1..r {
    num = (num * (n - i + 1)).div(i)
  }
  return num
}
print(nCr(5, 2), nCr(6, 3))
`
  },
  {
    task: "Write a Mycel program converting seconds into hh:mm:ss format.",
    code: `fn formatSeconds(total: Int) -> String {\n  let h = total.div(3600)\n  let m = (total % 3600).div(60)\n  let s = total % 60\n  return f"{h:02d}:{m:02d}:{s:02d}"\n}\nprint(formatSeconds(3665), formatSeconds(72))\n`
  },
  {
    task: "Write a Mycel program implementing a state machine with Idle, Processing, and Done states.",
    code: `choice State { Idle, Processing(step: Int), Done }
class Worker {
  var state: State = .Idle
  fn step() {
    self.state = when self.state {
        .Idle => .Processing(step: 1)
        .Processing(s) => if s >= 2 { .Done } else { .Processing(step: s + 1) }
        .Done => .Done
    }
  }
}
let w = Worker()
w.step()
print(when w.state { .Processing(s) => f"Step {s}", _ => "Other" })
w.step()
print(when w.state { .Done => "Finished!", _ => "Running" })
`
  },
  {
    task: "Write a Mycel program rotating a list to the left by k positions.",
    code: `fn rotateLeft<T>(items: [T], k: Int) -> [T] {\n  let shift = k % items.length\n  return items.slice(shift, items.length).concat(items.slice(0, shift))\n}\nprint(rotateLeft([1, 2, 3, 4, 5], 2))\n`
  },
  {
    task: "Write a Mycel program that generates an ASCII bar chart for a list of values.",
    code: `let data = [("Apples", 5), ("Oranges", 8), ("Bananas", 3)]\nfor item in data {\n  let bar = "#".repeat(item.1)\n  print(f"{item.0.padRight(8)} | {bar} ({item.1})")\n}\n`
  },
  {
    task: "Write a Mycel program finding the mode (most frequent element) of an integer array.",
    code: `fn findMode(nums: [Int]) -> Int {\n  var freq: {Int: Int} = {}\n  for n in nums { freq[n] = freq.get(n, 0) + 1 }\n  var bestNum = nums[0]\n  var maxCount = 0\n  for n, count in freq {\n    if count > maxCount {\n      maxCount = count\n      bestNum = n\n    }\n  }\n  return bestNum\n}\nprint(findMode([1, 3, 2, 3, 4, 3, 2, 1]))\n`
  },
  {
    task: "Write a Mycel program that checks if a string contains balanced parentheses.",
    code: `fn isBalanced(s: String) -> Bool {\n  var count = 0\n  for ch in s {\n    if ch == '(' { count += 1 }\n    else if ch == ')' {\n      count -= 1\n      if count < 0 { return false }\n    }\n  }\n  return count == 0\n}\nprint(isBalanced("((1+2)*3)"), isBalanced("(()"), isBalanced(")("))\n`
  },
  {
    task: "Write a Mycel program calculating cumulative sum of an integer array.",
    code: `fn cumSum(nums: [Int]) -> [Int] {\n  var res: [Int] = []\n  var running = 0\n  for n in nums {\n    running += n\n    res.push(running)\n  }\n  return res\n}\nprint(cumSum([1, 2, 3, 4, 5]))\n`
  },
  {
    task: "Write a Mycel program implementing Matrix Addition.",
    code: `# mycel: ranges=inclusive
fn matrixAdd(m1: [[Int]], m2: [[Int]]) -> [[Int]] {
  var res: [[Int]] = []
  for r in m1.indices {
    var row: [Int] = []
    for c in m1[r].indices {
      row.push(m1[r][c] + m2[r][c])
    }
    res.push(row)
  }
  return res
}
print(matrixAdd([[1, 2], [3, 4]], [[5, 6], [7, 8]]))
`
  },
  {
    task: "Write a Mycel program testing bitwise AND, OR, XOR, and shifts on integers.",
    code: `let a = 12 # 0b1100\nlet b = 10 # 0b1010\nprint(a & b, a | b, a ^ b, 1 << 3, 16 >> 2)\n`
  },
  {
    task: "Write a Mycel program that safely retrieves an array item with index out-of-bounds protection.",
    code: `fn safeGet<T>(arr: [T], idx: Int, fallback: T) -> T {
  return arr.at(idx) else fallback
}
print(safeGet(["a", "b"], 1, "none"), safeGet(["a", "b"], 5, "none"))
`
  },
  {
    task: "Write a Mycel program that uses a Java ArrayList: create it, add two names, then print its size and its first item.",
    code: `from java.util import ArrayList --java

let names = ArrayList()
names.add("Ada")
names.add("Grace")
print("names:", names.size())
print("first:", names.get(0))
`
  },
  {
    task: "Write a Mycel program that uses a Java HashMap to store an age under a name and print it back.",
    code: `from java.util import HashMap --java

let ages = HashMap()
ages.put("Ada", 36)
print(ages.get("Ada"))
`
  },
  {
    task: "Write a Mycel program that calls a static method on the Java LocalDate class and an instance method on the result.",
    code: `from java.time import LocalDate --java

let day = LocalDate.of(2000, 1, 1)
print(day.getYear())
print(LocalDate.of(2024, 1, 1).isLeapYear())
`
  },
  {
    task: "Write a Mycel program that uses repeat to add 2 to a total three times, then uses show to print it.",
    code: `var total = 0
repeat 3 times {
  total += 2
}
show total
`
  },
  {
    task: "Write a Mycel program that prints 20% as a Float, and uses *% to print what percent 10 is of 200 and what percent 2 is of 4.",
    code: `print(20%, 10 *% 200, 2 *% 4)
`
  },
  {
    task: "Write a Mycel program that swaps a list in place with swap(), counts its items with counts(), and swaps a pair with swap().",
    code: `var letters = ["b", "a", "c"]
letters.swap()
print(letters, letters.counts())
print((1, "one").swap())
`
  },
  {
    task: "Write a Mycel program that uses the fallback word else to give a default for a nil value and for an empty average.",
    code: `let port: Int? = nil
let active = port else 8080
print(f"Server on {active}")
let total = [1, 2, 3].average() else 0.0
print(total)
`
  },
  {
    task: "Write a Mycel program that pipes a string through a function with then.",
    code: `fn tag(s: String) => f"[{s}]"
print("hi" then tag)
`
  },
];

