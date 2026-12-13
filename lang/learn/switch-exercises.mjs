// Each wrong submission is a porting slip for the task it belongs to. Diagnostic
// fragments come from the compiler's habit rules (habits.ts, lexer and parser).
const greeting = {
  task: 'Print <code>Hello, Ada!</code> from a top-level statement.',
  hint: 'Call <code>print("…")</code> at the top level.',
  solution: 'print("Hello, Ada!")',
  out: "Hello, Ada!",
};
const pythonGreeting = {
  task: 'With <code>score</code> set to <code>7</code>, print <code>high</code> for scores of at least 9, <code>ready</code> for scores of at least 5, and <code>keep going</code> otherwise.',
  hint: 'Use <code>if</code>, <code>else if</code>, and <code>else</code> with braces.',
  code: 'let score = 7',
  solution: 'let score = 7\nif score >= 9 {\n  print("high")\n} else if score >= 5 {\n  print("ready")\n} else {\n  print("keep going")\n}',
  out: "ready",
};
const swiftGreeting = {
  ...greeting,
  task: 'Use <code>name</code> and string interpolation to print <code>Hello, Ada!</code>.',
  hint: 'Start the string with <code>f"</code> and put <code>name</code> between braces.',
  code: 'let name = "Ada"',
  solution: 'let name = "Ada"\nprint(f"Hello, {name}!")',
};
const functions = {
  task: 'Write a typed function <code>repeatLabel</code> that takes a name and a whole-number count. Call it with <code>"Ada"</code> and <code>2</code> to print <code>Ada x2</code>.',
  hint: 'Start with <code>fn repeatLabel(name: String, count: Int) -&gt; String</code> and return an f-string.',
  solution: 'fn repeatLabel(name: String, count: Int) -> String => f"{name} x{count}"\nprint(repeatLabel("Ada", 2))',
  out: "Ada x2",
};
const collections = {
  task: 'Filter <code>scores</code> to keep only the values equal to <code>2</code>. Count them in a loop and print the count.',
  hint: 'Use <code>scores.filter { it == 2 }</code> and <code>hits += 1</code> in a <code>for</code> loop.',
  code: 'let scores = [2, 5, 2]\nvar hits = 0',
  solution: 'let scores = [2, 5, 2]\nvar hits = 0\nlet twos = scores.filter { it == 2 }\nfor score in twos {\n  hits += 1\n}\nprint(hits)',
  out: "2",
};
const swiftCollections = {
  task: 'Print the indexes of <code>scores</code> in a loop, one per line.',
  hint: '<code>scores.indices</code> gives every valid position of <code>scores</code> (<code>0..scores.length - 1</code>).',
  code: 'let scores = [2, 5, 2]',
  solution: 'let scores = [2, 5, 2]\nfor i in scores.indices {\n  print(i)\n}',
  out: "0\n1\n2",
};
const optionals = {
  task: 'Encode an object with the key <code>reading</code> using <code>json.encode</code>. Use the optional reading when it has a value and <code>1.5</code> when it is missing.',
  hint: 'Use <code>if let reading = reading</code> to unwrap the optional, or <code>reading else 1.5</code> for a fallback.',
  code: 'import json\nlet reading: Float? = nil',
  solution: 'import json\nlet reading: Float? = nil\nif let reading = reading {\n  print(json.encode({"reading": reading}))\n} else {\n  print(json.encode({"reading": 1.5}))\n}',
  out: '{"reading":1.5}',
};
const optionalReason = 'Use nil for a missing value. The Float? annotation lets you supply a fallback with else or unwrap the value with if let.';

// [correct text, carried-over spelling, compiler message fragment, concept, explanation]
const variants = {
  python: [
    ["else if", "elif", '`elif` is Python', "Python elif", "Write else if as two words, followed by the condition and a braced block."],
    ["fn repeatLabel", "def repeatLabel", '`def` is Python', "Python def", "Define the function with fn and keep the parameter types after the names."],
    ["{ it == 2 }", "(lambda score: score == 2)", '`lambda` is Python', "Python lambda", "Use a brace closure: filter { it == 2 }. The parameter it is the current item."],
    ["else {", "else:\n", 'a `:` block is Python', "Python colon block", "Mycel uses `{ ... }` for blocks instead of a colon."],
    ["fn summarize", "def summarize", '`def` is Python', "Python def", "Define summarize with fn and declare its Result return type after ->."],
  ],
  "javascript-typescript": [
    ["print(", "// Greet the reader\nprint(", "comments start with #", "JavaScript // comments", "Start the comment with #. The // operator does whole-number division."],
    ["count: Int", "count: number", '`number` is TypeScript', "TypeScript number", "Use Int for this whole-number count. Float is for decimal numbers."],
    ["it == 2", "it === 2", '`===` is JavaScript', "JavaScript strict equality", "Mycel compares values with ==. Keep two equals signs in the filter."],
    ["= nil", "= undefined", '`undefined` is JavaScript', "JavaScript undefined", optionalReason],
    ["fn highPorts", "function highPorts", '`function` is JavaScript', "JavaScript function", "Use fn highPorts(...) and put the Result return type after ->."],
  ],
  java: [
    ['print("Hello, Ada!")', 'public static void main(String[] args) {\n  print("Hello, Ada!")\n}', 'Mycel needs no class or `main`', "Java main method", "Write print at the top level. There is no class or public static void main wrapper to add."],
    ["fn repeatLabel", "int repeatLabel", '`int` is Java/C', "Java type-first declaration", "Start the function with fn. Put the return type after -> and each parameter type after a colon."],
    ["hits += 1", "hits++", '`x++`', "Java increment", "Use hits += 1 to add to the mutable counter."],
    ["Float?", "Double?", '`Double` is', "Java Double", "Use Float? for an optional decimal reading."],
    ["print(report)", "System.out.println(report)", '`System.out.println` is Java', "Java System.out.println", "Call print(report) to write the JSON report."],
  ],
  go: [
    ["print(", "fmt.Println(", '`fmt.Println` is Go', "Go fmt.Println", "Call print directly. You do not need a fmt import or namespace."],
    ["fn repeatLabel", "func repeatLabel", '`func` is Go/Swift', "Go func", "Write fn and place each parameter type after a colon."],
    ["hits += 1", "hits++", '`x++`', "Go increment", "Use hits += 1 to increment the counter."],
    ["Float?", "float64?", '`float64` is Go', "Go float64", "Use Float? for an optional decimal reading."],
    ["let args = env.args()", "args := env.args()", '`:=` is Go', "Go short declaration", "Declare args with let args = env.args(). Use var for bindings that change later."],
  ],
  rust: [
    ["print(", "println!(", '`println`', "Rust println! macro", "Call print as a regular function without the exclamation mark."],
    ["count: Int", "count: i32", '`i32` is Rust', "Rust i32", "Mycel spells its whole-number type Int."],
    ["let scores =", "let scores: Vec<Int> =", "`Vec<Int>` is another language's list type", "Rust Vec type", "Write the Mycel list type as [Int], or let the compiler infer it from [2, 5, 2]."],
    ["Float?", "f64?", '`f64` is Rust', "Rust f64", "Use Float? for an optional decimal reading."],
    ["let nums", "let mut nums", '`let mut` is Rust', "Rust let mut", "Use var for reassignment. This list is computed once, so let is enough."],
  ],
  swift: [
    ['f"Hello, {name}!"', '"Hello, \\(name)!"', "is Swift — Mycel writes f", "Swift string interpolation", 'Use an f-string such as f"Hello, {name}!".'],
    ["fn repeatLabel", "func repeatLabel", '`func` is Go/Swift', "Swift func", "Use fn for functions. Swift-style typed bindings such as var x: Int = 0 already work."],
    ["indices", "0..<len", '`..<` is Swift', "Swift half-open range", "Mycel's .. includes both ends; use scores.indices (or 0..len(scores) - 1) for list positions."],
    ["if let reading = reading", "if let reading", "is Swift shorthand", "Swift shorthand if let", "Name the optional after the equals sign: if let reading = reading { ... }."],
    ['f"error: {msg}"', '"error: \\(msg)"', "is Swift — Mycel writes f", "Swift string interpolation", 'Write f"error: {msg}" to interpolate the error message.'],
  ],
  csharp: [
    ["print(", "// Greet the reader\nprint(", "comments start with #", "C# // comments", "Use # for a comment. The // operator does whole-number division."],
    ["name: String", "name: string", '`string` — Mycel writes `String`', "C# string type", "Mycel spells the text type String with a capital S."],
    ["for score", "foreach score", '`foreach`', "C# foreach", "Write for score in twos to walk the filtered list."],
    ["Float?", "double?", '`double` is', "C# double", "Use Float? for an optional decimal reading."],
    ["fn parseInvoice(raw: String)", "fn parseInvoice(raw: string)", '`string` — Mycel writes `String`', "C# string type", "Declare the report input with raw: String."],
  ],
  cpp: [
    ['print("Hello, Ada!")', 'std::cout << "Hello, Ada!"', '`::` is Rust/C++', "C++ stream output", "Call print directly to write the greeting. Mycel uses a dot for module members."],
    ["count: Int", "count: int", '`int` is Java/C', "C++ int type", "Mycel uses Int, written after the parameter name and a colon."],
    ["hits += 1", "hits++", '`x++`', "C++ increment", "Write hits += 1 to update the counter."],
    ["= nil", "= NULL", '`NULL` is C', "C/C++ NULL", optionalReason],
    ["let avg", "double avg", '`double` is Java/C', "C++ type-first declaration", "Use let avg to infer the type, or write let avg: Float to spell it out."],
  ],
};

export function switchingExercise(lang, part, readSample) {
  const project = part.num === 5;
  const exercises = [
    lang.slug === "python" ? pythonGreeting : lang.slug === "swift" ? swiftGreeting : greeting,
    functions,
    lang.slug === "swift" ? swiftCollections : collections,
    optionals,
    project && {
      task: part.projectPrompt,
      hint: 'Keep the input setup. Use <code>.extract(Int)</code> for the numbers, then compute the fields shown in the expected JSON and encode them with <code>json.encode</code>.',
      code: readSample(lang.slug, part.starterFile),
      solution: readSample(lang.slug, part.solutionFile),
      out: part.solutionOut,
    },
  ];
  const { task, hint, code, solution, out } = exercises[part.num - 1];
  const [correct, wrong, diagnosticIncludes, concept, reason] = variants[lang.slug][part.num - 1];
  if (!solution.includes(correct)) throw new Error(`Missing mistake anchor ${lang.slug}/${part.id}: ${correct}`);
  return {
    id: part.id,
    title: part.title,
    level: 0,
    challenge: project,
    task,
    hints: [hint],
    code: code ?? "# Write your solution here.\n",
    solution,
    tests: [{ out }],
    commonMistakes: [{ match: { diagnosticIncludes }, sampleWrong: solution.replace(correct, wrong), concept, reason }],
  };
}
