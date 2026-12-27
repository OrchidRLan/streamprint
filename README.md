# Streamprint

**The longest gap between arrivals was 35 ms. The browser went 846 ms between DOM updates.**

Replay two streams side by side, or track a single response from app receipt to DOM update. Scrub to a pause and export a print for a bug report. The viewer runs directly from disk. The optional Node.js probe saves timing and text lengths without saving the prompt, response text, endpoint or API key.

**[Download the offline viewer ↓](https://github.com/OrchidRLan/streamprint/raw/refs/heads/main/dist/streamprint.zip)** · [中文上手指南](README.zh-CN.md) · [Reproduce the experiment](#where-did-the-pause-start) · [Capture a stream](#capture-your-own-http-stream) · [Measure UI delay](#is-text-waiting-inside-the-app) · [Check traces in CI](#check-traces-in-ci)

<p align="center">
  <a href="examples/prints/server.svg"><img width="32%" src="examples/prints/server.svg" alt="Server hold. A wide empty arc on both rings, with no UI queue."/></a>
  <a href="examples/prints/ui.svg"><img width="32%" src="examples/prints/ui.svg" alt="UI hold. Arrivals keep coming and converge on a single DOM write."/></a>
  <a href="examples/prints/batches.svg"><img width="32%" src="examples/prints/batches.svg" alt="Repeated batching. Eighty-three arrivals form seven fans, one for each DOM write."/></a>
</p>

**Server hold · UI hold · Repeated batching** — Follow each line from an arrival on the outer ring to a DOM write on the inner ring. The same 48 code points produced the first two prints. [Watch the four-second replays](examples/prints) or [make a poster](#make-a-timing-print) from a recording.

**[One CPU model, two ways to update the page](examples/stories)** · One generated stream reached two DOM elements in Chromium. Writing each delta took 256 appends. Waiting for animation frames took [six](examples/stories/frame.svg), with a p95 wait of 15 ms in this run. Both outputs matched the model author’s reference. In [12 more trials](examples/stories#does-the-result-repeat), the wait stayed within 14–16 ms at p95 while the peak queue varied from 116 to 198 code points.

## Try it offline

Unzip the download and open **streamprint.html** in a browser. Everything runs in that one file. You can disconnect from the network. If you cloned the repo, open **index.html** instead.

**Try Compare clocks.** Follow one code point from server write to app receipt to DOM write in [four recorded experiments](examples/stages#try-the-clock-comparison). Start at position 13 and switch from **Reader hold** to **UI hold**. The long pause moves from before receipt to after it. Use **−** and **+** to step through text that arrived in the same millisecond.

**See one frame make a difference.** Choose **CPU frame** in the same dialog. At position 312 the text waited 18 ms for a DOM write. Step back once. The app received position 311 in the same millisecond and wrote it immediately. Switch to **CPU delta** to see both positions written on arrival. [Explore the measured boundary](examples/stories/aligned#verify-the-boundary-offline).

**Bring two files.** In **Compare clocks**, click **Open 2 files** and select [a server write trace and a browser receipt-commit pair](examples/stages#open-your-own-files) from the same response. Both files stay on your device.

Open the **HTTP pair** menu and select **CPU model**. The replay starts paused at 50 ms. **Per frame** has written 332 of the 358 code points received. Select **Per delta** to see all 358 written at that same instant. **Resume** plays the recording at 0.05× speed by default. The timestamps always show measured milliseconds. The download includes just the timings and lengths from this experiment, with no model weights or generated text.

For a different comparison, select **CPU trials**. The clock opens at 14 ms. Trial **01** has just written its first batch. Choose **05** to see 198 code points still waiting at that same instant. Both runs had a 15 ms p95 wait. [Explore the 12 measurements](examples/stories#compare-the-trials-in-the-viewer).

To reproduce the screenshot, open the **HTTP pair** menu and choose **UI hold**. Click halfway across **Flow**. At 812 ms, 12 code points are waiting. **Oldest wait** shows that the first of them has already waited 372 ms. The dark curves connect those arrivals to a later DOM write. Switch to **Backlog** at the same position, then choose **Jump to peak**. Compare **Server hold** at the midpoint. Its queue is empty because the text has yet to arrive.

![The UI hold recording at 812 ms. Twelve code points have arrived in the app and are waiting for a DOM update.](examples/preview.png)

Below the two charts, **Longest DOM gap** zooms in on the pause between writes. Green marks the part of that interval when text was waiting. **Save report** pauses playback and downloads a [Markdown summary](#share-a-pause-in-a-github-issue) of the recording and the selected instant.

For the original two-request comparison, choose **HTTP pair** and press **Replay**. Watch the orange row at about 1.0 s. It goes quiet, then many chunks land together near 2.1 s. Both rows share a millisecond axis. Choose **Jump to gap** to pause at the start of the longest gap, then **Resume** to watch it unfold. The counters include all arrivals at the current millisecond, even if strokes overlap. Stroke heights scale with the square root of Unicode code points and are capped for legibility. When there are more chunks than horizontal pixels, the viewer keeps the largest chunk per pixel column. Metrics and SVG exports use every arrival.

The HTTP pair comes from two local HTTP fixtures, one sending SSE and one sending NDJSON. Both schedule 120 chunks with 603 code points. B deliberately holds 42 chunks. This illustrates buffering, not a performance comparison between protocols or models.

**[How often would a 50 ms gap check fire?](examples/soak)** In 1,000 local HTTP pairs, the steady stream crossed that limit twice. The deliberately held stream crossed it every time. [See every run](examples/soak/gaps.svg) or try a different limit on the saved data.

### Keyboard and touch

Tab to the timeline and use the arrow keys to move one millisecond at a time. Home and End jump to the boundaries. Press Enter on the timeline to pause and send the current time, both chunk counts and any waiting count to a screen reader. **Jump to gap** and **Jump to peak** send the same readout. On a touch screen, tap a chart to seek.

Tab to **Import A** or **Import B** and press Enter to choose a JSON file. Importing a pair replaces both rows. A single trace replaces just the selected row and switches to independent comparison. If you see **Prior DOM commit** or **Prior app receipt**, the other row still comes from the previous pair. A failed import leaves the current recording intact.

## Make a timing print

Choose a browser recording, run the UI demo or import a paired JSON file. Open **Poster**, pick **Night** or **Paper**, then choose **PNG** for a 1080 × 1350 image or **SVG** for a scalable print. The poster covers the entire recording. Press Escape to return to the same moment. The main toolbar’s **Save SVG** still exports the diagnostic charts.

The browser prepares the PNG locally from the same vector drawing. The PNG keeps the lettering as rendered on your device. If conversion fails, the SVG remains available. [See both formats in the CPU experiment](examples/stories#one-model-stream-two-dom-update-policies).

**Poster** needs both receipt and commit times for the same text. The default **HTTP pair** compares two independent requests. Switch to **UI hold** to see the second print above.

Press **Play 4 s** to watch the lines grow. [Halfway through UI hold](examples/prints#replay-or-regenerate), 12 code points are still waiting for a DOM write. Choose **Replay SVG** to save the animation. **PNG** and **SVG** always save the finished print. If your device prefers reduced motion, the preview stays still.

### Generate from the terminal

Use **Save pair** to collect a receipt-to-commit recording, or try [the three gallery recordings](examples) with Node.js 22+ from the repo root. The generator runs offline with no dependencies. The SVG uses system fonts.

```sh
mkdir -p .local
node print.js examples/loopback/server.json > .local/server.svg
node print.js examples/loopback/ui.json > .local/ui.svg
node print.js examples/ui-batching.json > .local/batches.svg
node print.js examples/loopback/ui.json --paper > .local/ui-paper.svg
node print.js examples/loopback/ui.json --replay > .local/ui-replay.svg
```

The [generator](shared/print.js) writes a 1080 × 1350 vector illustration to stdout. Use `-` to read JSON from stdin. The SVG contains timing geometry and summary statistics. Review it before sharing.

Add `--replay` to draw the print in four seconds, scaling all timestamps by the same factor. Each line starts at receipt and reaches the inner ring at the DOM write. A zero wait draws the whole line at once. The animation runs once and leaves the finished print visible. Reduced motion and zero-duration recordings show the final print immediately. [Try both palettes](examples/prints) in a browser.

Time starts just to the right of the opening at the top and runs clockwise. Both rings use the same clock. A straight radius means arrival and commit happened within the same millisecond. A sweeping curve shows how long the text waited. Repeated fans reveal batching. Larger dots combine displayed positions with identical timestamps.

The rim shows the largest queue in each of 288 equal time intervals, scaled to that recording’s peak. The center reports p95 wait. All statistics use the full recording. Each print follows up to 128 code points sampled by text position, including the longest wait. Lines with identical endpoints overlap.

## Where did the pause start?

Two browser runs stopped updating the DOM for almost exactly the same time. In one, the server held back data. In the other, the browser kept receiving text and waited to append it. The [recorded traces](examples/loopback) show how to tell those cases apart.

![Three Chromium runs. The server hold has an 848 ms gap on both tracks. During a UI hold, receipts stay at most 35 ms apart while DOM writes pause for 846 ms.](examples/loopback/comparison.svg)

Read each row from left to right. Blue dots mark app receipts, orange dots mark DOM appends. A line connects the same code point in both tracks. All three recordings are bundled with the viewer.

**Flow** works on any paired trace. For more than 128 code points, it shows a sample of 128 across text positions and includes the longest wait. Larger dots represent more displayed points at the same millisecond. Identical lines overlap. Counts, latency statistics and the backlog use every event. Paired SVG exports include both views.

- **Server hold.** Both tracks go quiet. At 1,255 ms, 25 code points arrive and reach the DOM within the same recorded millisecond.
- **UI hold.** The blue dots keep coming. The lines converge on one DOM append. Halfway through that pause the app already has text it could display. The 95th percentile wait is 747 ms.

**Can a browser cause an arrival gap?** In a [four-run follow-up](examples/stages), delaying a Fetch stream before parsing left an **837 ms** gap in both browser tracks. The longest gap between server writes was just **35 ms**. A second clock at the server helps distinguish these cases. To repeat the experiment, add `--stages` to the loopback command below.

If you recorded both ends of one response, [align by text position](examples/stages#compare-two-clocks). This works with independent clock origins and different chunk sizes. In the reader hold, the 13th code point took 410 ms to reach the server write and 1,212 ms to reach the app, measured from the first text on each clock. It then spent 0 ms waiting for the DOM.

```sh
node align.js examples/stages/reader-writes.json examples/stages/reader.json --point 13
```

For a real CPU inference run, [compare adjacent positions 311 and 312](examples/stories/aligned). Both reached the browser at 45 ms. One made the current DOM batch and the next waited another 18 ms. The [server recorder](#record-server-writes) produces the same timing format in your own app.

### Inspect one instant

Reproduce the screenshot in a terminal with Node.js 22 or later. These commands use the saved recordings and need no dependencies or network.

```sh
node report.js examples/loopback/server.json --at-ms 812
node report.js examples/loopback/ui.json --at-ms 812
```

| At 812 ms | Received | Committed | Waiting | Age of oldest waiting code point |
| --- | ---: | ---: | ---: | ---: |
| Server hold | 12 | 12 | 0 | n/a |
| UI hold | 24 | 12 | 12 | 372 ms |

The first uncommitted code point arrived at 440 ms. It has waited 372 ms at the cursor and will wait 812 ms in total before the DOM update at 1,252 ms. These counts include all events at the chosen millisecond, even when several chunks arrive together.

### Run the experiment

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/loopback.js
```

The [experiment](tools/loopback.js) starts a temporary HTTP server on `127.0.0.1` and opens a headless Chromium tab. Three sequential requests use the same 48 synthetic SSE deltas, scheduled about 32 ms apart. The baseline delivers each immediately. For each hold, deltas 13–36 wait for delta 37, either in the server or in the UI. The test verifies the final text on every run. No model or credentials are needed.

Open the generated `comparison.svg` in the printed directory under `.local/`. Import any of its three JSON files into the viewer or use [the CLI](#check-traces-in-ci). To skip saving files, run `node tools/loopback.js --check`.

Use `node tools/loopback.js --help` to see the available protocols. Each run prints its protocol, condition count and save mode. Misspelled, conflicting or repeated flags exit with code 2 before the server starts.

The diagram shows one run. Browser scheduling changes the numbers. The receipt clock starts just before the request and records each visible delta as the app receives it from the parser. A gap there could originate anywhere upstream of that callback. The DOM clock measures completed appends, before physical display. Only the controlled experiment establishes which layer introduced each hold.

### Repeat with Vercel AI SDK

**How many server writes produced 25 arrivals at 1,259 ms?** In [two saved bursts](examples/stages/ai-sdk), one server made a single write and the other made 25. Both browser recordings show exactly the same 25 timestamps.

[![One server write and 25 separate writes produced identical browser timestamps in two controlled runs.](examples/stages/ai-sdk/burst.svg)](examples/stages/ai-sdk)

After installing Playwright and Chromium above, run the same three conditions through the [AI SDK UI message stream protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol).

```sh
npm ci --prefix tools/ai-sdk --ignore-scripts
node tools/loopback.js --ai-sdk
```

The [test model](tools/ai-sdk/mock.js) generates synthetic reasoning and text. The pinned `ai@7.1.21` package converts model events through `streamText` and `pipeUIMessageStreamToResponse`. Chromium reads the resulting HTTP stream, appends the text and verifies the exact 48 code points. This tests the SDK serializer and Streamprint reader together. It runs locally without a provider, API key, React or `useChat`. Add `--check` to skip saving files.

For all four conditions, run `node tools/loopback.js --ai-sdk --stages`. This variant uses `toUIMessageStreamResponse` so the Node handler can mark each visible write. It prints the number of writes and distinct receipt timestamps in the burst. [Inspect all four runs](examples/stages/ai-sdk#follow-the-same-sdk-through-four-conditions).

**Can a truncated answer still end with `[DONE]`?** Yes. In a UI `finish` part, `"finishReason":"length"` is valid and signals a cutoff. Passing the provider object `"finishReason":{"unified":"length"}` through a custom relay instead produces a malformed UI part. Streamprint rejects both even if the relay sends the final marker.

After installing the SDK, run `node tools/ai-sdk/check-finish.js`. The [check](tools/ai-sdk/check-finish.js) sends the same text through two mock model runs. One stops normally and one hits a token limit. Both streams end in `[DONE]` and only the first yields a recording. It then checks 15 UI parts against the SDK schema and SSE serializer. Four yield recordings, four report incomplete output and seven have invalid fields. This needs no browser and also runs under `--ai-sdk --check`.

### Check OpenAI Responses snapshots

**A completion event can arrive even after a relay drops a delta.** Suppose the stream delivers `a` and the final text is `a🍵`. The stream has one measured arrival, and the final text contains two Unicode code points. The reader rejects the recording. Treating the missing symbol as arriving at completion would invent a timestamp.

With the Playwright setup above, run these checks against the [local Responses fixture](tools/responses-fixture.js). They require no account or API key.

```sh
node tools/loopback.js --responses --stages
node tools/check-http.js
node --test test/response-snapshots.test.js
```

The first command follows 48 synthetic deltas through four conditions. Each stream repeats the full text in the text, content part, output item and response snapshots. Chromium must render exactly 48 code points. The second command checks two broken streams, one with missing text and one with a conflicting final response. Both fail without creating the requested `--out` file. The tests also cover interleaved parts and input split into individual bytes.

### Repeat with Anthropic Messages

With the same Playwright setup, run the [four conditions](examples/stages) against a [local Messages fixture](tools/messages-fixture.js). Omit `--stages` for the three browser recordings alone.

```sh
node tools/loopback.js --messages --stages
```

The fixture sends a synthetic thinking block, a signature and a ping before the text. Neither the server timing trace nor the page counts these events. In the server hold, one `res.write` carries 25 separate `text_delta` records. The trace has 24 visible writes and Chromium still receives all 48 deltas. Select `server-writes.json` and `server.json` together in **Compare clocks**.

To check the HTTP probe separately, run `node tools/check-http.js`. It tests a complete stream and a response cut short by the token limit. Both commands stay on loopback and require no provider key.

## Is text waiting inside the app?

Choose **Run UI demo**. Your browser generates one code point about every 30 ms and writes to the second row in batches of 12. The inputs are synthetic. The app measures the actual timing in this tab. **Jump to peak** takes you to the largest backlog. **Save pair** downloads both tracks as one JSON file. Either Import button accepts it.

In [this recording](examples/ui-batching.json) the app received 83 updates but wrote to the DOM only seven times. Look at the green staircase. It rises as the app receives text and drops each time a batch reaches the DOM. One code point waited 357 ms even though the last arrival and last commit both happened at 2,660 ms.

<details>
<summary>See the backlog chart from this run</summary>

![83 app arrivals grouped into seven DOM updates, with a staircase showing up to 12 code points waiting](examples/ui-batching.svg)

</details>

Click or tap any chart to inspect a moment, or use the arrow keys on the timeline for millisecond steps. “Nonempty” adds up the intervals when at least one code point was waiting. Simultaneous receipts and commits are counted together. The chart shows the first peak. On dense traces it retains each pixel column’s first, lowest, highest and last values. The SVG backlog includes every change.

### Record server writes

Import [server-writes.js](server-writes.js) in a Node.js ES module. Create one recorder in each request handler. Pass the visible text to `mark` immediately after the corresponding `res.write` returns. Keep the response's existing backpressure handling.

```js
import {createWriteRecorder} from './server-writes.js'

export function traceResponse(res) {
  const writes = createWriteRecorder()
  return {
    write(encodedEvent, visibleText) {
      const ready = res.write(encodedEvent)
      writes.mark(visibleText)
      return ready
    },
    finish: writes.finish
  }
}
```

Use `write` above for writes carrying visible text. If one write carries several text deltas, pass their concatenation. Exclude protocol framing, tool calls and reasoning. For example, `'雨🚋'` counts as two Unicode code points. Empty strings are ignored. The timestamp measures an application write call. It cannot tell you when bytes reached the socket or the browser.

`mark` returns a recording status, independent of the value returned by `res.write`. It returns false on invalid input, an invalid clock or a recording limit. The stream can keep running. The recorder discards the trace and reports the error at `finish()`. Limits are 50,000 nonempty writes, 10 million code points per write and 24 hours per response. Keep Unicode code points intact across writes.

Call `finish()` once after your application confirms the stream completed successfully. Skip it on disconnect or cutoff. Serialize the result as JSON and [align it with the matching app trace](examples/stages#align-your-own-recordings). The recorder retains times and counts only. It performs no file or network I/O. See the [CPU model server](tools/stories/run.js) for a working example.

### Instrument an app

To trace your own append-only UI, load [recorder.js](recorder.js) as a classic script before your app. Start one recorder before each request. Call `receive` as each visible text delta reaches your application. Call `commit` immediately after the corresponding text has been appended to the DOM. Example with your existing stream of strings and an output element:

```js
async function traceReply(getTextStream, output) {
  const trace = createStreamprint()
  let batch = ''
  function flush() {
    if (!batch) return
    output.append(batch)
    trace.commit(batch)
    batch = ''
  }
  for await (const delta of getTextStream()) {
    trace.receive(delta)
    batch += delta
    if (batch.length >= 12) flush()
  }
  flush()
  return JSON.stringify(trace.finish())
}
```

For raw Fetch streams, the [protocol reader](protocol.js) accepts a synchronous fourth argument, `capture(body, format, start, onText)`. Use `'sse'` for Chat Completions, `'responses'` for OpenAI Responses, `'messages'` for Anthropic Messages or `'ndjson'` for Ollama. It calls `onText` with each visible text delta, even if the stream later fails. Keep this callback local and avoid logging the contents. Only save a trace once capture resolves. The returned trace contains only timings and lengths. See [the browser example](tools/loopback.js) for its use with `createStreamprint`.

If your app consumes an AI SDK v1 UI message stream directly, pass your existing Fetch response to `captureUIMessage`. This consumes the body once. Use a dedicated diagnostic view if another client already reads the stream. Supply your own request function so the app controls its payload and credentials.

```js
import {captureUIMessage} from './protocol.js'

async function traceUIMessage(request, output) {
  const trace = createStreamprint()
  const start = performance.now()
  const response = await request()
  await captureUIMessage(response, start, delta => {
    trace.receive(delta)
    output.append(delta)
    trace.commit(delta)
  })
  return trace.finish()
}
```

Keep your app's own batching policy when instrumenting it. A framework state setter can run before the DOM changes. Record the actual append in that case. This measurement ends at DOM mutation and excludes any subsequent wait for a screen refresh.

**How to read the result.** In [this tiny example](examples/paired.json), five code points have arrived by 160 ms. Four are committed at 200 ms. The remaining one waits until 280 ms, a delay of 120 ms from its receipt. The sixth arrives at 240 ms and waits just 40 ms. The peak backlog is five. The 95th percentile is 120 ms.

- The viewer pairs code points in order using their cumulative offsets across batches. Each code point has equal weight in the nearest-rank p95. Matching uses memory proportional to the number of events.
- The backlog counts received but uncommitted code points after all events at a millisecond. Independent A/B imports never trigger these calculations.
- Use unchanged text in order on both tracks. Keep Unicode code points intact. The recorder retains lengths and timestamps only, so it can reject mismatched totals and commits before receipt, but cannot verify text identity or detect equal-length edits. Rewritten Markdown, replaced text and streaming corrections need instrumentation before those transformations.

## Capture your own HTTP stream

Use Node.js 22 or later. No npm packages are required. With Ollama already serving a model locally, substitute its installed name below.

```sh
mkdir -p .local
node probe.js http://127.0.0.1:11434/api/chat llama3.2 --out .local/a.json
node probe.js http://127.0.0.1:11434/api/chat llama3.2 --out .local/b.json
```

After each command succeeds, use **Import A** and **Import B** to compare the files. Use the full URL for your model server.

**Keeping earlier runs safe.** Choose a new file name for each capture. `--out` checks for an existing file, directory or symlink before sending the request. An incomplete response creates no trace. Shell redirection with `>` can truncate a previous recording before the probe starts.

The [file writer](save-trace.js) creates a temporary sibling after successful capture, closes it and uses a hard link to publish the complete JSON. This requires a writable directory on a filesystem that supports hard links. Concurrent requests can both run, but only one can claim the same file name. A storage failure can still happen after a provider has processed the request.

Omit `--out` to send the JSON to stdout. For a terminal check without saving a recording, pipe it straight to the reporter.

```sh
node probe.js http://127.0.0.1:11434/api/chat llama3.2 | node report.js -
```

| Endpoint | Probe input | Visible text | Required end marker |
| --- | --- | --- | --- |
| [Ollama chat](https://docs.ollama.com/api/chat) · `/api/chat` | `messages` | `message.content` | `done: true` |
| [Ollama generate](https://docs.ollama.com/api/generate) · `/api/generate` | `prompt` | `response` | `done: true` |
| [Chat Completions](https://developers.openai.com/api/docs/guides/streaming-responses#chat-completions) · `/v1/chat/completions` | `messages` | choice 0 · `delta.content` | [Choice finish](#reader-behavior) then `[DONE]` |
| [OpenAI Responses](https://developers.openai.com/api/docs/guides/streaming-responses) · `/v1/responses` | `input` | `response.output_text.delta` | `response.completed` |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) · `/v1/messages` | `messages`, `max_tokens: 1024` | `text_delta` in text blocks | Accepted stop reason and `message_stop` |

**A stream can end cleanly with a cut-off answer.** For example, a token limit can terminate generation before the last SSE marker arrives. The probe rejects explicit truncation even after receiving text. It exits with code 1, writes a short diagnostic to stderr and leaves stdout empty. Run `node tools/check-http.js` to exercise successful and incomplete streams locally.

Remote endpoints require HTTPS. They receive your prompt and may incur provider charges. Set `STREAMPRINT_PROMPT` to override the default rain prompt. Redirects are disabled. Only supply credentials for a host you trust.

- Paths ending in `/v1/messages` or `/v1/messages/` use [API version](https://platform.claude.com/docs/en/api/versioning) `2026-10-21` and read only `STREAMPRINT_MESSAGES_KEY` for the `x-api-key` header.
- Other remote paths use `STREAMPRINT_KEY` as a bearer token. The probe sends neither key to `localhost`, `127.0.0.1` or `[::1]`.

For a URL ending in `/responses` or `/responses/`, the probe requests [`store: false`](https://developers.openai.com/api/docs/guides/migrate-to-responses). Check your provider’s data retention policy before sending sensitive prompts. To exercise the Responses path locally without credentials or a model, run `node tools/check-http.js`.

## Check traces in CI

**Have recordings from both ends of one response?** [Check how closely the app follows the server](examples/stages#check-both-stages-in-ci) with `align.js`. In this example the reader fell behind by 802 ms at position 13, then caught up. The check still fails when you inspect the last position.

```sh
node align.js examples/stages/reader-writes.json examples/stages/reader.json \
  --point 48 --max-abs-shift-ms 200 --max-ui-wait-ms 200 --json
```

**Checking the user experience?** A long server pause can leave both clocks in sync. Use `report.js` to catch gaps and startup delays in the browser recording itself.

To try a gap budget before enforcing it, run `node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 50`. This [offline experiment](examples/soak) counts how many of the recorded requests would have exceeded the limit. The report below enforces it on an individual recording.

Run the report from the repository with Node.js 22 or later. The included example is offline and uses a recorded browser run with synthetic input.

```sh
node report.js examples/ui-batching.json --max-gap-ms 50 --max-ui-p95-ms 300
```

The app received text regularly and held it in batches before updating the DOM. This command deliberately exits with code 1. The last two lines identify which check failed.

```text
PASS  --max-gap-ms 50 · observed 33 ms
FAIL  --max-ui-p95-ms 300 · observed 352 ms
```

Choose limits for your own application. The example values illustrate the distinction between arrival and UI delays. Each limit accepts a nonnegative whole number of milliseconds. Equality passes.

| Limit | Measurement |
| --- | --- |
| `--max-first-ms` | Time from recording start to first visible receipt |
| `--max-first-commit-ms` | Time from recording start to first DOM write in a paired recording |
| `--max-gap-ms` | Longest interval between visible receipts |
| `--max-commit-gap-ms` | Longest interval between DOM writes in a paired recording |
| `--max-ui-p95-ms` | Paired receipt-to-commit p95 across code points |
| `--max-ui-wait-ms` | Longest paired receipt-to-commit wait |

**How long until the first DOM write?** In [this browser recording](examples/ui-batching.json), the first text arrived at 30 ms and spent another 354 ms in the app. At 200 ms, six code points were already waiting. The first DOM write took 384 ms from recording start. That initial delay falls outside the intervals between writes.

```sh
node report.js examples/ui-batching.json --at-ms 200 --max-first-ms 200 --max-first-commit-ms 200
```

The receipt check passes and the first-write check fails. In the viewer, import the file into either row. **First DOM write** splits startup into time to receipt (blue) and time in the app (orange). JSON exposes the same numbers as `firstWrite.receiptMs`, `waitMs` and their sum `commitMs`. Screen paint can happen later.

Use `-` for stdin and `--json` for a machine-readable summary. For example, to check a saved capture:

```sh
node report.js - --json --max-first-ms 1000 --max-gap-ms 200 < .local/a.json
```

The CLI and viewer use [the same metrics](shared/metrics.js). A valid input yields a report on stdout, including when a limit fails.

Add [`--at-ms N`](#inspect-one-instant) for a snapshot from zero through the final recorded event. The JSON `at` object contains cumulative chunk and code point counts, plus the time of each track’s last event so far (`null` before the first). Paired recordings include `waitingCodePoints` and `oldestWaitMs`. An empty queue has no oldest wait (`null`). A new arrival can have waited zero milliseconds. Limits still apply to the entire recording.

| Exit | Meaning |
| --- | --- |
| 0 | All requested checks passed, or no limits were supplied (`unchecked`). |
| 1 | At least one limit was exceeded. |
| 2 | Bad arguments, unreadable input, or a requested metric was unavailable. |

A single chunk has no gap. Two chunks in one millisecond have a zero gap. Paired limits are unavailable for a single trace. An unavailable check takes precedence over a failed limit and appears as `actualMs: null` in JSON. Invalid input produces a diagnostic on stderr and no report.

### Share a pause in a GitHub issue

For any receipt-to-commit recording in the viewer, choose **Save report** below the DOM chart. Review `streamprint-report.md` before pasting it into an issue. The file includes the full recording’s statistics, the snapshot time shown beside the button and a command to recreate the report. **Save pair** downloads the timing data separately.

The two CPU policies share a 97 ms timeline. **Per delta** ends at 92 ms. Beyond that point the report uses the last recorded instant for that policy and leaves the cursor in place.

The terminal produces the same Markdown with `--markdown --at-ms N`. Add limits to include a table of checks, as in [this example](examples/loopback/ui-report.md). The second check intentionally fails, so the command exits with code 1 after writing the file.

```sh
mkdir -p .local
node report.js examples/loopback/ui.json --markdown --at-ms 812 --max-gap-ms 200 --max-ui-p95-ms 200 > .local/issue.md
```

During the longest gap between DOM writes, **did the app already have text to show?** The two recordings give different answers even though their pauses lasted almost exactly as long.

| Recording | DOM gap | Waiting at start | Received strictly inside | Received at end | Time with text waiting |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Server hold](examples/loopback/server.json) | 848 ms | 0 | 0 | 25 | 0 ms |
| [UI hold](examples/loopback/ui.json) | 846 ms | 0 | 24 | 1 | 812 ms |

Counts are Unicode code points. The starting queue includes all events at the first timestamp. Arrivals at the final timestamp count separately because the recording cannot resolve their order within that millisecond. The numbers describe the app’s queue. Identifying the upstream cause requires other evidence.

Paired JSON reports expose this interval as `domGap`. Ties use the earliest gap. With no positive interval between writes, `domGap` is `null`. The report still distinguishes a single write from simultaneous writes in `committed.maxGapMs`.

Markdown and JSON omit event arrays, file names and arbitrary metadata. Review timings and counts before sharing. The reproduction command uses `trace.json` as a placeholder. Anyone rerunning it needs a separate copy of the same recording.

## What the clock measures

```json
{"version":1,"events":[[220,3],[251,1],[1010,4]]}
```

Each pair contains milliseconds since the request began and the number of Unicode code points in a nonempty visible text delta. The example waits 220 ms for text, then has a maximum gap of 759 ms. One chunk has no measurable gap. Simultaneous events are valid. The viewer accepts single traces up to 2 MB, paired files up to 4 MB and up to 50,000 events per track.

The probe timestamps each decoded block at the client. Events completed in the same block share one timestamp, so a large batch does not gain artificial gaps from parsing each record. It excludes thinking, tool calls and the wait after the last text. It cannot isolate model compute, network buffering, or browser painting. Chunks are not tokens. Timing and lengths can still reveal patterns. Review traces before sharing.

### Reader behavior

- [SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream) (`text/event-stream`) accepts CR, LF or CRLF, comments and multiline data. A blank line must finish each event, including the sentinel. A lone unindexed choice is treated as choice zero.
- [Chat Completions](https://developers.openai.com/api/docs/guides/streaming-responses#chat-completions) tracks the finish of choice zero independently of usage and other choices. A declared `chat.completion.chunk` stream or a choice zero with a `finish_reason` field needs a final `stop`, `tool_calls` or `function_call` before `[DONE]`. Tool handoffs measure only this response’s visible text. A token cutoff, content filter, unsupported finish reason or text after a finish invalidates the capture. Compact compatible streams that omit both the object type and finish field can still finish with `[DONE]` alone. In that case the probe cannot verify why generation stopped.
- [Responses events](https://developers.openai.com/api/reference/resources/responses/streaming-events) must include the JSON `type`. Only output text deltas count as arrivals. With `output_index` and `content_index`, the reader checks each part’s code point count against `response.output_text.done` and rejects further deltas for a closed part. It tracks up to 50,000 indexed text parts. Only `response.completed` with status `completed` finishes the trace. A typed final `output` array lets the reader check total assistant text length even if a proxy omitted the indices. Missing or untyped snapshots can limit these checks. [Length checks](#check-openai-responses-snapshots) cannot detect same-length substitutions.
- [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) must start with an empty assistant message. Blocks open and close in index order from zero. Only `text_delta` events inside initially empty text blocks count. The reader ignores pings, thinking, citations, tool data and unknown events. It accepts the [stop reasons](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons) `end_turn`, `stop_sequence` and `tool_use` followed by `message_stop`. A tool handoff covers only the visible text in that one response. The reader never runs tools. A cut-off, refusal, pause, unknown stop reason or missing final event invalidates the trace.
- [AI SDK UI messages](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol) require SSE and the `x-vercel-ai-ui-message-stream: v1` header. Only `text-delta` parts between matching `text-start` and `text-end` IDs count, in arrival order. The reader permits 256 open text parts with IDs up to 1,024 UTF-16 units. It requires `[DONE]` even when the optional `finish` part is omitted. Stream errors, aborts, step resets and malformed [finish reasons](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text) invalidate the recording, as do `error`, `interrupted`, `length` and `content-filter`. The reader accepts `stop`, `tool-calls`, `other` and an omitted reason. With `other` or no reason, the cause of termination is unknown. The plain text stream protocol is unsupported.
- [Ollama streams](https://docs.ollama.com/api/streaming) use `application/x-ndjson`. The reader also accepts `application/ndjson` and a final JSON record without a newline. It includes text on the final `done: true` record. When supplied, [`done_reason`](https://github.com/ollama/ollama/blob/main/llm/server.go#L250-L267) must be `stop` on that final record. A `length` cutoff or unknown reason fails the recording.
- Missing end markers, invalid UTF-8, unpaired surrogates in visible text, malformed JSON and empty output fail the capture. Use a start time from the same `performance.now()` clock, within 24 hours of each arrival. The probe times out after 120 seconds and limits each line or assembled data field to 2,097,152 UTF-16 code units, with up to 4,096 data lines per SSE event and 50,000 text chunks per trace.

The probe is tested against fixtures. The [AI SDK experiment](#repeat-with-vercel-ai-sdk) also checks the pinned SDK implementation. Neither test contacts a model server.

## Reproduce

```sh
node --test
node tools/check-http.js
node demo.js --check
node demo.js
```

The HTTP check runs the CLI against a loopback server and checks that synthetic text and credentials stay out of the trace and CLI errors. The last command replaces the demo pair with a fresh loopback recording. OS scheduling affects exact timings.

### Rebuild the download

The [builder](tools/build-viewer.py) uses only the Python 3 standard library. It embeds the demo and viewer scripts in `dist/streamprint.html`, then writes a ZIP with that single entry. The standalone document allows its embedded scripts by hash, permits local blob images for PNG export and blocks network connections. A fixed timestamp and file permissions make the archive reproducible.

```sh
python3 tools/build-viewer.py --check  # Compare the published bytes with source
python3 tools/build-viewer.py          # Rebuild after editing the viewer
```

The builder regenerates `samples.js` in `examples/loopback`, `examples/stories` and `examples/stages` for direct local playback. It checks that each pair of CPU policies shares a receipt timeline and that server writes match the generated piece sizes. Tests reconstruct all 24 trial recordings and the separate three-track CPU example, then compare every event with the originals. Commit changed generated files with their source. CI checks both the recordings and the ZIP.

### Check the offline viewer

Playwright is a development dependency for browser tests only. To run the same checks as CI:

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/check-viewer.cjs
unzip -o dist/streamprint.zip -d .local/standalone
node tools/check-viewer.cjs .local/standalone/streamprint.html
```

The tests disable networking, exercise three viewport widths, run the UI demo, validate downloads and replacement imports, and check for unexpected HTTP requests. They decode downloaded PNGs, sample both palettes and simulate a slow or failed image encoder. They also cover keyboard focus, touch targets, delayed reads and error messages. The archive test checks for other local file requests. Both browser tools accept an optional `CHROMIUM_PATH` to use an existing Chromium executable.

### Check WebKit and Firefox

After the npm install and extraction above, run the shorter [portability checks](tools/check-engines.cjs) on both editions.

```sh
npx playwright install webkit firefox
node tools/check-engines.cjs .local/standalone/streamprint.html
node tools/check-engines.cjs
```

The checks exercise a desktop viewport and a simulated 320 × 568 touch screen, including a rotation to landscape. They verify touch targets, the CPU recording, file import, peak navigation and downloaded PNG pixels. Both engines block HTTP and HTTPS through Playwright routes. The WebKit check leaves Playwright’s offline switch off because it also blocked local file and blob reads in our tests. These are headless browser checks. Physical phones may handle local HTML files and downloads differently.

### Stress-test replay

Run the optional [browser benchmark](tools/replay-bench.cjs) with `node tools/replay-bench.cjs`. It imports two synthetic 50,000-event traces, warms up for five frames, then scrubs for 60 frames. It reports the input handler time and the interval between animation frame callbacks. Compare the same browser, machine and display settings across revisions. Handler time alone misses SVG rasterization costs. Add `--paired` for Flow or `--paired --backlog` for Backlog. Both use the same simulated 101 ms commit delay.

## Motivation

[Vercel AI SDK issue 10926](https://github.com/vercel/ai/issues/10926) describes a resolved case of incremental network delivery appearing all at once in a UI. This experiment measures the client side of a stream so you can compare it with what a user sees. See also [Ollama streaming](https://github.com/ollama/ollama/blob/main/docs/capabilities/streaming.mdx) and [Ollama benchmark definitions](https://github.com/ollama/ollama/blob/main/cmd/bench/README.md).
