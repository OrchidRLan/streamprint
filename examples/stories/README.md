# One model stream, two DOM update policies

How much longer does text wait when an app writes once per animation frame? A tiny pretrained model generated **256 text deltas** on a local CPU. Chromium delivered the same deltas to two output elements in one tab. One received a DOM write per delta. The other accumulated text until the next `requestAnimationFrame` callback.

| Recorded policy | DOM writes | First write | Last write | p95 wait | Longest wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Immediate](immediate.json) | 256 | 2 ms | 92 ms | 0 ms | 0 ms |
| [Once per frame](frame.json) | 6 | 14 ms | 97 ms | 15 ms | 18 ms |

Both outputs contained the same 565 Unicode code points. On the left, each straight line connects receipt and write in the same millisecond. On the right, six fans show which arrivals were grouped together. The longest queue held 116 code points.

<p align="center">
  <a href="immediate-paper.png"><img width="48%" src="immediate-paper.png" alt="Per delta. Straight lines connect receipts and immediate writes, with zero milliseconds of measured wait."/></a>
  <a href="frame.svg"><img width="48%" src="frame.svg" alt="Per frame. Curves connect 128 sampled arrivals to six browser writes. The p95 wait was 15 milliseconds."/></a>
</p>

[Per delta · Paper PNG](immediate-paper.png) · [Per frame · Night SVG](frame.svg). Each print ends at its final write. Use the viewer below to compare the policies on a shared clock.

## Inspect the 50 ms mark

In the [offline viewer](../../README.md#try-it-offline), choose **CPU model** from the **HTTP pair** menu. It opens at 50 ms. Switch between **Per frame** and **Per delta**. Both share a 97 ms axis, even though the immediate writes finished at 92 ms. Switching pauses playback and keeps the cursor in place. Press **Resume** to play at 0.05× speed or change **Speed**. The measured timestamps stay unchanged.

At 50 ms both elements had received 147 chunks containing 358 code points. The immediate element had committed all of them. The other had written 332 code points in three batches, leaving 26 in the queue.

To verify the same instant from the repository root, use Node.js 22 or newer. The checked-in recordings need no extra dependencies.

```sh
node report.js examples/stories/immediate.json --at-ms 50
node report.js examples/stories/frame.json --at-ms 50
```

## Does the result repeat?

We ran a separate series of 12 consecutive requests. **The text arrived sooner in later trials, but more of it waited for a frame at once.** In trial 1, the last piece arrived at 93 ms and the queue peaked at 116 code points. In trial 5, the last piece arrived at 61 ms and the queue peaked at 198. Both trials had a p95 wait of 15 ms. When investigating a stream, check the queue size alongside the wait time.

![Twelve per-frame queues on one time scale. The first two trials needed six DOM writes and the next ten needed four. Peak queues ranged from 116 to 198 code points.](trials.svg)

The blue triangle marks the last receipt. Each orange dot marks a DOM write. All rows use the same height scale. The table gives the minimum, median and maximum **across trials**. Each trial has its own p95 over 565 code points.

| Policy | Writes | p95 wait (ms) | Longest wait (ms) | Peak queue (code points) |
| --- | ---: | ---: | ---: | ---: |
| Per delta | 256 / 256 / 256 | 0 / 0 / 0 | 0 / 0 / 1 | 0 / 0 / 2 |
| Per frame | 4 / 4 / 6 | 14 / 15 / 16 | 17 / 18 / 18 | 116 / 193 / 198 |

Every trial used a fresh page, decoder cache and loopback server in the same Node and Chromium processes. Both DOM outputs matched the reference in all 12 trials. We retained the first trial and every subsequent trial in order. Runtime warm-up and scheduling may affect delivery. This series cannot isolate their effects.

### Compare the trials in the viewer

In the [offline viewer](../../README.md#try-it-offline), select **CPU trials**. The clock opens at 14 ms. Click a miniature or use the arrow keys with a trial focused. Switching pauses replay and preserves the clock, speed and write policy.

![Trial 5 at 14 ms. All 198 received code points are still waiting for the first frame. The twelve small plots show frame queues on a shared scale.](explorer.png)

| Per-frame queue | At 13 ms | At 14 ms | At 15 ms | First DOM write |
| --- | ---: | ---: | ---: | ---: |
| Trial 01 | 116 | 0 | 0 | 14 ms |
| Trial 05 | 186 | 198 | 0 | 15 ms |

Trial 01 wrote its first 118 code points at 14 ms. Trial 05 waited one more millisecond for its first write. Switch to **Per delta** to see the same trial’s immediate writes. The miniatures always show per-frame queues. The large chart follows your selected policy. Every backlog plot uses the same 98 ms clock and 198 code point scale.

**Save pair** exports the selected policy’s original timing data. Past that policy’s final write, **Save report** uses its last recorded instant. All runs produced the same ordered sequence of pieces. Arrival times differ between trials and match exactly across policies within a trial.

### Recompute from the recordings

The [24 timing records](trials.ndjson) are standard pairs, one JSON object per line. Each trial occupies two lines, per delta followed by per frame. Node.js 22 or newer can reproduce the table and chart without model files, a browser or an npm install.

```sh
node tools/stories/summary.js examples/stories/trials.ndjson
node tools/stories/summary.js examples/stories/trials.ndjson --json
mkdir -p .local
node tools/stories/summary.js examples/stories/trials.ndjson --svg > .local/trials.svg
```

To check the exported trial 05 frame recording independently, extract its original row on macOS or Linux.

```sh
sed -n '10p' examples/stories/trials.ndjson > .local/trial-5.json
node report.js .local/trial-5.json --at-ms 14
```

## Trace one response from the server

In a [separate run with server instrumentation](aligned), the browser received code points 311 and 312 in the same millisecond. One went into the third frame batch. The other waited 18 ms for the fourth. In **Compare clocks**, select **CPU frame** and switch to **CPU delta** to keep the same position and compare both policies.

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
node --test test/stories.test.js test/stories-trials.test.js
node tools/stories/run.js
node tools/stories/run.js --repeat 12
```

Each invocation creates a fresh `.local/stories/run-*` directory. A single trial saves `server-writes.json` plus a JSON pair and SVG for each DOM policy. For 2–30 trials, `server-writes.ndjson` has one server trace per trial and `trials.ndjson` has two browser pairs per trial in the same order. The runner also saves per-trial statistics and ranges in `summary.json`, and a chart in `trials.svg`. Earlier recordings without server traces still work with the summary tool.

Add `--check` to verify without saving. The ordinary test suite checks the published traces, regenerates the figures and skips live decoding when model data is absent.

## What was measured

- **Generation.** The [JavaScript decoder](../../tools/stories/model.js) implements the fixed 260K model in the [legacy llama2.c format](https://github.com/karpathy/llama2.c/blob/master/export.py). It starts at the beginning-of-sequence token, uses greedy decoding and shares key/value projections between pairs of attention heads. The fixed run needs no input text. Each of its 256 steps yielded a nonempty text piece. Other tokenizers can behave differently.
- **Delivery.** The [runner](../../tools/stories/run.js) loads the checkpoint before starting the clock, then sends one SSE event per generated piece on a loopback HTTP connection. It yields to the Node event loop between writes with no timer or simulated stall. Chromium timestamps each parsed text callback once for both recorders. In this recording, 256 receipts fell into 89 distinct milliseconds.
- **Verification.** Both DOM strings must match one another and the UTF-8 digest of the [author’s greedy output](https://huggingface.co/karpathy/tinyllamas/blob/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K/readme.md), excluding the final newline. Only timings and lengths leave the browser as recording data.
- **Limits.** The original recording and the separate 12-trial series used macOS arm64, Node 26.10.0 and headless Chromium 153.0.8010.12. Both renderers share a tab and main thread. Their combined work can affect delivery. Millisecond rounding can hide short delays, and a DOM mutation can precede screen paint. The reduction in writes does not establish a CPU speedup. Frame cadence, scheduling and the model all affect the result.
