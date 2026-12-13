# http

## Response

```mycel
public record Response
```

#### get ok

```mycel
get ok: Bool
```

#### json

```mycel
fn json() -> Result<json.Json, Error>
```

## Request

```mycel
public record Request
```

#### json

```mycel
fn json() -> Result<json.Json, Error>
```

## text

```mycel
public fn text(body: String, status: Int = 200) -> Response
```

## jsonResponse

```mycel
public fn jsonResponse(value: json.Json, status: Int = 200) -> Response
```

## get

```mycel
public extern async fn get(url: String, headers: {String: String} = {}) -> Result<Response, Error>
```

## post

```mycel
public extern async fn post(url: String, body: String, headers: {String: String} = {}) -> Result<Response, Error>
```

## request

```mycel
public extern async fn request(method: String, url: String, body: String = "", headers: {String: String} = {}) -> Result<Response, Error>
```

## Server

```mycel
public extern class Server
```

#### get port

```mycel
get port: Int
```

#### stop

```mycel
fn stop()
```

## serve

```mycel
public extern async fn serve(port: Int, handler: (Request) -> Response) -> Result<Server, Error>
```

Start a server on 127.0.0.1:port (0 picks a free port; read it from `server.port`).

## serveAsync

```mycel
public extern async fn serveAsync(port: Int, handler: (Request) -> Task<Response>) -> Result<Server, Error>
```
