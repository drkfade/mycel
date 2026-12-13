# Environments: isv and opev

A Mycel environment gives a project its own installed packages and cache. Create it in your project folder and select it once. Mycel remembers your choice in `.mycel/env` when you open another terminal.

```sh
myc env new scratch --isv
myc env use scratch
myc env info
myc run
myc env list
myc env off
```

## Run unfamiliar code in an isv

An **isv** reads project files, writes inside its own folder, and fetches public HTTP and HTTPS URLs. Access to other files, local or private network destinations, listening ports, programs, environment variables, desktop controls and foreign packages requires a named grant. Keep secrets outside the project because the script can read project files and send them to a public server.

On Linux, `isv` requires bubblewrap and working unprivileged user namespaces.
Its default writable directory is the environment's `cache/`. Explicit file
grants must point to existing paths for bubblewrap to mount. Named executable
and listener grants require macOS. Plain runs and `opev` work without bubblewrap.

Use a temporary isv for one file. Mycel removes it when the run ends.

```sh
myc downloaded.myc --isv
myc downloaded.myc --isv --network=false
```

For a named environment, edit its `env.json` outside the run. Put exceptions in `allow`. Here the script can read the environment variable `WEATHER_UNITS` and fetch an API on your own computer.

```json
{
  "kind": "isv",
  "allow": {
    "env": ["WEATHER_UNITS"],
    "net": ["localhost:8080"]
  }
}
```

Keep the other fields that `myc env new` wrote. Running code cannot edit this settings file. For every grant key and platform limit, see the [environment specification](#spec-11-environments).

## Run your own scripts in an opev

An **opev** has its own packages and cache. It allows the same operations as a plain run, including files, network, processes and desktop controls. Use plain runs and opev for code you trust. Both also enable environment-variable reads and package bridges by default.

```sh
myc env new work --opev
myc env use work
ply install tensor
myc main.myc --network=false --files=read
myc main.myc --opev --control=false
```

`ply install` shows package capabilities before asking for consent. Use `--yes` in an automated install once you have reviewed the package. Mycel records approval in the environment's `ply.lock` and asks again when a package requests additional capabilities.

Put run flags after the file and pass dashed program arguments after `--`.
For example, `myc main.myc --network=false -- --format=json` turns off
networking and passes `--format=json` to the program. An unknown `--name=value`
before `--` stops the run with exit status 2. Legacy `--allow-*` flags are still accepted for compatibility. Additional isv access comes from `env.json`.
Use `myc env off` to return to plain runs.

### Run flags

The complete list is also available with `mycel help run`.

| Flag | Effect | Plain run and opev default |
| --- | --- | --- |
| `--isv` | Use a disposable OS sandbox with project reads and public HTTP(S) | — |
| `--opev` | Use a disposable open environment | — |
| `--network=false` | Disable network requests and HTTP listeners | Requests and listeners enabled |
| `--files=false` | Disable file reads and writes in the program | Reads and writes enabled |
| `--files=read` | Keep permitted file reads and disable writes | Reads and writes enabled |
| `--run=false` | Disable subprocesses | Subprocesses enabled |
| `--env=false` | Disable environment-variable reads | Environment reads enabled |
| `--bridges=false` | Disable Python, npm and Java bridges | Bridges enabled with package install consent |
| `--control=false` | Disable desktop control, screen and clipboard access | Enabled on supported desktops, subject to OS access |
| `--max-steps=<n>` | Limit execution steps | — |
| `--max-seconds=<n>` | Limit execution time | — |
| `--max-output=<bytes>` | Limit output | — |
| `--max-string=<chars>` | Limit string length | — |
| `--isolated` | Run in a worker with a hard heap cap | — |
| `--max-memory-mb=<n>` | Set the worker heap cap | — |
| `--json` | Print errors as JSON | — |
| `--apply-correction` | (short: `-ac`) Apply only the first suggested correction in memory, then run | Off; the file is never touched |
| `--apply-correction-save` | (short: `-acs`) Apply only the first correction, run, then save it (never saves a declined one) | Off |
| `--apply-all-corrections` | (short: `-aac`) Apply every suggested correction in memory, then run | Off |
| `--apply-all-corrections-save` | (short: `-aacs`) Apply all, run, then save the file (declined corrections are never saved) | Off |
| `--dangerously-skip-confirmation` | (short: `-dsc`) Answer yes to every confirmation menu and print a warning | Off; with no terminal a risky correction is listed, not applied (exit 3) |
