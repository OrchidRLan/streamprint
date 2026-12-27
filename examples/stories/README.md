# One model stream, two DOM update policies

How much longer does text wait when an app writes once per animation frame? A tiny pretrained model generated **256 text deltas** on a local CPU. Chromium delivered the same deltas to two output elements in one tab. One received a DOM write per delta. The other accumulated text until the next `requestAnimationFrame` callback.

| Recorded policy | DOM writes | First write | Last write | p95 wait | Longest wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Immediate](immediate.json) | 256 | 2 ms | 92 ms | 0 ms | 0 ms |
| [Once per frame](frame.json) | 6 | 14 ms | 97 ms | 15 ms | 18 ms |

Both outputs contained the same 565 Unicode code points. The six fans show which arrivals were grouped together. The longest queue held 116 code points.

<p align="center">
  <a href="frame.svg"><img width="480" src="frame.svg" alt="Six groups of text connect 128 sampled arrivals to six browser writes. The p95 wait was 15 milliseconds."/></a>
</p>

## Inspect the 50 ms mark

In the [offline viewer](../../README.md#try-it-offline), choose **CPU model** from the **HTTP pair** menu. It opens at 50 ms. Switch between **Per frame** and **Per delta**. Both share a 97 ms axis, even though the immediate writes finished at 92 ms. Switching pauses playback and keeps the cursor in place. Press **Resume** to play at 0.05× speed or change **Speed**. The measured timestamps stay unchanged.

At 50 ms both elements had received 147 chunks containing 358 code points. The immediate element had committed all of them. The other had written 332 code points in three batches, leaving 26 in the queue.

To verify the same instant from the repository root, use Node.js 22 or newer. The checked-in recordings need no extra dependencies.

```sh
node report.js examples/stories/immediate.json --at-ms 50
node report.js examples/stories/frame.json --at-ms 50
```

## Reproduce with a real CPU model

The lab uses [Andrej Karpathy’s stories260K checkpoint and 512-piece vocabulary](https://huggingface.co/karpathy/tinyllamas/tree/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K), trained on [TinyStories](https://huggingface.co/datasets/roneneldan/TinyStories). The [model repository](https://huggingface.co/karpathy/tinyllamas) lists the MIT license. Weights and tokenizer data stay outside Git.

Run these setup commands from the repo root on a little-endian machine. Setup needs network access for Playwright, Chromium and the model files. No API key, external inference service, GPU or Python package is needed.

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/stories/get-model.js
```

The [downloader](../../tools/stories/get-model.js) fetches two binary data files totaling 1,062,767 bytes into `.local/stories/`. Their sizes and SHA-256 digests are checked against a pinned revision before writing and again before decoding. An existing mismatched file fails verification. The loader never executes downloaded model code.

Once set up, these commands work offline.

```sh
node --test test/stories.test.js
node tools/stories/run.js
```

The experiment writes two JSON files and two SVGs to a fresh `.local/stories/run-*` directory. Use `node tools/stories/run.js --check` to verify the output without saving. The ordinary test suite checks the published traces, regenerates the print and skips live decoding when model data is absent.

## What was measured

- **Generation.** The [JavaScript decoder](../../tools/stories/model.js) implements the fixed 260K model in the [legacy llama2.c format](https://github.com/karpathy/llama2.c/blob/master/export.py). It starts at the beginning-of-sequence token, uses greedy decoding and shares key/value projections between pairs of attention heads. The fixed run needs no input text. Each of its 256 steps yielded a nonempty text piece. Other tokenizers can behave differently.
- **Delivery.** The [runner](../../tools/stories/run.js) loads the checkpoint before starting the clock, then sends one SSE event per generated piece on a loopback HTTP connection. It yields to the Node event loop between writes with no timer or simulated stall. Chromium timestamps each parsed text callback once for both recorders. In this recording, 256 receipts fell into 89 distinct milliseconds.
- **Verification.** Both DOM strings must match one another and the UTF-8 digest of the [author’s greedy output](https://huggingface.co/karpathy/tinyllamas/blob/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K/readme.md), excluding the final newline. Only timings and lengths leave the browser as recording data.
- **Limits.** One run on macOS arm64, Node 26.10.0 and headless Chromium 153.0.8010.12. Both renderers share a tab and main thread. Their combined work can affect delivery. Millisecond rounding can hide short delays, and a DOM mutation can precede screen paint. The reduction in writes does not establish a CPU speedup. Frame cadence, scheduling and the model all affect the result.
