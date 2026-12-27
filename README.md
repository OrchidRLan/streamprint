# Streamprint

**The browser kept receiving text. Why did the page stop updating for 846 ms?**

Streamprint follows a streaming AI response from server writes to app receipts to DOM updates. Replay the timing offline, locate a pause, then turn the recording into a poster or a CI check.

**[Download the offline viewer ↓](https://github.com/OrchidRLan/streamprint/raw/refs/heads/main/dist/streamprint.zip)** · [中文上手指南](README.zh-CN.md) · [Developer guide](GUIDE.md) · [Print gallery](examples/prints)

<p align="center">
  <a href="examples/prints/server.svg"><img width="32%" src="examples/prints/server.svg" alt="Server hold. A wide empty arc on both rings, with no UI queue."/></a>
  <a href="examples/prints/ui.svg"><img width="32%" src="examples/prints/ui.svg" alt="UI hold. Arrivals keep coming and converge on a single DOM write."/></a>
  <a href="examples/prints/batches.svg"><img width="32%" src="examples/prints/batches.svg" alt="Repeated batching. Eighty-three arrivals form seven fans, one for each DOM write."/></a>
</p>

**Server hold · UI hold · Repeated batching.** Read clockwise. A line starts on the outer ring when text reaches the app and ends on the inner ring when the page writes it. In the first print the stream goes quiet. In the second, the same 48 code points keep arriving and 25 converge on a single DOM write.

## Try it offline

Unzip [the download](https://github.com/OrchidRLan/streamprint/raw/refs/heads/main/dist/streamprint.zip) and open **streamprint.html** in a browser. If you cloned this repo, open **index.html**. The recordings for this tour are built in. You can disconnect from the network.

1. In the **HTTP pair** menu, choose **UI hold**. Click halfway across **Flow**. At **812 ms** the app has received 24 code points and written 12. The oldest of the 12 still waiting arrived 372 ms ago.
2. Choose **Server hold** and click the middle again. The page also looks stuck, but the queue is empty. Every code point that has arrived is already in the DOM.
3. Open **Compare clocks**. At position 13, switch from **Reader hold** to **UI hold**. Watch the [long wait move](examples/stages#try-the-clock-comparison) from before the app receives text to after it. Press Escape to return.

[![The UI hold recording at 812 ms. The dark curves connect 12 waiting arrivals to a later DOM write.](examples/loopback/flow.png)](examples/preview.png)

<a name="keyboard-and-touch"></a>
Use the [keyboard controls](GUIDE.md#keyboard-and-touch) to move by one millisecond. Press Enter on the timeline to hear the current counts with a screen reader.

## Make a timing print

Choose **UI hold → Poster → Play 4 s**. Follow the lines as they grow inward. **Replay SVG** saves the [four-second animation](examples/prints). Choose **PNG** or **SVG** for the finished print. The animation respects reduced motion.

<a name="generate-from-the-terminal"></a>
Try **Run UI demo** to record a fresh example in your browser, or [generate a print from the terminal](GUIDE.md#generate-from-the-terminal).

## Where did the pause start?

In the [opening example](examples/loopback), arrivals were at most 35 ms apart. The app held the text for a batch, leaving an 846 ms gap between DOM updates. The page had text waiting for 812 ms of that gap.

<a name="inspect-one-instant"></a>
Reproduce the snapshot with Node.js 22+ from the repository root. This command reads a local recording and needs no packages.

```sh
node report.js examples/loopback/ui.json --at-ms 812
```

```text
At 812 ms
  Received   24 chunks · 24 code points · last 810 ms
  Committed  12 chunks · 12 code points · last 406 ms
  Waiting    12 code points · oldest wait 372 ms
```

<a name="share-a-pause-in-a-github-issue"></a>
**Save report** exports the same evidence as [Markdown for a GitHub issue](examples/loopback/ui-report.md). [Reproduce the report](GUIDE.md#share-a-pause-in-a-github-issue) with your own data.

## Experiments

<a name="repeat-with-vercel-ai-sdk"></a>
**Can you count server writes from browser timestamps?** Two independent requests produced identical timestamps for 25 consecutive arrivals. The [AI SDK study](examples/stages/ai-sdk) compares a local Chat Completions fixture with the Vercel AI SDK serializer and a mock model.

[![One grouped server write and 25 individual writes each produced 25 browser callbacks at 1,259 ms.](examples/stages/ai-sdk/burst.svg)](examples/stages/ai-sdk)

| Question | What the recordings show |
| --- | --- |
| [What does batching cost on a real model stream?](examples/stories) | A small model running on a CPU streamed to two elements. One received 256 updates. The other received six, with a p95 wait of 15 ms. [Repeat across 12 more trials](examples/stories#does-the-result-repeat). |
| [What changes at a frame boundary?](examples/stories/aligned) | Positions 311 and 312 arrived in the same millisecond. The first reached the DOM immediately and the second waited 18 ms. |
| [Can a slow reader resemble a slow server?](examples/stages) | Delaying a Fetch block produced an 837 ms receipt gap. Server writes were at most 35 ms apart. |
| [How often would a 50 ms gap check fail?](examples/soak) | Across 1,000 local HTTP pairs, two steady streams and all 1,000 deliberately buffered streams exceeded the limit. |

## Capture your own HTTP stream

<a name="is-text-waiting-inside-the-app"></a><a name="reader-behavior"></a><a name="check-openai-responses-snapshots"></a><a name="repeat-with-anthropic-messages"></a>
- **HTTP client** · [Probe an endpoint](GUIDE.md#capture-your-own-http-stream) using Chat Completions, [Responses](GUIDE.md#check-openai-responses-snapshots), [Messages](GUIDE.md#repeat-with-anthropic-messages) or Ollama. The endpoint receives the prompt and may charge for the request.
- <a name="instrument-an-app"></a>**Browser** · [Instrument an app](GUIDE.md#instrument-an-app) to record incoming text and DOM writes, including from an existing AI SDK UI message stream.
- <a name="record-server-writes"></a>**Server** · [Record visible writes](GUIDE.md#record-server-writes), then [align the two clocks](examples/stages#align-your-own-recordings) by position in the same unchanged text.

<a name="what-the-clock-measures"></a>
The viewer keeps files local. Recordings store milliseconds and Unicode code point counts. Prompts, generated text, endpoints and keys stay out of the trace. Timing patterns may still be sensitive. [Measurement limits](GUIDE.md#what-the-clock-measures) include millisecond rounding, independent clocks and the time between DOM writes and screen paint.

## Check traces in CI

Use [`report.js`](GUIDE.md#check-traces-in-ci) to set limits on startup, gaps and UI waits. With server and browser recordings, [`align.js`](examples/stages#check-both-stages-in-ci) can catch a temporary shift even when the app catches up before the end. Both offer JSON output and distinct exit codes for failures and invalid inputs.

## Reproduce

<a name="run-the-experiment"></a><a name="rebuild-the-download"></a><a name="check-the-offline-viewer"></a><a name="check-webkit-and-firefox"></a><a name="stress-test-replay"></a>
Run `node --test` for the offline suite. Follow the guide to [run the HTTP experiments](GUIDE.md#run-the-experiment), [rebuild the ZIP](GUIDE.md#rebuild-the-download), [test three browser engines](GUIDE.md#check-the-offline-viewer) or [benchmark 50,000 events per track](GUIDE.md#stress-test-replay).

<a name="motivation"></a>
In [Vercel AI SDK issue #10926](https://github.com/vercel/ai/issues/10926), text arrived incrementally but appeared in the UI all at once. The issue is resolved. Streamprint recreates several possible causes of that symptom using controlled local streams.
