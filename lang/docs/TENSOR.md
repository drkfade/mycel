Install [tensor 0.2.0](/mycel/packages/tensor-0.2.0.tar.gz) with `ply install tensor@0.2.0 --yes`.
It provides multidimensional arrays, reverse-mode autograd, optimizers and seeded random numbers.

On macOS (Apple silicon and Intel), Ply records the SHA-256 of the verified official download. The package checks the installed manifest and matching binary before loading Accelerate. Linux, Windows, source checkouts and custom-index installs use JavaScript. Older Ply releases also use JavaScript until you reinstall with a version that records official download verification. Run `tensor.backend()` to see `"accelerate"` or `"js"`, or set `MYCEL_TENSOR_BACKEND=js` before running to force JavaScript.

The default dtype is `"f64"`. Use `tensor.zeros([2, 3], "f32")` or `t.astype("f32")` for float32. Accelerate uses single-precision GEMM when both operands are float32. Float64 and float32 tensors mixed in the same operation normally produce float64.

| Area | Functions |
| --- | --- |
| Make | `zeros(shape)`, `zeros(shape, dtype)`, `ones(shape)`, `full(shape, value)`, `arange(n)`, `scalar(x)`, `array(values)`, `table(rows)`, `fromList(values, shape)`, `randn(shape)`, `randnStd(shape, std)`, `rand(shape)`, `causalMask(n)` |
| Random | `seed(n)`, `random()`, `sample(probs)`, `sampleList(probs)` |
| Shape and dtype | `t.shape`, `t.ndim`, `t.size`, `t.dtype`, `astype(dtype)`, `reshape(shape)`, `transpose()`, `permute(axes)`, `rows(start, end)`, `indexSelect(ids)`, `item()`, `toList()` |
| Maths | `+ - * /` (broadcasting, a tensor or a Float on the right), `matmul(b)`, `sum()`, `mean()`, `max()` (all values or along an axis), `argmax()`, `exp()`, `log()`, `sqrt()`, `tanh()`, `sigmoid()`, `relu()`, `gelu()`, `pow(p)`, `softmax()`, `logSoftmax()`, `crossEntropy(targets)`, `layerNorm(gamma, beta)` |
| Learn | `requireGrad()`, `backward()`, `grad`, `zeroGrad()`, `detach()`, `sgd(params, lr)`, `sgdMomentum(params, lr, m)`, `adam(params, lr)`, `opt.step()`, `opt.zeroGrad()`, `clipGradNorm(params, max)` |
| Files | `save(path, params)` and `load(path, params)` return a `Result` |

Plain runs and opev enable tensor maths by default. `--files=false` blocks saving and loading. `--files=read` disables writes. The native helper can also be refused in a narrowed run. An isv needs the named native package grant.

```mycel
import tensor

fn main() {
  let x = tensor.scalar(1.0).requireGrad()
  let y = (x * 3.0 + 2.0).pow(2.0)
  y.backward()
  print(f"y = {y.item()}  dy/dx = {x.grad.item()}")
  print(tensor.backend())
}
```
