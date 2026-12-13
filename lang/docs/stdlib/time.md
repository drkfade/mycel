# time

## nowMs

```mycel
public extern fn nowMs() -> Int
```

Milliseconds since 1970-01-01 UTC.

## now

```mycel
public fn now() -> Float
```

Seconds since 1970-01-01 UTC, with fractions.

## monotonicMs

```mycel
public extern fn monotonicMs() -> Float
```

A monotonic clock in milliseconds, for measuring durations.

## iso

```mycel
public extern fn iso(ms: Int) -> String
```

ISO-8601 UTC text for a timestamp in milliseconds, e.g. 2026-11-01T12:00:00.000Z.

## parseIso

```mycel
public extern fn parseIso(text: String) -> Int?
```

## Parts

```mycel
public record Parts
```

year, month (1-12), day, hour, minute, second, weekday (0 = Sunday) in UTC.

## parts

```mycel
public extern fn parts(ms: Int) -> Parts
```

## today

```mycel
public fn today() -> String
```

Current UTC date as "YYYY-MM-DD", like Python's date.today().

## sleep

```mycel
public async fn sleep(seconds: Float)
```

Pause execution for the given seconds, like Python's time.sleep().

## sleep

```mycel
public async fn sleep(seconds: Int)
```

## Duration

```mycel
public record Duration: Comparable, Equatable
```

A duration of time, like Python's datetime.timedelta.

#### toSeconds

```mycel
fn toSeconds() -> Float
```

#### toMs

```mycel
fn toMs() -> Int
```

#### toMinutes

```mycel
fn toMinutes() -> Float
```

#### toHours

```mycel
fn toHours() -> Float
```

#### toDays

```mycel
fn toDays() -> Float
```

#### +

```mycel
operator +(other: Duration) -> Duration
```

#### -

```mycel
operator -(other: Duration) -> Duration
```

#### <

```mycel
operator <(other: Duration) -> Bool => self.ms < other.ms
```

#### ==

```mycel
operator ==(other: Duration) -> Bool
```

#### *

```mycel
operator *(factor: Int) -> Duration
```

#### *

```mycel
operator *(factor: Float) -> Duration
```

#### /

```mycel
operator /(factor: Int) -> Duration
```

#### /

```mycel
operator /(factor: Float) -> Duration
```

#### /

```mycel
operator /(other: Duration) -> Float
```

## parse

```mycel
public fn parse(text: String) -> Int?
```

## milliseconds

```mycel
public fn milliseconds(n: Int) -> Duration
```

## seconds

```mycel
public fn seconds(n: Float) -> Duration
```

## seconds

```mycel
public fn seconds(n: Int) -> Duration
```

## minutes

```mycel
public fn minutes(n: Float) -> Duration
```

## minutes

```mycel
public fn minutes(n: Int) -> Duration
```

## hours

```mycel
public fn hours(n: Float) -> Duration
```

## hours

```mycel
public fn hours(n: Int) -> Duration
```

## days

```mycel
public fn days(n: Float) -> Duration
```

## days

```mycel
public fn days(n: Int) -> Duration
```

## format

```mycel
public fn format(ms: Int, formatStr: String) -> String
```

Format a millisecond timestamp using Python-style format tokens: %Y, %m, %d, %H, %M, %S, %F, %T.

## format

```mycel
public fn format(formatStr: String = "%Y-%m-%d %H:%M:%S") -> String
```

Format the current time with the given format string (defaults to "%Y-%m-%d %H:%M:%S").
