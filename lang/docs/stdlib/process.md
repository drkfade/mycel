# process

## Output

```mycel
public record Output
```

#### get ok

```mycel
get ok: Bool
```

## run

```mycel
public extern fn run(command: String, args: [String] = [], input: String = "", timeoutMs: Int = 30000) -> Result<Output, Error>
```

Run a program without a shell. Needs `capabilities.process.run` listing the executable (or true).

## pid

```mycel
public extern fn pid() -> Int
```
