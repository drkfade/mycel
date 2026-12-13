# math

## PI

```mycel
public let PI = 3.141592653589793
```

## E

```mycel
public let E = 2.718281828459045
```

## sin

```mycel
public extern fn sin(x: Float) -> Float
```

## cos

```mycel
public extern fn cos(x: Float) -> Float
```

## tan

```mycel
public extern fn tan(x: Float) -> Float
```

## asin

```mycel
public extern fn asin(x: Float) -> Float
```

## acos

```mycel
public extern fn acos(x: Float) -> Float
```

## atan

```mycel
public extern fn atan(x: Float) -> Float
```

## atan2

```mycel
public extern fn atan2(y: Float, x: Float) -> Float
```

## exp

```mycel
public extern fn exp(x: Float) -> Float
```

## log

```mycel
public extern fn log(x: Float) -> Float
```

## log2

```mycel
public extern fn log2(x: Float) -> Float
```

## log10

```mycel
public extern fn log10(x: Float) -> Float
```

## sqrt

```mycel
public extern fn sqrt(x: Float) -> Float
```

## pow

```mycel
public extern fn pow(x: Float, y: Float) -> Float
```

## random

```mycel
public extern fn random() -> Float
```

A uniformly random Float in [0, 1). Not for cryptography (see crypto).

## randomInt

```mycel
public extern fn randomInt(lo: Int, hi: Int) -> Int
```

A random Int in [lo, hi).

## hypot

```mycel
public fn hypot(a: Float, b: Float) -> Float
```

## gcd

```mycel
public fn gcd(a: Int, b: Int) -> Int
```

## lcm

```mycel
public fn lcm(a: Int, b: Int) -> Int
```

## clamp

```mycel
public fn clamp(val: Int, lo: Int, hi: Int) -> Int
```

## clamp

```mycel
public fn clamp(val: Float, lo: Float, hi: Float) -> Float
```

## radians

```mycel
public fn radians(degrees: Float) -> Float
```

## degrees

```mycel
public fn degrees(radians: Float) -> Float
```
