# log

## Level

```mycel
enum Level { Debug, Info, Warn, Error }
```

## threshold

```mycel
var threshold = 1
```

## setLevel

```mycel
public fn setLevel(level: Level)
```

## emit

```mycel
fn emit(rank: Int, tag: String, message: String)
```

## debug

```mycel
public fn debug(message: String)
```

## info

```mycel
public fn info(message: String)
```

## warn

```mycel
public fn warn(message: String)
```

## error

```mycel
public fn error(message: String)
```
