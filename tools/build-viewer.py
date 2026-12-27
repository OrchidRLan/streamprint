"""Build the single-file viewer with the Python standard library only."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
ARCHIVE = DIST / "streamprint.zip"
ENTRY = "streamprint.html"
SAMPLES = {"loopback": ("steady", "server", "ui"), "stories": ("immediate", "frame"),
           "stages": tuple(mode+suffix for mode in ("steady", "server", "reader", "ui")
                           for suffix in ("", "-writes"))}
SCRIPTS = ("examples/pair.js", *(f"examples/{name}/samples.js" for name in SAMPLES),
           "shared/metrics.js", "shared/study.js", "shared/report.js", "shared/print.js",
           "shared/align.js", "shared/alignment-print.js", "recorder.js", "view.js", "clocks.js")


def compact_policies(immediate, frame, sizes):
    # Store the shared arrival times once, then only the exceptions to
    # immediate writes and the list of frame batches.
    events = immediate["received"]
    writes = immediate["committed"]
    if events != frame["received"] or any([n for _, n in row] != sizes for row in (events, writes)):
        raise ValueError("CPU trials must share piece sizes and each policy pair must share arrivals")
    changed = [[i, time] for i, (time, _) in enumerate(writes) if time != events[i][0]]
    return [[time for time, _ in events], changed, frame["committed"]]


def compact_trials(directory, sizes):
    records = [json.loads(line) for line in (directory / "trials.ndjson").read_text(encoding="utf-8").splitlines()]
    if len(records) != 24:
        raise ValueError("Expected 12 complete CPU trials")
    return [compact_policies(a, b, sizes) for a, b in zip(records[::2], records[1::2])]


def compact_clock_trial(directory, sizes):
    # This request has a server trace. Keep it separate from the original
    # CPU example and the 12 repeated trials, even though the text matches.
    def load(name):
        return json.loads((directory / "aligned" / f"{name}.json").read_text(encoding="utf-8"))

    writes = load("server-writes")["events"]
    if [n for _, n in writes] != sizes:
        raise ValueError("CPU server writes must match the generated pieces")
    return [[time for time, _ in writes], compact_policies(load("immediate"), load("frame"), sizes)]


def samples(name):
    # Classic script so the source viewer can open through file:// as well.
    directory = ROOT / "examples" / name
    pairs = {key: json.loads((directory / f"{key}.json").read_text(encoding="utf-8"))
             for key in SAMPLES[name]}
    if name == "stories" and pairs["immediate"]["received"] != pairs["frame"]["received"]:
        raise ValueError("The two DOM policies must share one receipt timeline")
    result = f"window.{name}=" + json.dumps(pairs, separators=(",", ":")) + "\n"
    if name == "stories":
        sizes = [size for _, size in pairs["immediate"]["received"]]
        trials = compact_trials(directory, sizes)
        result += "window.storyTrials=" + json.dumps(trials, separators=(",", ":")) + "\n"
        clock = compact_clock_trial(directory, sizes)
        result += "window.clockTrial=" + json.dumps(clock, separators=(",", ":")) + "\n"
    return result


def build():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    tags = re.findall(r'<script src="([^"]+)"></script>', html)
    if tuple(tags) != SCRIPTS:
        raise ValueError("Check the list and order of scripts before packaging")

    hashes = []
    for name in SCRIPTS:
        source = (ROOT / name).read_text(encoding="utf-8")
        if "</script" in source.lower():
            raise ValueError(f"{name} contains a closing script tag")
        digest = base64.b64encode(hashlib.sha256(source.encode()).digest()).decode()
        hashes.append(f"'sha256-{digest}'")
        html = html.replace(f'<script src="{name}"></script>', f"<script>{source}</script>")

    # Rasterize only locally generated SVG blobs. Network sources remain blocked.
    policy = ("default-src 'none'; base-uri 'none'; form-action 'none'; "
              "img-src blob:; style-src 'unsafe-inline'; script-src " + " ".join(hashes))
    charset = '<meta charset="utf-8">'
    if html.count(charset) != 1:
        raise ValueError("Missing unique charset declaration")
    meta = f'<meta http-equiv="Content-Security-Policy" content="{policy}">'
    return html.replace(charset, charset + "\n" + meta).encode()


def package(content):
    # ZIP_STORED and fixed metadata keep bytes identical across machines.
    out = io.BytesIO()
    info = ZipInfo(ENTRY, date_time=(1980, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    with ZipFile(out, "w") as archive:
        archive.writestr(info, content)
    return out.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify the tracked ZIP without writing files")
    args = parser.parse_args()
    for name in SAMPLES:
        sample_path = ROOT / "examples" / name / "samples.js"
        if args.check:
            if sample_path.read_text(encoding="utf-8") != samples(name):
                raise SystemExit("Embedded samples are stale. Run python3 tools/build-viewer.py")
        else:
            sample_path.write_text(samples(name), encoding="utf-8")
    content = build()
    data = package(content)
    if args.check:
        if not ARCHIVE.is_file() or ARCHIVE.read_bytes() != data:
            raise SystemExit("Viewer ZIP is stale. Run python3 tools/build-viewer.py")
    else:
        DIST.mkdir(exist_ok=True)
        (DIST / ENTRY).write_bytes(content)
        ARCHIVE.write_bytes(data)
    print(f"{ARCHIVE.name}  {len(data)} bytes  SHA-256 {hashlib.sha256(data).hexdigest()}")


if __name__ == "__main__":
    main()
