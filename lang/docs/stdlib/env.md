# env

## args

```mycel
public extern fn args() -> [String]
```

Command-line arguments given to the program (always available).

## get

```mycel
public extern fn get(name: String) -> Result<String?, Error>
```

Read an environment variable. Use --env=false to block reads. An isv needs the name in allow.env. Unset granted variables return Ok(nil); blocked reads return Err(CapabilityError).

## platform

```mycel
public extern fn platform() -> String
```
