# One millisecond, two DOM batches

A local CPU model produced 256 text pieces. Chromium received **code points 311 and 312 at 45 ms** on the browser clock. The app appended the first in one frame and the second in the next. The recorded wait rose from 0 to 18 ms across that boundary.

| Text position | Server elapsed | App elapsed | App receipt | Per-delta DOM write | Per-frame DOM write |
| --- | ---: | ---: | ---: | ---: | ---: |
| 311 | 43 ms | 43 ms | 45 ms | 45 ms | 45 ms |
| 312 | 44 ms | 43 ms | 45 ms | 45 ms | 63 ms |

The elapsed columns start at each clock’s first text. The last three columns share the browser clock starting just before Fetch. The browser received the first piece at 2 ms. All times are rounded to milliseconds. Events in the same millisecond can still belong to different writes.

![The change in delay since first text stays within two milliseconds. Seven orange groups show the per-frame UI wait. At code point 312 the wait reaches 18 ms.](shift.svg)

The orange bars show the wait between app receipt and DOM write. At 45 ms, 313 code points had arrived. The first three frame batches contained 91, 120 and 100 code points, leaving two waiting. The fourth batch arrived at the DOM at 63 ms. The chart groups the 565 positions into 256 columns and highlights the exact selected point.

## Verify the boundary offline

In the [offline viewer](../../../README.md#try-it-offline), click **Compare clocks** → **CPU frame**. This opens at position 312. Press **−** to move to 311. The app marker stays at 43 ms and the highlighted line straightens. The DOM label changes from **×87** to **×100**. Each number counts the code points written in the batch containing that position.

Return to 312 and switch between **CPU frame** and **CPU delta**. Both use the same server writes, app receipts and 120 ms axis. Under **CPU delta**, all three labels read **×2** because the app appended that two-code-point piece immediately.

![CPU frame at position 312. The app received two code points and appended them in a batch of 87 after 18 milliseconds.](explorer.png)

Choose **SVG** in **CPU frame** at 312 to reproduce [the chart above](shift.svg). To verify the importer too, choose **Open 2 files** and select [server-writes.json](server-writes.json) and [frame.json](frame.json) together. Use files from this folder. The [earlier CPU example](../frame.json) has the same 565 code points and different timings. Checking text length alone cannot tell those requests apart.

You can also run the following from the repository root with Node.js 22 or newer. The saved timings need no weights, network or browser.

```sh
node report.js examples/stories/aligned/frame.json --at-ms 45
node align.js examples/stories/aligned/server-writes.json examples/stories/aligned/frame.json --point 311
node align.js examples/stories/aligned/server-writes.json examples/stories/aligned/frame.json --point 312
node align.js examples/stories/aligned/server-writes.json examples/stories/aligned/immediate.json --point 312
node --test test/server-writes.test.js
```

- [Server writes](server-writes.json) record 256 calls to `res.write`, one per generated piece. The [server recorder](../../../server-writes.js) timestamps each call just after it returns.
- [Immediate writes](immediate.json) record one append for each piece, 256 in total. All had zero measured UI wait at millisecond resolution.
- [Frame writes](frame.json) record the same arrivals and seven appends. The p95 UI wait was 15 ms and the maximum was 18 ms.

## Collect another run

Follow the [CPU lab setup](../README.md#reproduce-with-a-real-cpu-model) and run `node tools/stories/run.js`. The runner checks the size of each written piece against the matching receipt, both DOM results against each other, and the final text against the model author’s greedy reference. The server trace and both browser traces contain only counts and timestamps.

This run used the pinned stories260K model, Node.js 26.10.0 and headless Chromium 153.0.8010.12 on macOS arm64. It is separate from the original CPU demo and the 12-trial study. The two policies shared one page. Scheduling and instrumentation can affect the measurements. DOM writes can precede paint.

The signed [receipt shift](../../stages#compare-two-clocks) ranged from −1 to +2 ms. Clock origins differ, and rounding can change the sign of small shifts. These numbers describe changes since the first text. They cannot establish one-way network latency.
