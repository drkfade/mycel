# env

## args

```ply
pub extern fn args() -> [String]
```

Command-line arguments given to the program (always available).

## get

```ply
pub extern fn get(name: String) -> Result<String?, Error>
```

Value of an environment variable. An isv requires its name in `allow.env`. Unset granted variables return `Ok(nil)` and denied reads return `Err(CapabilityError)`.

## platform

```ply
pub extern fn platform() -> String
```
