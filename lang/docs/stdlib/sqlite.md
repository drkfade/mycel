# sqlite

## Db

```mycel
public extern class Db
```

#### open

```mycel
shared fn open(path: String) -> Result<Db, Error>
```

#### exec

```mycel
fn exec(sql: String, params: [Any] = []) -> Result<Void, Error>
```

Run statements that return no rows. Parameters bind to `?` placeholders.

#### query

```mycel
fn query(sql: String, params: [Any] = []) -> Result<[{String: Any}], Error>
```

Run a query; each row is a map from column name to Int, Float, String or nil.

#### close

```mycel
fn close()
```

## open

```mycel
public fn open(path: String = ":memory:") -> Result<Db, Error>
```
