# Can you count server writes from browser timestamps?

**Both recordings show 25 consecutive text callbacks at 1,259 ms.** One server issued a single write for that entire burst. The other called `res.write` 25 times. The app’s timestamps alone cannot distinguish them.

![A single Chat write fans out to 25 receipts. In the AI SDK run 25 separate writes lead to 25 receipts. Each burst falls within one browser millisecond.](burst.svg)

Read left to right in text order, from code point 13 to 37. Follow each line up from an orange app callback to the green server write that carried its text. The vertical distance is fixed. The server clock starts in the request handler and the browser clock starts before Fetch.

| Server hold | Writes carrying positions 13–37 | App callbacks for those positions | Visible writes over all 48 positions |
| --- | --- | --- | ---: |
| [Chat fixture](../server-writes.json) | 1 at 1,258 ms | [25 at 1,259 ms](../server.json) | 24 |
| [AI SDK UI](server-writes.json) | 2 at 1,257 ms and 23 at 1,258 ms | [25 at 1,259 ms](server.json) | 48 |

In each run the local [scheduler](../../../tools/loopback.js) held positions 13–36 until position 37 was ready. The Chat fixture joined all 25 SSE records in a single write. The [SDK experiment](../../../tools/ai-sdk/mock.js) fed the same scheduled text through a mock model and `ai@7.1.21`. Its serializer returned a separate frame for each text delta. Our Node handler wrote each frame to the response and marked the text after the call returned. It excluded framing and synthetic reasoning from the timing trace.

These were two separate requests. The shared 1,259 ms value was a coincidence. Millisecond rounding or buffering can put several callbacks at the same time. These recordings cannot reveal packet boundaries, prove a proxy buffered data, or measure one-way latency.

## Verify the observation offline

Open **Compare clocks → Server hold** in the [offline viewer](../../../README.md#try-it-offline). At position 13, **Server ×25** shows how many code points shared that write. Now choose **Open 2 files**, select this folder’s [server-writes.json](server-writes.json) and [server.json](server.json) together, and move to position 13. The SDK run shows **Server ×1**. Step through position 37. Both recordings show **App ×1** for each callback.

From the repository root, run the following with Node.js 22 or later. No installed packages, model or network are needed to check the saved data.

```sh
node --test test/stages.test.js
mkdir -p .local
node examples/stages/ai-sdk/draw.js > .local/burst.svg
```

The [test](../../../test/stages.test.js) checks each of the 25 browser timestamps in both files and regenerates the diagram byte for byte. To inspect the two server records directly, look at `events[12]` in [Chat](../server-writes.json) and [AI SDK](server-writes.json). The count in the second column is 25 in Chat and 1 in the SDK recording.

## Follow the same SDK through four conditions

| Condition | Longest server gap | Longest receipt gap | Longest DOM gap | UI wait p95 |
| --- | ---: | ---: | ---: | ---: |
| Steady | [35 ms](steady-writes.json) | [37 ms](steady.json) | 37 ms | 0 ms |
| Server hold | [849 ms](server-writes.json) | [850 ms](server.json) | 850 ms | 0 ms |
| Reader hold | [35 ms](reader-writes.json) | [837 ms](reader.json) | 837 ms | 0 ms |
| UI hold | [35 ms](ui-writes.json) | [35 ms](ui.json) | 847 ms | 747 ms |

In the [offline viewer](../../../README.md#try-it-offline), choose **Compare clocks → Open 2 files** and load both files from one row. Use `align.js` to [check both stages](../#check-both-stages-in-ci) in the terminal.

```sh
node align.js examples/stages/ai-sdk/reader-writes.json examples/stages/ai-sdk/reader.json --point 13
node align.js examples/stages/ai-sdk/ui-writes.json examples/stages/ai-sdk/ui.json --point 13
```

At position 13 the delayed reader produced a +803 ms receipt shift. With the UI hold, the same position waited 815 ms after receipt. The [controlled holds](../#what-changed-in-each-run) make these two causes distinguishable.

## Record a fresh run

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm ci --prefix tools/ai-sdk --ignore-scripts
node tools/loopback.js --ai-sdk --stages
```

The command writes eight JSON files and a comparison SVG under `.local/`. Add `--check` to skip saving and also run the [serializer checks](../../../tools/ai-sdk/check-finish.js). The fixture verifies one encoded frame per serializer chunk before HTTP. The [browser reader](../../../protocol.js) accepts arbitrary splits after transport. Timing and the number of distinct receipt timestamps vary between runs.

This measures a local Node handler and Chromium using a real SDK serializer with synthetic input. There is no provider inference or React rendering in this experiment.
