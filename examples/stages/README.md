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

## Try the clock comparison

Open the [offline viewer](../../README.md#try-it-offline) and click **Compare clocks**. The first view selects code point 13 in **Reader hold**. The highlighted line follows one position in the text through three measurements. The top row starts at the first server write. The bottom two rows share a browser clock starting at the first app receipt.

![Reader hold at code point 13. A highlighted curve connects 410 ms on the server clock to 1,212 ms on the browser clock. The app writes immediately.](explorer.png)

Switch to **UI hold** without moving the slider. The line now stretches between app receipt and DOM write. Switch back to **Reader hold** and step from 13 to 36. Those 24 code points reached the app in the same millisecond. The server elapsed time changes at every step.

**Which stage grouped the text?** Read the numbers beside the chart. Each × counts the code points in the single event that carried the selected position. At position 13 in **Server hold**, **Server ×25** means one write contained 25 code points. In **UI hold** the 25 moves to the DOM. In **Reader hold**, 24 callbacks shared one timestamp but each carried just one code point. The middle label stays **App ×1**.

Use the slider, arrow keys or **−** and **+** to move by text position. **SVG** exports the [shift and UI wait chart](#compare-two-clocks) for the selected recording and position. Escape closes the comparison and leaves playback paused at the original time.

### Open your own files

Click **Open 2 files** and select both JSON files at once, in either order. The viewer reads one [server write trace](reader-writes.json) up to 2 MB and one [browser receipt-commit pair](reader.json) up to 4 MB. Both must come from the same response with unchanged text and order. Counts can match even when the text differs. If you recorded app receipts alone, use the [CLI](#align-your-own-recordings).

The first selection marks the earliest position with the largest absolute receipt shift or UI wait. The background connects up to 128 evenly spaced positions. The highlighted line follows the exact position you choose. **Demos** returns to the previous experiment and position. Invalid files leave the last valid plot and export in place. File names and extra JSON fields stay out of the chart.

You can also choose **CPU frame** or **CPU delta** to try [a real CPU model run](../stories/aligned#verify-the-boundary-offline) with no extra files. The CPU example and the four controlled experiments each keep their own selected position and scale.

## Follow the 13th code point

In the **reader hold**, the app received the 12th code point at 411 ms. It received the 13th at 1,248 ms, along with 23 more in the same millisecond. The app wrote them all immediately. Meanwhile the server had issued 48 individual writes, with at most 35 ms between them.

In the **UI hold**, the app received the 13th code point at 443 ms. It waited until 1,257 ms for a DOM write. In the [offline viewer](../../README.md#try-it-offline), import [reader.json](reader.json) or [ui.json](ui.json) into either row and compare **Backlog**. To inspect both at 812 ms, run these commands from the repository root with Node.js 22 or later.

```sh
node report.js examples/stages/reader.json --at-ms 812
node report.js examples/stages/ui.json --at-ms 812
```

The first queue is empty. The second holds 11 code points, the oldest waiting 369 ms. This is a separate recording from the three built-in examples, so the timing and counts differ slightly.

## Compare two clocks

Use `align.js` to follow the same text through both recordings. Each clock starts counting at its **first code point**. The server can write a batch of 25 code points in one call while the app receives those same 25 in separate callbacks. Position 13 still refers to the same point in the text.

```sh
node align.js examples/stages/server-writes.json examples/stages/server.json --point 13
node align.js examples/stages/reader-writes.json examples/stages/reader.json --point 13
node align.js examples/stages/ui-writes.json examples/stages/ui.json --point 13
```

| Code point 13 | Server elapsed | App elapsed | Receipt shift | Wait from receipt to DOM |
| --- | ---: | ---: | ---: | ---: |
| Server hold | 1,224 ms | 1,224 ms | 0 ms | 0 ms |
| Reader hold | 410 ms | 1,212 ms | +802 ms | 0 ms |
| UI hold | 408 ms | 409 ms | +1 ms | 814 ms |

**Receipt shift** is the change in delay since the first code point. Subtract server elapsed time from app elapsed time. For the reader hold, the difference peaks at +802 ms, drops to +20 ms by position 36 and finishes at −1 ms. The final value alone would hide the stall. For the UI hold, the largest change happens after receipt.

<p align="center">
  <a href="reader-alignment.svg"><img width="49%" src="reader-alignment.svg" alt="Reader hold. The blue receipt shift reaches 802 ms at position 13. The UI wait stays at zero."/></a>
  <a href="ui-alignment.svg"><img width="49%" src="ui-alignment.svg" alt="UI hold. The receipt shift stays within 1 ms. Orange bars show up to 814 ms waiting for a DOM write."/></a>
</p>

[Reader hold](reader-alignment.svg) · [UI hold](ui-alignment.svg). Read from the first code point to the last. A positive shift means more time has elapsed at the app since its first receipt. A negative shift means less time has elapsed. One-millisecond differences can come from rounding. Clock rate drift can affect longer recordings. The calculation removes initial delay and cannot recover one-way network latency.

### Align your own recordings

Use the **same response** in both files. Text must be appended unchanged and in order. Streamprint rejects different totals, but timing data alone cannot detect equal-length edits or two unrelated responses of the same length.

1. Use the [server recorder](../../GUIDE.md#record-server-writes) to create a [single trace](reader-writes.json). Each event holds elapsed milliseconds on the server clock and the number of visible Unicode code points in the write. Exclude SSE framing, JSON syntax and non-text events. See [the local server](../../tools/loopback.js).
2. Supply the app's [receipt and DOM recording](../../GUIDE.md#instrument-an-app) as the second file. A single receipt trace also works. In that case the output omits UI wait. Use `-` for either file to read from stdin.
3. Pick a one-based position with `--point N`. Omit it to select the earliest point with the largest absolute shift or UI wait, whichever is larger. Use `--json` for the selected point, extrema and final shift. Use `--svg` for a single-file chart.

```sh
mkdir -p .local
node align.js examples/stages/reader-writes.json examples/stages/reader.json --point 36 --json
node align.js examples/stages/reader-writes.json examples/stages/reader.json --svg > .local/reader.svg
```

The chart groups longer texts into 256 columns. Each preserves the largest positive shift, largest negative shift and longest UI wait present in the group. The highlighted dots and all numerical results use exact positions. The [alignment code](../../shared/align.js) walks event boundaries without allocating an entry per character.

## Check both stages in CI

Suppose you changed the browser’s stream reader. A 200 ms limit on gaps between receipts catches **both** the server hold and the reader hold. To see when the browser fell behind the server, check the change in elapsed time at every text position. Check the wait for the DOM separately.

Run this from the repository root. The command selects the last position for inspection but checks the whole response. It deliberately exits with code 1.

```sh
node align.js examples/stages/reader-writes.json examples/stages/reader.json \
  --point 48 --max-abs-shift-ms 200 --max-ui-wait-ms 200
```

```text
FAIL  --max-abs-shift-ms 200 · shift +802 ms at #13
PASS  --max-ui-wait-ms 200 · wait 0 ms at #1
```

By position 48 the shift is just −1 ms. The failure points to the earlier peak. Try replacing `reader` in both file names with `steady`, `server` or `ui`.

| Recording | Peak shift by magnitude | Longest UI wait | Exit with both limits at 200 ms |
| --- | ---: | ---: | --- |
| Steady | −1 ms | 0 ms | 0 |
| Server hold | −1 ms | 0 ms | 0 |
| Reader hold | +802 ms | 0 ms | 1 · shift |
| UI hold | +1 ms | 814 ms | 1 · UI wait |

These limits describe how closely the app follows the server. A server pause can pass both. Keep a [separate gap check](../../GUIDE.md#check-traces-in-ci) if you also need smooth output. A negative shift can signal catch-up after an unusually late first receipt. The absolute check counts either direction. Choose thresholds from repeated runs on your own system.

Add `--json` for `status` and `checks`. Each check includes `limitMs`, the nonnegative `actualMs`, the earliest `point` at that peak, and its `status`. The shift check also includes signed `shiftMs`. Equality passes. Asking for UI wait with a receipt-only file yields `unavailable`, null measurement and position, and exit 2 even if the shift also failed. Invalid arguments or input exit 2 without a report. Export `--svg` separately.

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
node --test test/stages.test.js test/align.test.js
```

To collect a fresh set, install the browser dependencies and run the experiment.

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/loopback.js --stages
```

Repeat with `node tools/loopback.js --messages --stages` for [Messages](../../GUIDE.md#repeat-with-anthropic-messages), or `node tools/loopback.js --responses --stages` for [Responses](../../GUIDE.md#check-openai-responses-snapshots). The three fixtures send the same visible text with different surrounding events. Compare each app recording with the writes from its own request.

The [AI SDK experiment](ai-sdk) runs the same schedule through the SDK’s UI serializer. The Node handler issues 25 separate writes when the server hold ends. Compare that burst with the single grouped write in the other three fixtures. In the saved Chat and SDK examples all 25 callbacks landed at the same browser timestamp.

The command prints the four rows and writes eight JSON files plus `comparison.svg` in a new directory under `.local/`. Add `--check` to skip writing files. Timing varies with load. The live check requires the delayed intervals and UI hold p95 to be at least 576 ms and more than twice the largest corresponding control value. The saved example used Node.js 26.10.0 and Playwright 1.62.1 with headless Chromium.
