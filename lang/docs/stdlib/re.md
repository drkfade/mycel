# re

## Match

```mycel
public record Match
```

## Regex

```mycel
public extern class Regex
```

#### compile

```mycel
shared fn compile(pattern: String, flags: String = "") -> Result<Regex, Error>
```

#### isMatch

```mycel
fn isMatch(text: String) -> Bool
```

#### find

```mycel
fn find(text: String) -> Match?
```

#### findAll

```mycel
fn findAll(text: String) -> [Match]
```

#### replace

```mycel
fn replace(text: String, with: String) -> String
```

#### split

```mycel
fn split(text: String) -> [String]
```

## compile

```mycel
public fn compile(pattern: String, flags: String = "") -> Result<Regex, Error>
```

## isMatch

```mycel
public fn isMatch(pattern: String, text: String, flags: String = "") -> Bool
```

## find

```mycel
public fn find(pattern: String, text: String, flags: String = "") -> Match?
```

## findAll

```mycel
public fn findAll(pattern: String, text: String, flags: String = "") -> [Match]
```

## replace

```mycel
public fn replace(pattern: String, text: String, with: String, flags: String = "") -> String
```

## split

```mycel
public fn split(pattern: String, text: String, flags: String = "") -> [String]
```
