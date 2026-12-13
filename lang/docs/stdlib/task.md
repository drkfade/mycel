# task

## sleep

```mycel
public extern async fn sleep(ms: Int)
```

## all

```mycel
public extern async fn all<T>(tasks: [Task<T>]) -> [T]
```

## race

```mycel
public extern async fn race<T>(tasks: [Task<T>]) -> T
```

The first task to finish. To wait on channels, use `select`: racing `recv()` calls loses a value.

## timeout

```mycel
public extern async fn timeout<T>(ms: Int, task: Task<T>) -> Result<T, Error>
```

## select

```mycel
public extern async fn select<T>(channels: [Channel<T>]) -> (Int, T?)
```

Wait on several channels at once (Go's select): gives (which, value) for the first channel with a value; the value is
nil when that channel is closed. The other channels keep their values (race over recv() calls would lose one).

## select

```mycel
public extern async fn select<T>(channels: [Channel<T>], timeout: Int) -> (Int, T?)?
```

The same, or nil when nothing arrives within `timeout` milliseconds.

## Channel

```mycel
public extern class Channel<T>
```

An unbounded multi-producer queue. `recv` waits for a value and gives nil once the channel is closed and drained.

#### init

```mycel
new()
```

#### get length

```mycel
get length: Int
```

#### get isClosed

```mycel
get isClosed: Bool
```

#### send

```mycel
fn send(value: T)
```

#### close

```mycel
fn close()
```

#### recv

```mycel
async fn recv() -> T?
```
