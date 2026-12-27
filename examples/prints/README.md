# Four seconds inside a pause

Follow the moving tick clockwise. Each outer dot marks an arrival. A line reaches the inner ring when the page writes that text. Watch the two prints halfway through.

<p align="center">
  <a href="server-replay.svg"><img width="49%" src="server-replay.svg" alt="Server hold. At halfway the hand sweeps through an empty area and no lines are in progress."/></a>
  <a href="ui-replay.svg"><img width="49%" src="ui-replay.svg" alt="UI hold. At halfway twelve lines are growing inward. Twenty-four later converge on the same DOM write."/></a>
</p>

**[Server hold](server-replay.svg)** · The server held back part of the response. Halfway through, all 12 arrivals have already reached the DOM.

**[UI hold](ui-replay.svg)** · The app kept receiving text. Halfway through, 24 code points have arrived and only 12 have reached the DOM. At 1,252 ms in the recording, the page appends 24 waiting code points and the next arrival together. The lines converge on one orange dot.

The [two recordings](../loopback) used the same 48 synthetic code points. The prints stretch 1,628 ms and 1,623 ms respectively to four seconds. The hand moves at a constant rate. A curved line grows along its path from the measured receipt to the measured DOM write. The shape in between is an illustration. Rim bars appear at the end of each of 288 intervals and show the largest queue in that interval. Statistics summarize the whole recording.

## Six frames of a CPU model

<p align="center">
  <a href="cpu-replay.svg"><img width="56%" src="cpu-replay.svg" alt="Six groups of blue arrival lines end in six orange dots. The peak queue reaches 116 code points."/></a>
</p>

**[CPU frame batching](cpu-replay.svg)** · A [small model running locally](../stories) produced 256 pieces. The page combined them into six DOM writes over a 97 ms recording. The print samples 128 of 565 code points. Lines can overlap. Use the [offline viewer](../../README.md#try-it-offline) for exact queue counts.

## Replay or regenerate

In the [offline viewer](../../README.md#try-it-offline), choose **UI hold → Poster → Play 4 s**. Compare the halfway view below with **Server hold**. The twelve lines still growing inward show the text waiting for a DOM write.

![Two seconds into UI hold, 24 arrivals are visible on the outer ring and 12 writes on the inner ring.](halfway.png)

**Stop** or a palette change restores the finished print. Press **Play 4 s** again for another pass. The main timeline stays put. **Replay SVG** saves the animation. **SVG** and **PNG** save the completed print even during playback. With reduced motion enabled, the preview says **Motion off** and you can still save a replay. Recordings with zero duration offer stills only.

The SVGs play once. For a fresh start, download the SVG and open it in a browser. Reload to replay. Reduced motion, print media and viewers without CSS animation show the finished poster. The files contain no scripts or external assets.

Run these commands at the repository root with Node.js 22 or newer. Use your own **Save pair** JSON in place of any sample. Omit `--replay` for a [static print](ui.svg).

```sh
mkdir -p .local
node print.js examples/loopback/server.json --replay > .local/server-replay.svg
node print.js examples/loopback/ui.json --replay > .local/ui-replay.svg
node print.js examples/stories/frame.json --replay --paper > .local/cpu-replay.svg
node --test test/print.test.js
```

The [browser checks](../../tools/check-replay.cjs) inspect the animations at fixed positions, including one recorded millisecond before and after the batch at 1,252 ms. They also verify the reduced-motion fallback in Chromium, Firefox and WebKit.
