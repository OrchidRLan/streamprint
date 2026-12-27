# Streamprint

**Two answers finish 4 ms apart. One stops for a full second.**

Replay text arrivals side by side, scrub to a pause and export a print for a bug report. The viewer runs directly from disk. The optional Node.js probe saves timing and text lengths without saving the prompt, response text, endpoint or API key.

![A steady blue stream and an orange stream with a one-second pause](examples/preview.png)

## Try it offline

Download and unzip this repository, then open **index.html**. Press Replay. Watch the orange row at about 1.0 s. It goes quiet, then many chunks land together near 2.1 s. Both rows share a millisecond axis. Choose **Jump to gap** to pause at the start of the longest gap, then **Resume** to watch it unfold. The counters include all arrivals at the current millisecond, even if strokes overlap. Stroke heights scale with the square root of Unicode code points and are capped for legibility. When there are more chunks than horizontal pixels, the viewer keeps the largest chunk per pixel column. Metrics and SVG exports use every arrival.

The included recordings come from two local HTTP fixtures, one sending SSE and one sending NDJSON. Both schedule 120 chunks with 603 code points. B deliberately holds 42 chunks. This illustrates buffering, not a performance comparison between protocols or models.

## Capture your own stream

Use Node.js 22 or later. No npm packages are required. With Ollama already serving a model locally, substitute its installed name below.

```sh
mkdir -p .local
node probe.js http://127.0.0.1:11434/api/chat llama3.2 > .local/a.json
node probe.js http://127.0.0.1:11434/api/chat llama3.2 > .local/b.json
```

Import the files into A and B. For OpenAI-compatible Chat Completions use the full endpoint ending in `/v1/chat/completions` and its model ID. Remote endpoints require HTTPS. Only set `STREAMPRINT_KEY` for a trusted remote host. It receives that bearer token and your prompt. Requests may incur provider charges. Set `STREAMPRINT_PROMPT` to override the default rain prompt. Redirects are disabled.

## What the clock measures

```json
{"version":1,"events":[[220,3],[251,1],[1010,4]]}
```

Each pair contains milliseconds since the request began and the number of Unicode code points in a nonempty visible text delta. The example waits 220 ms for text, then has a maximum gap of 759 ms. One chunk has no measurable gap. Simultaneous events are valid. The viewer accepts files up to 2 MB and 50,000 events.

The probe observes complete events at the client. It excludes thinking, tool calls and the wait after the last text. It cannot isolate model compute, network buffering, or browser painting. Chunks are not tokens. Timing and lengths can still reveal patterns. Review traces before sharing.

The SSE reader expects choice zero text deltas and a final [DONE]. The NDJSON reader expects Ollama content and a done marker. Incomplete streams fail. Compatibility here is tested against fixtures.

## Reproduce

```sh
node --test
node demo.js --check
node demo.js
```

The last command replaces the demo pair with a fresh loopback recording. OS scheduling affects exact timings.

### Stress-test replay

The optional [browser benchmark](tools/replay-bench.cjs) needs Playwright and Chromium. With those available, run `node tools/replay-bench.cjs` (set `CHROMIUM_PATH` to use a custom executable). It imports two synthetic 50,000-event traces, warms up for five frames, then scrubs for 60 frames. It reports the input handler time and the interval between animation frame callbacks. Compare the same browser, machine and display settings across revisions. Handler time alone misses SVG rasterization costs.

## Motivation

[Vercel AI SDK issue 10926](https://github.com/vercel/ai/issues/10926) describes a resolved case of incremental network delivery appearing all at once in a UI. This experiment measures the client side of a stream so you can compare it with what a user sees. See also [Ollama streaming](https://github.com/ollama/ollama/blob/main/docs/capabilities/streaming.mdx) and [Ollama benchmark definitions](https://github.com/ollama/ollama/blob/main/cmd/bench/README.md).
