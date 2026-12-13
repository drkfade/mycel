# fs

## readText

```mycel
public extern fn readText(path: String) -> Result<String, Error>
```

## writeText

```mycel
public extern fn writeText(path: String, text: String) -> Result<Void, Error>
```

## appendText

```mycel
public extern fn appendText(path: String, text: String) -> Result<Void, Error>
```

## exists

```mycel
public extern fn exists(path: String) -> Result<Bool, Error>
```

## isDir

```mycel
public extern fn isDir(path: String) -> Result<Bool, Error>
```

## list

```mycel
public extern fn list(path: String) -> Result<[String], Error>
```

## mkdirs

```mycel
public extern fn mkdirs(path: String) -> Result<Void, Error>
```

## remove

```mycel
public extern fn remove(path: String) -> Result<Void, Error>
```

## size

```mycel
public extern fn size(path: String) -> Result<Int, Error>
```

## join

```mycel
public extern fn join(a: String, b: String) -> String
```

## dirname

```mycel
public extern fn dirname(path: String) -> String
```

## basename

```mycel
public extern fn basename(path: String) -> String
```

## extension

```mycel
public fn extension(path: String) -> String
```
