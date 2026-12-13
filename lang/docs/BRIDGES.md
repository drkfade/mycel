# Bridges: using packages from other languages

Import Python, npm and Java libraries directly from Mycel. From your project
directory, install the packages you want to call.

```sh
ply install requests --python
ply install lodash --npm
```

```mycel
import requests --python
import lodash --npm
from java.util import ArrayList --java
```

A foreign import ends with its runtime flag. Use the module's name, which can
differ from the install name. For example, `pillow` provides
`import PIL --python`. Quote non-identifier names and give them an alias,
as in `import "@scope/pkg" as pkg --npm`. Built-in Mycel imports use plain
names, such as `import math`.

| Runtime | Requirements | Project store |
| --- | --- | --- |
| Python | Python 3 with `venv` for installs. The standard library needs no package install. | `.ply/python/venv/` |
| npm | npm for installs. npm packages execute in Mycel's Node process. | `.ply/node/node_modules/` |
| Java | JDK. Import JDK classes directly or install Maven packages with `ply install group:artifact --java`. | `.ply/java/` |

`ply.lock` records the installed versions, integrity hashes and provided modules.
Install scripts are disabled for npm packages. Rust, Go and Swift runtime flags
are recognised, and installation and imports for those runtimes are unavailable.

## Java -> Mycel

Java classes are called like functions. There is no `new` and no type on a variable. These rows were checked with
`mycel check` and `mycel run` on a local JDK (the GUI row is checked only; it needs a display to run).

| Java | Mycel | Notes |
| --- | --- | --- |
| `import java.util.ArrayList;` | `from java.util import ArrayList --java` | JDK classes need no install. Import several at once: `from java.util import ArrayList, HashMap --java`. |
| `new ArrayList<>()` | `let xs = ArrayList()` | `new ArrayList()` is an error (E0101): `new` is JavaScript/Java. |
| `xs.add("a")`, `xs.get(0)`, `xs.size()` | `xs.add("a")`, `xs.get(0)`, `xs.size()` | Methods use the same dot. Overloads are picked by a scoring rule, not full Java rules: simple overloads work. |
| `LocalDate.of(2024, 2, 29)` (static) | `LocalDate.of(2024, 2, 29)` | Static methods are called on the class name. |
| `d.isLeapYear()` (instance) | `d.isLeapYear()` | Instance methods are called on the object. |
| `JFrame frame = new JFrame("Hi");` | `from javax.swing import JFrame --java` then `let frame = JFrame("Hi")` | Checked, not run here. Swing listeners are a known gap: a callback can race the main program's input. |
| `import com.example.lib.Thing;` (Maven) | `ply install group:artifact --java`, then `from pkg import Class --java` | Maven jars need install consent in a project. Not checked end to end here. See [Run permissions](#run-permissions). |

```mycel
from java.util import ArrayList, HashMap --java
from java.time import LocalDate --java

let xs = ArrayList()
xs.add("a")
print(xs.get(0), xs.size())

let m = HashMap()
m.put("k", 3)
print(m.get("k"))

let d = LocalDate.of(2024, 2, 29)
print(d.isLeapYear())
```

Output of that program:

```text
a 1
3
true
```

## Run permissions

Third-party installs require consent. Plain runs and opev enable bridges by default,
and packages can execute with account-level access. `--bridges=false` disables
bridges. Narrowing other permissions in a plain run or opev can also block a
bridge that would bypass them.

An isv needs the install name under its runtime key in `allow` in `env.json`.
Use `jdk` for JDK classes. Python and Java helpers also need named executables
where the platform supports those grants. See [Environments](ENVIRONMENTS.md).

## Values and calls

The compiler generates Mycel bindings for a foreign module.
Function calls return `Result<foreign.Value, Error>`. Simple values cross the
bridge as data, and foreign objects can stay in their runtime as handles.
Use `value.attr("name")` for an attribute and `value.call("method", args...)`
for a method. Python keyword arguments use Mycel named arguments, such as
`requests.get(url, timeout: 5)`. Runtime errors report the foreign exception.

Python and Java use helper processes over stdin and stdout. See
[`tools/pybridge.py`](../tools/pybridge.py) and
[`bridges/java/Bridge.java`](../bridges/java/Bridge.java) for their protocols.
