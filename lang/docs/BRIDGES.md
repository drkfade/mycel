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
