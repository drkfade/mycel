# lang/ai — Mycel day-1 AI support pack

| file | what | proof |
|---|---|---|
| `prompt_pack.md` | 5 short worked examples (few-shot) + the rules that differ from Python/JS | `check-ai-pack.mjs` runs each with `bin/mycel` (`check` clean, `run` output equals the shown output) |
| `mycel.gbnf` | GBNF grammar of current syntax for grammar-constrained decoding (llama.cpp `--grammar-file`, any GBNF engine) | `check-ai-pack.mjs`: accepts every warning-free sample the real parser accepts, rejects 7 known-bad snippets, 0 false accepts on ~390 mutants |
| `gbnf.mjs` | tiny GBNF reader + Earley recognizer (stdlib) used by the checks, so no llama.cpp/model is needed | same |
| `mcp/server.mjs` | read-only MCP docs server over stdio: `search_docs`, `get_page`, `list_examples` | `check-ai-pack.mjs` speaks the protocol to it |
| `measure-proxy.mjs` | API-free proxies (copy-quality of pack vs docs blocks; habit mutants the grammar removes) | prints tables, no model |
| `make_ai_learn.mjs` | generator: `site/public/mycel/ai-learn/mycel-for-ai.md`, `mycel-for-ai-short.md` (the pasteable system prompt) and `index.html`. Every example runs and must give `mycel check` with no warnings before it is written | run it; never hand-edit the outputs |
| `make_datasets.mjs` | generator: `site/public/mycel/fine-tune/data/*.jsonl`, the data card and the fine-tune page. Reads `instruct_tasks.mjs`, `instruct_tasks_2.mjs`, `translate_tasks.mjs` and the habit table in `lang/src/habits.ts` | run it; takes a few minutes (one `mycel` run per row) |
| `check_rows.mjs` | checks every Mycel program in the fine-tuning rows with `mycel check --json`: an assistant program must have no errors and no warnings; a broken sample in a user turn must show a diagnostic. Exit 1 on any miss | `node lang/ai/check_rows.mjs` |

Run: `cd lang && npm run build && node ai/check-ai-pack.mjs` (and `node ai/measure-proxy.mjs`). Datasets: `node lang/ai/check_rows.mjs` after `node lang/ai/make_datasets.mjs`.

Use the MCP server: add `{"command":"node","args":["<repo>/lang/ai/mcp/server.mjs"]}` as a stdio server in the client's MCP config.
It reads files under `lang/` only, serves ids from its own index (no paths), imports no network/child-process module.

Grammar limits (GBNF has no negative lookahead): it recognizes structure, not precedence or types, and old words
(`match`, `None`, `break`) still lex as plain names — the compiler warns (W02xx) and `mycel fmt --fix` rewrites them.
The grammar rejects the structural habits (`def`, `elif`, `:` blocks, `print x`, C-style `for`, `function`, `'text'`).
The site copies (`site/public/mycel/ai-learn/prompt-pack.md`, `mycel.gbnf`) are byte copies: edit here, then `cp` (see site/UPDATING.md row 12).
