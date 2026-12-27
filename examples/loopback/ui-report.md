## Streamprint timing report

The longest gap between DOM writes was **846 ms** (406 ms to 1252 ms). The app had text waiting for **812 ms** of that interval.

| Text during that gap | Code points |
| --- | ---: |
| Waiting after all events at 406 ms | 0 |
| Received strictly between the two timestamps | 24 |
| Received at 1252 ms | 1 |

### Full recording

| Track | Updates | Code points | First | Last | Longest gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Receipt | 48 | 48 | 36 ms | 1623 ms | 35 ms |
| DOM write | 24 | 48 | 36 ms | 1623 ms | 846 ms |

First DOM write at **36 ms** · 36 ms to first receipt + 0 ms in the app

Receipt to DOM write per code point · p95 747 ms · max 812 ms

Queue · peak of 24 code points · nonempty for 812 ms

### Through 812 ms

| Track | Updates | Code points | Last |
| --- | ---: | ---: | ---: |
| Receipt | 24 | 24 | 810 ms |
| DOM write | 12 | 12 | 406 ms |

Waiting · 12 code points · oldest wait 372 ms

### Checks · FAIL

| Check | Limit | Observed | Result |
| --- | ---: | ---: | --- |
| `--max-gap-ms` | 200 ms | 35 ms | PASS |
| `--max-ui-p95-ms` | 200 ms | 747 ms | FAIL |

### Reproduce

Run from the Streamprint repository with a local copy of the same recording saved as `trace.json`.

```sh
node report.js trace.json --markdown --at-ms 812 --max-gap-ms 200 --max-ui-p95-ms 200
```
