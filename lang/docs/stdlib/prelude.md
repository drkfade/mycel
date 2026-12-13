# prelude

## print

```mycel
extern fn print(...values: Any)
```

## write

```mycel
extern fn write(...values: Any)
```

## input

```mycel
extern fn input(prompt: String = "") -> String
```

Python-style input: shows the prompt, waits for one line, returns it without the newline.

## panic

```mycel
extern fn panic(message: String) -> Never
```

## assert

```mycel
extern fn assert(condition: Bool, message: String = "assertion failed")
```

## str

```mycel
extern fn str(value: Any) -> String
```

## repr

```mycel
extern fn repr(value: Any) -> String
```

## len

```mycel
extern fn len(value: Any) -> Int
```

## typeName

```mycel
extern fn typeName(value: Any) -> String
```

## round

```mycel
extern fn round(value: Float, digits: Int = 0) -> Float
```

Round to a number of decimal places: round(14.850000000000001, 2) is 14.85; round(1234.5, -2) is 1200.0. `x.round()` gives a whole Int instead.

## askInt

```mycel
fn askInt(prompt: String, min: Int? = nil, max: Int? = nil) -> Int
```

Ask again until the answer is a whole number inside the optional inclusive bounds. End of input keeps input()'s normal error.

## plural

```mycel
fn plural(n: Int, one: String, many: String) -> String
```

Choose the singular word only for exactly one; zero, negatives and all other counts use the plural word.

## Printable

```mycel
contract Printable
```

#### toString

```mycel
fn toString() -> String
```

## Equatable

```mycel
contract Equatable
```

## Hashable

```mycel
contract Hashable
```

## Comparable

```mycel
contract Comparable
```

## Numeric

```mycel
contract Numeric
```

## Iterator

```mycel
contract Iterator<T>
```

#### next

```mycel
fn next() -> T?
```

## Iterable

```mycel
contract Iterable<T>
```

#### iter

```mycel
fn iter() -> Iterator<T>
```

## Int

```mycel
extern class Int: Comparable, Equatable, Hashable, Numeric, Printable
```

#### get abs

```mycel
get abs: Int
```

#### get isEven

```mycel
get isEven: Bool
```

#### get isOdd

```mycel
get isOdd: Bool
```

#### get sign

```mycel
get sign: Int
```

#### toFloat

```mycel
fn toFloat() -> Float
```

#### toString

```mycel
fn toString() -> String
```

#### toChar

```mycel
fn toChar() -> Char
```

#### pow

```mycel
fn pow(exp: Int) -> Int
```

#### min

```mycel
fn min(other: Int) -> Int
```

#### max

```mycel
fn max(other: Int) -> Int
```

#### clamp

```mycel
fn clamp(lo: Int, hi: Int) -> Int
```

#### toRadix

```mycel
fn toRadix(radix: Int) -> String
```

#### div

```mycel
fn div(other: Int) -> Int
```

Whole-number division, the same as `//` (prefer `7 // 2`): 7.div(2) == 3.

#### parse

```mycel
shared fn parse(text: String) -> Int?
```

#### get maxValue

```mycel
shared get maxValue: Int
```

#### get minValue

```mycel
shared get minValue: Int
```

## Float

```mycel
extern class Float: Comparable, Equatable, Hashable, Numeric, Printable
```

#### get abs

```mycel
get abs: Float
```

#### get isNaN

```mycel
get isNaN: Bool
```

#### get isFinite

```mycel
get isFinite: Bool
```

#### floor

```mycel
fn floor() -> Int
```

#### ceil

```mycel
fn ceil() -> Int
```

#### round

```mycel
fn round() -> Int
```

#### trunc

```mycel
fn trunc() -> Int
```

#### toInt

```mycel
fn toInt() -> Int
```

#### toString

```mycel
fn toString() -> String
```

#### sqrt

```mycel
fn sqrt() -> Float
```

#### pow

```mycel
fn pow(exp: Float) -> Float
```

#### min

```mycel
fn min(other: Float) -> Float
```

#### max

```mycel
fn max(other: Float) -> Float
```

#### clamp

```mycel
fn clamp(lo: Float, hi: Float) -> Float
```

#### fixed

```mycel
fn fixed(digits: Int) -> String
```

#### parse

```mycel
shared fn parse(text: String) -> Float?
```

#### get infinity

```mycel
shared get infinity: Float
```

#### get nan

```mycel
shared get nan: Float
```

## Bool

```mycel
extern class Bool: Equatable, Hashable, Printable
```

#### toString

```mycel
fn toString() -> String
```

## Char

```mycel
extern class Char: Comparable, Equatable, Hashable, Printable
```

#### get isDigit

```mycel
get isDigit: Bool
```

#### get isLetter

```mycel
get isLetter: Bool
```

#### get isUpper

```mycel
get isUpper: Bool
```

#### get isLower

```mycel
get isLower: Bool
```

#### get isWhitespace

```mycel
get isWhitespace: Bool
```

#### get code

```mycel
get code: Int
```

#### upper

```mycel
fn upper() -> Char
```

#### lower

```mycel
fn lower() -> Char
```

#### toString

```mycel
fn toString() -> String
```

#### fromCode

```mycel
shared fn fromCode(code: Int) -> Char
```

## String

```mycel
extern class String: Comparable, Equatable, Hashable, Printable, Iterable<Char>
```

#### get length

```mycel
get length: Int
```

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### get indices

```mycel
get indices: Range
```

#### upper

```mycel
fn upper() -> String
```

#### lower

```mycel
fn lower() -> String
```

#### trim

```mycel
fn trim() -> String
```

#### trimStart

```mycel
fn trimStart() -> String
```

#### trimEnd

```mycel
fn trimEnd() -> String
```

#### split

```mycel
fn split(sep: String) -> [String]
```

#### lines

```mycel
fn lines() -> [String]
```

#### chars

```mycel
fn chars() -> [Char]
```

#### contains

```mycel
fn contains(part: String) -> Bool
```

#### contains

```mycel
fn contains(part: Char) -> Bool
```

#### startsWith

```mycel
fn startsWith(prefix: String) -> Bool
```

#### endsWith

```mycel
fn endsWith(suffix: String) -> Bool
```

#### replace

```mycel
fn replace(find: String, with: String) -> String
```

#### indexOf

```mycel
fn indexOf(part: String) -> Int?
```

#### repeat

```mycel
fn repeat(n: Int) -> String
```

#### padLeft

```mycel
fn padLeft(width: Int, fill: String = " ") -> String
```

#### padRight

```mycel
fn padRight(width: Int, fill: String = " ") -> String
```

#### reversed

```mycel
fn reversed() -> String
```

#### toInt

```mycel
fn toInt() -> Int?
```

#### toFloat

```mycel
fn toFloat() -> Float?
```

#### toString

```mycel
fn toString() -> String
```

#### substring

```mycel
fn substring(from: Int, to: Int) -> String
```

#### iter

```mycel
fn iter() -> Iterator<Char>
```

#### bytes

```mycel
fn bytes() -> [Int]
```

## InMatch

```mycel
record InMatch<T>
```

The option that matched an `in (... or ...) as name` condition.

#### toString

```mycel
fn toString() -> String
```

## Array

```mycel
extern class Array<T>: Iterable<T>
```

#### init

```mycel
new()
```

#### get length

```mycel
get length: Int
```

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### get indices

```mycel
get indices: Range
```

#### get first

```mycel
get first: T?
```

#### get last

```mycel
get last: T?
```

#### at

```mycel
fn at(index: Int) -> T?
```

The element at index, or nil when out of range (indexing with [i] panics instead).

#### push

```mycel
fn push(item: T)
```

#### pop

```mycel
fn pop() -> T?
```

#### insert

```mycel
fn insert(item: T, at: Int)
```

#### removeAt

```mycel
fn removeAt(index: Int) -> T
```

#### swap

```mycel
fn swap()
```

Swap items i and j in place; with no arguments, flip the whole list (same as reversing it).

#### swap

```mycel
fn swap(i: Int, j: Int)
```

#### clear

```mycel
fn clear()
```

#### append

```mycel
fn append(items: [T])
```

#### map

```mycel
fn map<U>(f: (T) -> U) -> [U]
```

#### flatMap

```mycel
fn flatMap<U>(f: (T) -> [U]) -> [U]
```

#### filter

```mycel
fn filter(f: (T) -> Bool) -> [T]
```

#### reduce

```mycel
fn reduce<U>(initial: U, f: (U, T) -> U) -> U
```

#### forEach

```mycel
fn forEach(f: (T) -> Void)
```

#### any

```mycel
fn any(f: (T) -> Bool) -> Bool
```

#### all

```mycel
fn all(f: (T) -> Bool) -> Bool
```

#### find

```mycel
fn find(f: (T) -> Bool) -> T?
```

#### findIndex

```mycel
fn findIndex(f: (T) -> Bool) -> Int?
```

#### count

```mycel
fn count(f: (T) -> Bool) -> Int
```

#### counts

```mycel
fn counts() -> Map<T, Int>
```

Count occurrences by key in first-seen order. Items use the same primitive key types as maps.

#### groups

```mycel
fn groups(n: Int) -> [[T]]
```

Split into consecutive groups; the last group may be shorter. Size must be at least one.

#### contains

```mycel
fn contains(item: T) -> Bool
```

#### indexOf

```mycel
fn indexOf(item: T) -> Int?
```

#### sorted

```mycel
fn sorted() -> [T]
```

#### sortedBy

```mycel
fn sortedBy<K>(key: (T) -> K) -> [T]
```

#### reversed

```mycel
fn reversed() -> [T]
```

#### join

```mycel
fn join(sep: String = "") -> String
```

#### slice

```mycel
fn slice(from: Int, to: Int) -> [T]
```

#### take

```mycel
fn take(n: Int) -> [T]
```

#### drop

```mycel
fn drop(n: Int) -> [T]
```

#### concat

```mycel
fn concat(other: [T]) -> [T]
```

#### enumerate

```mycel
fn enumerate() -> [(Int, T)]
```

#### zip

```mycel
fn zip<U>(other: [U]) -> [(T, U)]
```

#### unique

```mycel
fn unique() -> [T]
```

#### average

```mycel
fn average() -> Float?
```

Arithmetic mean as Float, or nil when the list is empty. T must be Int or Float.

#### copy

```mycel
fn copy() -> [T]
```

#### iter

```mycel
fn iter() -> Iterator<T>
```

## Map

```mycel
extern class Map<K, V>: Iterable<(K, V)>
```

#### init

```mycel
new()
```

#### get length

```mycel
get length: Int
```

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### get keys

```mycel
get keys: [K]
```

#### get values

```mycel
get values: [V]
```

#### get entries

```mycel
get entries: [(K, V)]
```

#### has

```mycel
fn has(key: K) -> Bool
```

#### contains

```mycel
fn contains(key: K) -> Bool
```

#### get

```mycel
fn get(key: K) -> V?
```

#### get

```mycel
fn get(key: K, default: V) -> V
```

#### getOr

```mycel
fn getOr(key: K, default: V) -> V
```

#### set

```mycel
fn set(key: K, value: V)
```

#### remove

```mycel
fn remove(key: K) -> V?
```

#### clear

```mycel
fn clear()
```

#### copy

```mycel
fn copy() ->
```

#### merge

```mycel
fn merge(other: {K: V}) ->
```

#### iter

```mycel
fn iter() -> Iterator<(K, V)>
```

## Set

```mycel
extern class Set<T>: Iterable<T>
```

#### init

```mycel
new()
```

#### init

```mycel
new(items: [T])
```

#### get length

```mycel
get length: Int
```

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### add

```mycel
fn add(item: T)
```

#### has

```mycel
fn has(item: T) -> Bool
```

#### contains

```mycel
fn contains(item: T) -> Bool
```

#### remove

```mycel
fn remove(item: T) -> Bool
```

#### clear

```mycel
fn clear()
```

#### union

```mycel
fn union(other: Set<T>) -> Set<T>
```

#### intersect

```mycel
fn intersect(other: Set<T>) -> Set<T>
```

#### subtract

```mycel
fn subtract(other: Set<T>) -> Set<T>
```

#### toArray

```mycel
fn toArray() -> [T]
```

#### sorted

```mycel
fn sorted() -> [T]
```

#### iter

```mycel
fn iter() -> Iterator<T>
```

#### &

```mycel
operator &(other: Set<T>) -> Set<T>
```

#### |

```mycel
operator |(other: Set<T>) -> Set<T>
```

#### -

```mycel
operator -(other: Set<T>) -> Set<T>
```

## Range

```mycel
extern class Range: Iterable<Int>
```

#### get lo

```mycel
get lo: Int
```

#### get hi

```mycel
get hi: Int
```

#### get length

```mycel
get length: Int
```

#### get isEmpty

```mycel
get isEmpty: Bool
```

#### get first

```mycel
get first: Int?
```

#### get last

```mycel
get last: Int?
```

#### contains

```mycel
fn contains(n: Int) -> Bool
```

#### toArray

```mycel
fn toArray() -> [Int]
```

#### reversed

```mycel
fn reversed() -> [Int]
```

#### iter

```mycel
fn iter() -> Iterator<Int>
```

#### map

```mycel
fn map<U>(f: (Int) -> U) -> [U]
```

#### filter

```mycel
fn filter(f: (Int) -> Bool) -> [Int]
```

#### reduce

```mycel
fn reduce<U>(initial: U, f: (U, Int) -> U) -> U
```

#### forEach

```mycel
fn forEach(f: (Int) -> Void)
```

#### any

```mycel
fn any(f: (Int) -> Bool) -> Bool
```

#### all

```mycel
fn all(f: (Int) -> Bool) -> Bool
```

#### count

```mycel
fn count(f: (Int) -> Bool) -> Int
```

#### sum

```mycel
fn sum() -> Int
```

#### step

```mycel
fn step(by: Int) -> [Int]
```

## Gen

```mycel
extern class Gen<T>: Iterator<T>, Iterable<T>
```

#### next

```mycel
fn next() -> T?
```

#### toArray

```mycel
fn toArray() -> [T]
```

#### iter

```mycel
fn iter() -> Iterator<T>
```

## Task

```mycel
extern class Task<T>
```

## Error

```mycel
class Error: Printable
```

#### init

```mycel
new(message: String)
```

#### toString

```mycel
fn toString() -> String
```

## IoError

```mycel
class IoError: Error
```

## ParseError

```mycel
class ParseError: Error
```

## CapabilityError

```mycel
class CapabilityError: Error
```

## NetError

```mycel
class NetError: Error
```

## SqlError

```mycel
class SqlError: Error
```

## TimeoutError

```mycel
class TimeoutError: Error
```

## ForeignError

```mycel
class ForeignError: Error
```

An exception raised inside a Python or npm package (message: "ValueError: ..." — the last line of the traceback).

## Piece

```mycel
enum Piece { Int(Int), Float(Float), Number(Float), Word(String), Operator(String), Bool(Bool) }
```

What `text.extract(kind1, kind2)` gives back when more than one kind is asked for, in the order they appear:
"12 + 3*4".extract(Number, Operator) is [Piece.Number(12.0), Piece.Operator("+"), Piece.Number(3.0), Piece.Operator("*"), Piece.Number(4.0)].

## Result

```mycel
enum Result { Ok(T), Err(E) }
```

#### get isOk

```mycel
get isOk: Bool
```

#### get isErr

```mycel
get isErr: Bool
```

#### unwrap

```mycel
fn unwrap() -> T
```

#### unwrapOr

```mycel
fn unwrapOr(fallback: T) -> T
```

#### ok

```mycel
fn ok() -> T?
```

#### err

```mycel
fn err() -> E?
```

#### get value

```mycel
get value: T?
```

#### get error

```mycel
get error: E?
```

#### map

```mycel
fn map<U>(f: (T) -> U) -> Result<U, E>
```

#### mapErr

```mycel
fn mapErr<F>(f: (E) -> F) -> Result<T, F>
```

#### andThen

```mycel
fn andThen<U>(f: (T) -> Result<U, E>) -> Result<U, E>
```

## sum

```mycel
fn sum(values: [Int]) -> Int
```

## sum

```mycel
fn sum(values: [Float]) -> Float
```

## sum

```mycel
fn sum(values: Range) -> Int
```

## max

```mycel
fn max(values: [Int]) -> Int
```

## max

```mycel
fn max(values: [Float]) -> Float
```

## min

```mycel
fn min(values: [Int]) -> Int
```

## min

```mycel
fn min(values: [Float]) -> Float
```

## max

```mycel
fn max(a: Int, b: Int) -> Int
```

## max

```mycel
fn max(a: Float, b: Float) -> Float
```

## min

```mycel
fn min(a: Int, b: Int) -> Int
```

## min

```mycel
fn min(a: Float, b: Float) -> Float
```
