# crypto

## sha256

```mycel
public extern fn sha256(text: String) -> String
```

## sha1

```mycel
public extern fn sha1(text: String) -> String
```

## hmacSha256

```mycel
public extern fn hmacSha256(key: String, text: String) -> String
```

## randomHex

```mycel
public extern fn randomHex(n: Int) -> String
```

n random bytes as hex, from the operating system's CSPRNG.

## uuid

```mycel
public extern fn uuid() -> String
```

## base64Encode

```mycel
public extern fn base64Encode(text: String) -> String
```

## base64Decode

```mycel
public extern fn base64Decode(text: String) -> Result<String, Error>
```

## hexEncode

```mycel
public extern fn hexEncode(text: String) -> String
```
