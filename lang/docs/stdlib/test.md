# test

## assertEq

```mycel
public extern fn assertEq(actual: Any, expected: Any, message: String = "")
```

## assertNe

```mycel
public extern fn assertNe(actual: Any, unexpected: Any, message: String = "")
```

## assert

```mycel
public fn assert(condition: Bool, message: String = "assertion failed")
```

## assertTrue

```mycel
public fn assertTrue(condition: Bool, message: String = "expected true")
```

## assertFalse

```mycel
public fn assertFalse(condition: Bool, message: String = "expected false")
```

## fail

```mycel
public fn fail(message: String) -> Never
```
