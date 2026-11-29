# Mycel 0.2.2-alpha

## New since 0.2.1

- Download standalone Mycel for Linux x64 and arm64. The installer chooses the right build and verifies its SHA-256. macOS on Apple Silicon and Windows x64 downloads are also available.
- Choose an `isv` for OS-enforced isolation on macOS or on Linux with bubblewrap and working user namespaces. Use an `opev` for a separate package store and cache with the same access as a plain run. Third-party package installs ask for consent. Misspelled run switches stop the program and show a correction when Mycel recognizes the intended switch.
- `round(number, digits)` rounds to a chosen number of decimal places. Negative digits round to tens, hundreds and so on. Numbers written in scientific notation round correctly.
- The switching guides now have interactive exercises. AI lesson 16 trains a larger language model from scratch and includes datasets and measured results so you can repeat the run.
- `tensor` 0.2.0 speeds up matrix operations on supported Macs with Apple's Accelerate library. Ply verifies the official package and tensor checks the native library before loading it. Linux and Windows use the JavaScript backend.
- The file translator has been retired. Mycel still calls Python, npm and Java packages directly through its bridges.

See the [download page](https://ol1x.xyz/mycel/download/) for installers, system requirements and checksums.
