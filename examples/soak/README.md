# How often would a 50 ms gap check fire?

A steady stream on localhost occasionally went quiet for longer than two scheduled updates. The worst gap was **87 ms**. Both requests in that pair still delivered all 120 chunks and 603 code points.

![Longest gap in each of 1,000 concurrent stream pairs. Two steady requests crossed 50 ms. All deliberately held requests crossed it. Hatched areas mark two long intervals between checks.](gaps.svg)

Each dot is one request’s **longest gap between text arrivals**. Read horizontally by the time each pair finished. The scales differ. The dashed line is a hypothetical 50 ms limit, below the entire range of the second plot. Dots can overlap.

| Per-request maximum gap | Min | p50 | p95 | p99 | Max | Over 50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Steady SSE | 26 ms | 27 ms | 28 ms | 29 ms | 87 ms | 2 / 1,000 |
| Held NDJSON | 1,029 ms | 1,032 ms | 1,034 ms | 1,034 ms | 1,035 ms | 1,000 / 1,000 |

The [example CI budget](../../README.md#check-traces-in-ci) would have flagged steady runs 417 and 807, with gaps of 87 and 70 ms. Raising the limit to 200 ms would have flagged only the deliberately held streams in this sample. Try both limits against the same data before choosing a budget for your environment. A gap alone cannot identify the cause.

## Reproduce the comparison offline

From the repository root, use Node.js 22 or newer. The [observations](pairs.ndjson) contain no absolute timestamps. These commands work without installing packages.

```sh
node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 50
node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 200 --json
mkdir -p .local
node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 50 --svg > .local/streamprint-gaps.svg
```

`--try-gap-ms N` counts requests strictly over N milliseconds. Equality passes, as in `report.js --max-gap-ms N`. This is a retrospective count. Exceeding a trial limit leaves the summary command’s exit status at 0. Use the [report CLI](../../README.md#check-traces-in-ci) to enforce a limit in CI.

Percentiles use nearest rank over one maximum per request. At p95 the value is the 950th smallest of the 1,000 maxima for that track. The first wait for text is excluded.

## How the pairs were collected

The [HTTP demo](../../demo.js) starts a temporary server on loopback and sends both requests concurrently. It schedules 120 synthetic text chunks per request, 24 ms apart, with the first at 180 ms. The first response uses SSE. The second holds chunks 37 through 78 for the scheduled release of chunk 79 and uses NDJSON. The planned interval from chunk 36 to chunk 79 is 43 × 24 = 1,032 ms. The server schedule and the wire format both differ, so this comparison cannot rank the protocols.

The sample contains the first 1,000 completed pairs from a local development run. Each check started in a fresh Node process, with a 12-second rest between checks. The median interval between completion timestamps was **15.144 s**. The two unusually long intervals were **315.058 s after pair 719** and **625.690 s after pair 722**. The chart preserves both in elapsed time. The checks cannot establish availability during those breaks.

The schedule in `demo.js` stayed fixed. The client parser evolved during collection, including [a change to timestamp decoded blocks together](https://github.com/OrchidRLan/streamprint/commit/882514d44d36bb9a19c7ccac0a8a651d4fb5781d). Other work ran on the same machine. These measurements show how the checks behaved during development. For release comparisons, repeat on a pinned revision and record the environment. The fixture contains no model inference.

## Collect a fresh sample

This shell example takes about 15 seconds. The first command group stops if any check fails. To use the longer sampling schedule, insert `sleep 12` after each successful check.

```sh
mkdir -p .local
(
  for run in 1 2 3 4 5
  do
    node demo.js --check || exit 1
  done
) > .local/pairs.log && node tools/soak.js .local/pairs.log --try-gap-ms 50
node tools/soak.js .local/pairs.log --relative > .local/pairs.ndjson
node tools/soak.js .local/pairs.ndjson --svg > .local/gaps.svg
```

Use `-` for stdin. The parser accepts one complete `demo.js --check` result per line or the relative NDJSON representation below. Each relative row has the elapsed milliseconds since the first pair finished, followed by steady and held results. Each result contains the chunk count, total Unicode code points and maximum gap in milliseconds.

```json
[0,[120,603,26],[120,603,1032]]
```

`--relative` emits only these numbers. Review them before sharing. The cadence and pauses can reveal patterns of activity. The tool flags intervals above twice the median when at least four pairs are available. These intervals use the computer’s wall clock, which can jump. Receipt gaps use the process’s monotonic clock.

Files are limited to 4 MB and 10,000 pairs. Invalid, incomplete or out-of-order rows, unexpected counts and buffered gaps below the fixture’s 850 ms floor stop analysis with exit code 2. The tool cannot detect a check that left no row. Preserve failures and check process exit codes during collection.
