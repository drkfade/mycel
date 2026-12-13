# json

## Json

```mycel
enum Json { Null, Bool(Bool), Num(Float), Str(String), Arr([Json]), Obj({String: Json}) }
```

A JSON value. Where a Json is expected, literals are JSON by themselves: `let v: json.Json = {"a": [1, true, nil]}`.

#### get length

```mycel
get length: Int
```

Items in an array/object, characters in a string, else 0 — so len(data["items"]) works.

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### get isNull

```mycel
get isNull: Bool
```

#### get asString

```mycel
get asString: String?
```

#### get asFloat

```mycel
get asFloat: Float?
```

#### get asInt

```mycel
get asInt: Int?
```

#### get asBool

```mycel
get asBool: Bool?
```

#### get asArray

```mycel
get asArray: [Json]?
```

#### get asObject

```mycel
get asObject:
```

#### get keys

```mycel
get keys: [String]
```

#### get values

```mycel
get values: [Json]
```

#### contains

```mycel
fn contains(key: String) -> Bool
```

#### contains

```mycel
fn contains(val: Json) -> Bool
```

#### get

```mycel
fn get(key: String) -> Json?
```

Member of an object, or nil when this is not an object or the key is missing.

#### at

```mycel
fn at(index: Int) -> Json?
```

Element of an array, or nil when out of range or not an array.

#### stringify

```mycel
fn stringify() -> String
```

#### []

```mycel
operator [](key: String) -> Json
```

`data["name"]` like a Python dict / JS object: the member, or Null when missing or not an object.

#### []

```mycel
operator [](index: Int) -> Json
```

`items[0]`: the element, or Null when out of range or not an array.

#### toString

```mycel
fn toString() -> String
```

Text as it is, everything else as JSON (so print(data["name"]) shows Ada, not Str("Ada")).

## parse

```mycel
public extern fn parse(text: String) -> Result<Json, Error>
```

Parse JSON text. Numbers are Floats; integers up to 2^53 round-trip exactly.

## stringify

```mycel
public extern fn stringify(value: Json) -> String
```

Compact JSON text for a Json value.

## pretty

```mycel
public extern fn pretty(value: Json) -> String
```

Indented JSON text for a Json value.

## encode

```mycel
public extern fn encode(value: Any) -> String
```

JSON text for any plain value: numbers, strings, arrays, maps with String keys, structs and classes (their fields), enums.
