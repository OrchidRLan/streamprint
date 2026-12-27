# Did the server stop writing?

**Two browser traces can look nearly identical even when the server behaves differently.** In the server hold, the app went 851 ms without receiving text. In the reader hold, it went 837 ms. Both had zero measured p95 wait between receipt and DOM write. The server’s own log separates them.

![Four local SSE runs. A server hold leaves a gap in all three stages. A delayed reader leaves a gap at the app and DOM. A UI hold affects only the DOM.](comparison.svg)

Read down a column to compare the longest intervals between consecutive events. The numbers link to the recordings. Every request carried the same 48 synthetic Unicode code points.

| Condition | Server write gap | App receipt gap | DOM write gap | UI wait p95 |
| --- | ---: | ---: | ---: | ---: |
| Steady | [35 ms](steady-writes.json) | [35 ms](steady.json) | 35 ms | 0 ms |
| Server hold | [850 ms](server-writes.json) | [851 ms](server.json) | 851 ms | 0 ms |
| Reader hold | [35 ms](reader-writes.json) | [837 ms](reader.json) | 837 ms | 0 ms |
| UI hold | [35 ms](ui-writes.json) | [35 ms](ui.json) | 848 ms | 747 ms |

## Follow the 13th code point

In the **reader hold**, the app received the 12th code point at 411 ms. It received the 13th at 1,248 ms, along with 23 more in the same millisecond. The app wrote them all immediately. Meanwhile the server had issued 48 individual writes, with at most 35 ms between them.

In the **UI hold**, the app received the 13th code point at 443 ms. It waited until 1,257 ms for a DOM write. In the [offline viewer](../../README.md#try-it-offline), import [reader.json](reader.json) or [ui.json](ui.json) into either row and compare **Backlog**. To inspect both at 812 ms, run these commands from the repository root with Node.js 22 or later.

```sh
node report.js examples/stages/reader.json --at-ms 812
node report.js examples/stages/ui.json --at-ms 812
```

The first queue is empty. The second holds 11 code points, the oldest waiting 369 ms. This is a separate recording from the three built-in examples, so the timing and counts differ slightly.

## What changed in each run

1. **Steady** schedules one SSE delta every 32 ms on a local HTTP server. Chromium appends each one as the parser delivers it.
2. **Server hold** buffers deltas 13 through 36 on the server. A single write sends them along with delta 37.
3. **Reader hold** leaves the server on its steady schedule. After the app has received at least 12 deltas, a browser `TransformStream` delays the next block of Fetch bytes by 800 ms before SSE parsing. Later blocks wait in order. The delay uses an asynchronous timer so the browser can continue doing other work.
4. **UI hold** delivers deltas to the app immediately. It buffers deltas 13 through 36 in the app and appends them with delta 37.

The [experiment](../../tools/loopback.js) checks the final DOM text in every run. The chart uses timestamps and lengths only. Everything runs on loopback without a model or credentials.

## How to interpret the clocks

- **Server writes** are recorded just after each Node `res.write` call returns, starting from the response handler. The `*-writes.json` files use the single-track format. In the generic CLI the line labeled `Receipt` represents those server calls. Socket flushes and packet arrivals are outside this measurement.
- **App receipt and DOM write** share a browser clock starting just before Fetch. App receipt marks delivery of parsed text. DOM write marks completion of the append. Screen paint may happen later. The p95 weights each code point equally and uses whole milliseconds.
- Each strip begins at its own first event and uses the same time scale. Compare intervals within a track. The two clocks have independent origins, so subtracting a server timestamp from a browser timestamp cannot measure network latency.

The injected delay identifies the cause here. In a deployed app with regular server writes and late receipts, check proxy buffering, network delivery, client scheduling and stream transforms before choosing a fix.

## Reproduce

Verify the saved summaries and [chart](../../tools/stage-print.js) offline without installing packages. The tests also shift the two clock origins independently and check that the result is unchanged.

```sh
node --test test/stages.test.js
```

To collect a fresh set, install the browser dependencies and run the experiment.

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/loopback.js --stages
```

The command prints the four rows and writes eight JSON files plus `comparison.svg` in a new directory under `.local/`. Add `--check` to skip writing files. Timing varies with load. The live check requires the delayed intervals and UI hold p95 to be at least 576 ms and more than twice the largest corresponding control value. The saved example used Node.js 26.10.0 and Playwright 1.62.1 with headless Chromium.
