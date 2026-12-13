import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { format } from "../src/fmt";
import { errors, out, spawnCli } from "./helpers";

const owner = `let fruits = ["Apple", "Banana", "Mango", "Walmart Bag"]
let e = "Idk long sentence"
if "Walmart Bag" in fruits and "long" in e {
print("Woahhh all conditions are met")
}`;
const cli = path.resolve(__dirname, "../../bin/mycel");

test("P24: the owner's unindented program runs unchanged, and membership and subsets follow static types", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mycel-owner-"));
  const file = path.join(dir, "owner.myc");
  try {
    writeFileSync(file, owner);
    const run = spawnCli(cli, ["run", file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "Woahhh all conditions are met\n");
    assert.equal(readFileSync(file, "utf8"), owner);
    assert.match(format(owner), /\n  print\("Woahhh all conditions are met"\)/);
  } finally {
    rmSync(file, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(await out(owner + `
print("Kiwi" in fruits, "short" in e)
print(["Apple", "Mango"] in fruits, ["Apple", "Kiwi"] in fruits)
print([] in fruits, Set(["Apple"]) in fruits, ["Apple"] in Set(["Apple"]))
print(["Apple"] in {"Apple": 4}, "Apple" in {"Apple": 4}, "Kiwi" in {"Apple": 4})
print([1, 2] in 1..3, 3 in 1..3, ["long", "sentence"] in e)
let rows = [[1, 2], [3]]
print([1, 2] in rows, [1, 3] in rows, [[1, 2], [3]] in rows, [] in rows)
let emptyRow: [Int] = []
print(emptyRow in rows)
let decimalRows: [[Float]] = [[1.0]]
print([1] in decimalRows)
enum Fruit { Apple, Pear }
let fruitKinds = [Fruit.Apple]
print([.Apple] in fruitKinds, .Apple in fruitKinds)
print(true in [true or false], false in [true and false])
print(not "Kiwi" in fruits and "long" in e or false, "Apple" not in fruits, "Kiwi" !in fruits)`),
    "Woahhh all conditions are met\nfalse false\ntrue false\ntrue true true\ntrue true false\ntrue true true\ntrue false true true\nfalse\ntrue\ntrue true\ntrue true\ntrue false true");
});

test("P24: option groups short-circuit, bind the first match and check subsets across options", async () => {
  assert.equal(await out(`
fn third() -> [String] {
  print("looked in third")
  return ["Mango"]
}
fn fruit() -> String {
  print("looked for Apple")
  return "Apple"
}
let cart1 = ["Apple", "Pear"]
let cart2 = ["Apple", "Kiwi"]
if true and fruit() in (cart1 or cart2 or third()) as found {
  print(f"Apple is in {found}", found.value)
}
print("Mango" in (cart1 or cart2 or third()))
print("Apple" in (cart1 and cart2), "Pear" in (cart1 and cart2), "Plum" in (cart1 or cart2))
print(["Pear", "Kiwi"] in (cart1 or cart2), ["Pear", "Plum"] in (cart1 or cart2))
print(["Apple"] in (cart1 and cart2), ["Apple", "Pear"] in (cart1 and cart2))
if ["Pear", "Kiwi"] in (cart1 or cart2) as found { print(found, found.value) }
if [] in (cart1 or cart2) as found { print(found) }
if "Pear" in (cart2 or (cart1) # the last cart
) as found { print(found) }
if "missing" in (cart1 or cart2) as found { print(found) } else { print("none") }
let title = "Title"
let body = "A long story"
print(false or "long" in (title or body) and not "short" in (title or body))
var rounds = 0
while rounds < 1 and "Kiwi" in (cart1 or cart2) as found {
  print(found, found.value)
  rounds += 1
}
`), `looked for Apple
Apple is in cart1 ["Apple", "Pear"]
looked in third
true
true false false
true false
true false
cart1 ["Apple", "Pear"]
cart1
(cart1)
none
true
cart2 ["Apple", "Kiwi"]`);
  const prefix = 'let cart1 = ["Apple"]\nlet cart2 = ["Kiwi"]\n';
  assert.match(errors(prefix + 'if "Apple" in (cart1 and cart2) as found { print(found) }')[0].message, /and.*no single match/);
  assert.match(errors(prefix + 'print("Apple" in (cart1 or 42))')[0].message, /option 2 \(42\)/);
  assert.match(errors(prefix + 'print("Apple" in (cart1 or "Apple"))')[0].message, /option 2.*String.*expected \[String\]/);
  assert.match(errors(prefix + 'if "Apple" in (cart1 or cart2) as found { print(found) } else { print(found) }')[0].message, /cannot find `found`/);
  assert.match(errors(prefix + 'if "Apple" in (cart1 or cart2) as found or true { print(found) }')[0].message, /guarantees a match/);
});

test("P24: check --json and fix share exact UTF-16 edits, including edits discovered after parsing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mycel-fix-test-"));
  const file = path.join(dir, "example.myc");
  const source = `let cart1 = ["🍎"]
let cart2 = ["Mango"]
if "🍎" in [cart1 or cart2] as found {
print(f"{found}")
}
prnt("done") # keep this comment
`;
  const expected = source.replace("[cart1 or cart2]", "(cart1 or cart2)").replace("prnt(", "print(");
  const call = (...args: string[]) => spawnCli(cli, args, { encoding: "utf8" });
  try {
    writeFileSync(file, source);
    const c = call("check", file, "--json");
    assert.equal(c.status, 1);
    const [diag] = JSON.parse(c.stdout);
    assert.deepEqual(diag.fix, { file: diag.file, range: { start: source.indexOf("[cart1"), end: source.indexOf("] as") + 1 }, original: "[cart1 or cart2]", replacement: "(cart1 or cart2)", risk: "safe" });
    const preview = call("fix", file);
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(preview.stdout, /-if "🍎" in \[cart1 or cart2\]/);
    assert.match(preview.stdout, /\+print\("done"\) # keep this comment/);
    assert.equal(readFileSync(file, "utf8"), source);
    const write = call("fix", file, "--write");
    assert.equal(write.status, 0, write.stderr);
    assert.equal(readFileSync(file, "utf8"), expected);
    assert.equal(call("run", file).stdout, "cart1\ndone\n");
    assert.match(call("fix", file).stdout, /No exact fixes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P24: machine fixes edit only the known token and leave examples as advice", () => {
  for (const [code, original, replacement] of [
    ['print([1].lenght)', "lenght", "length"],
    ['print(1 is not True)', "is not True", "!= true"],
    ['let m: {String: Int} = {:}', "{:}", "{}"],
    ['let xs = #[1, 2]', "#[1, 2]", "Set([1, 2])"],
    ['print(1', "", ")"],
    ['if false { print(1) }\nelif true { print(2) }', "elif", "else if"],
    ['if 2 === 2 { print(1) }', "===", "=="],
  ]) {
    const [d] = errors(code);
    assert.ok(d.fix, JSON.stringify(d));
    assert.equal(code.slice(d.fix.range.start, d.fix.range.end), original);
    assert.equal(d.fix.replacement, replacement);
  }
  const [d] = errors("print(unknownValue)");
  assert.ok(d.suggestion);
  assert.equal(d.fix, undefined);
});
