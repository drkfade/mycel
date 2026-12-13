# files

## Path

```mycel
public record Path
```

#### get name

```mycel
get name: String
```

#### get extension

```mycel
get extension: String
```

#### get stem

```mycel
get stem: String
```

#### get parent

```mycel
get parent: Path
```

#### text

```mycel
fn text() -> Result<String, Error>
```

#### read

```mycel
fn read() -> Result<String, Error>
```

#### lines

```mycel
fn lines() -> Result<[String], Error>
```

#### write

```mycel
fn write(content: String) -> Result<Void, Error>
```

#### append

```mycel
fn append(content: String) -> Result<Void, Error>
```

#### exists

```mycel
fn exists() -> Bool
```

#### isDir

```mycel
fn isDir() -> Bool
```

#### isFile

```mycel
fn isFile() -> Bool
```

#### size

```mycel
fn size() -> Result<Int, Error>
```

#### list

```mycel
fn list() -> Result<[Path], Error>
```

#### join

```mycel
fn join(part: String) -> Path
```

#### mkdir

```mycel
fn mkdir() -> Result<Void, Error>
```

#### remove

```mycel
fn remove() -> Result<Void, Error>
```

#### toString

```mycel
fn toString() -> String
```

#### /

```mycel
operator /(part: String) -> Path
```

#### /

```mycel
operator /(other: Path) -> Path
```

## path

```mycel
public fn path(p: String) -> Path
```

## read

```mycel
public fn read(path: String) -> Result<String, Error>
```

## write

```mycel
public fn write(path: String, content: String) -> Result<Void, Error>
```

## append

```mycel
public fn append(path: String, content: String) -> Result<Void, Error>
```

## exists

```mycel
public fn exists(path: String) -> Bool
```

## list

```mycel
public fn list(path: String = ".") -> Result<[String], Error>
```

## remove

```mycel
public fn remove(path: String) -> Result<Void, Error>
```

## mkdir

```mycel
public fn mkdir(path: String) -> Result<Void, Error>
```

## isDir

```mycel
public fn isDir(path: String) -> Bool
```

## isFile

```mycel
public fn isFile(path: String) -> Bool
```

## size

```mycel
public fn size(path: String) -> Result<Int, Error>
```

## lines

```mycel
public fn lines(path: String) -> Result<[String], Error>
```
