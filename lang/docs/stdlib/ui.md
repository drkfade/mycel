# ui

## newId

```mycel
extern fn newId() -> String
```

## mountWindow

```mycel
extern fn mountWindow(win: Window)
```

## notifyUpdate

```mycel
extern fn notifyUpdate(id: String, prop: String, value: String)
```

## notifyChildren

```mycel
extern fn notifyChildren(id: String, children: [Element])
```

## closeWindow

```mycel
extern fn closeWindow(id: String)
```

## registerHandler

```mycel
extern fn registerHandler(id: String, event: String, handler: Any)
```

## Element

```mycel
public class Element
```

#### setText

```mycel
fn setText(newText: String)
```

#### value

```mycel
fn value() -> String
```

#### setValue

```mycel
fn setValue(newValue: String)
```

#### setItems

```mycel
fn setItems(items: [Element])
```

#### append

```mycel
fn append(child: Element)
```

#### removeAt

```mycel
fn removeAt(index: Int)
```

## Window

```mycel
public class Window
```

#### setContent

```mycel
fn setContent(content: Element)
```

#### setTitle

```mycel
fn setTitle(newTitle: String)
```

#### show

```mycel
fn show()
```

#### close

```mycel
fn close()
```

## text

```mycel
public fn text(content: String = "") -> Element
```

## button

```mycel
public fn button(label: String, onClick: (() -> Void)? = nil) -> Element
```

## input

```mycel
public fn input(value: String = "", placeholder: String = "", onInput: ((String) -> Void)? = nil, onChange: ((String) -> Void)? = nil) -> Element
```

## image

```mycel
public fn image(src: String, alt: String = "") -> Element
```

## list

```mycel
public fn list(children: [Element] = []) -> Element
```

## row

```mycel
public fn row(children: [Element] = []) -> Element
```

## column

```mycel
public fn column(children: [Element] = []) -> Element
```

## window

```mycel
public fn window(title: String, children: [Element]) -> Window
```

## window

```mycel
public fn window(title: String, content: Element) -> Window
```

## window

```mycel
public fn window(title: String) -> Window
```
