#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
"""Speed and quality benchmark of the pinned engine in a real browser (T3 and speed in the spec).

    python3 bench/run.py PHRASES.json --out RESULTS_DIR [--enru 2.1,2.0] [--browser chrome|headless]

PHRASES.json: a JSON list of objects with the Hebrew text and, optionally, a Russian reference
(keys tried: he/source/src/text and ref/reference/ru_ref/target). Results stay in RESULTS_DIR,
never in the repository: the phrases can be private.
Steps, one command: download models if needed (scripts/mirror.py --no-sources), serve the repo
on 127.0.0.1, open the browser on the benchmark page, receive its results, score chrF++
(sacrebleu, word_order=2) when references exist, write results-<enru>.json and summary.md.
--browser chrome runs the installed Google Chrome headless in a temporary profile (no window);
headless uses Playwright Chromium.
"""
import argparse, http.server, json, os, platform, shutil, statistics, subprocess, sys, tempfile, threading, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REL = os.path.join(ROOT, "dist", "release")
CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta", "/usr/bin/google-chrome",
          "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"]
HE_KEYS, REF_KEYS = ("he", "source", "src", "text", "hebrew"), ("ref", "reference", "ru_ref", "target", "ru")


def load_phrases(path):
    data = json.load(open(path, encoding="utf-8"))
    if isinstance(data, dict):
        data = next((v for v in data.values() if isinstance(v, list)), [])
    items = []
    for x in data:
        if isinstance(x, str):
            items.append({"he": x, "ref": None})
            continue
        he = next((x[k] for k in HE_KEYS if isinstance(x.get(k), str)), None)
        if he is None:
            sys.exit(f"no Hebrew text in item with keys {sorted(x)}; expected one of {HE_KEYS}")
        items.append({"he": he, "ref": next((x[k] for k in REF_KEYS if isinstance(x.get(k), str)), None)})
    return items


def ensure_models(enru_versions):
    man = os.path.join(REL, "manifest.json")
    if not os.path.exists(man):
        subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "mirror.py"), "--repo", "local/local",
                        "--tag", "local", "--no-sources"], check=True)
    pairs = json.load(open(man))["pairs"]
    def files(f, t, v):
        p = next(p for p in pairs if (p["from"], p["to"], p["version"]) == (f, t, v))
        return {x["type"]: "/dist/release/" + x["asset"] for x in p["files"]}
    return {v: {"heen": files("he", "en", "1.0"), "enru": files("en", "ru", v)} for v in enru_versions}


def run_once(config, browser):
    box = {}
    done = threading.Event()

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=ROOT, **k)

        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path.startswith("/bench-config.json"):
                body = json.dumps(config).encode()
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            super().do_GET()

        def do_POST(self):
            if self.path == "/result":
                box["r"] = json.loads(self.rfile.read(int(self.headers["content-length"])))
                self.send_response(204)
                self.end_headers()
                done.set()

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/bench/index.html"
    proc = None
    if browser == "chrome":
        # the installed Chrome, headless, in a throwaway profile: no window, the user's profile untouched
        exe = next((c for c in CHROME if os.path.exists(c)), None) or sys.exit("Google Chrome not found")
        profile = tempfile.mkdtemp(prefix="bench-chrome-")
        proc = subprocess.Popen([exe, "--headless=new", f"--user-data-dir={profile}", "--no-first-run",
                                 "--no-default-browser-check", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        proc = subprocess.Popen(["node", "-e", HEADLESS, url])
    ok = done.wait(timeout=1800)
    srv.shutdown()
    if proc and browser == "chrome":
        proc.terminate()
        proc.wait(timeout=60)
        shutil.rmtree(profile, ignore_errors=True)
    elif proc:
        proc.wait(timeout=60)
    if not ok:
        sys.exit("no result from the browser within 30 minutes")
    return box["r"]


HEADLESS = r"""
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(process.argv[1]);
  await p.waitForFunction(() => document.title === 'DONE', null, { timeout: 1800000 });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
"""


def score(items, outs):
    try:
        from sacrebleu.metrics import CHRF
    except ImportError:
        return None
    pairs = [(o, i["ref"]) for o, i in zip(outs, items) if i["ref"]]
    if not pairs:
        return None
    ch = CHRF(word_order=2)
    per = [ch.sentence_score(h, [r]).score for h, r in pairs]
    return {"chrf_pp_mean": round(statistics.mean(per), 2), "n": len(per), "per_phrase": [round(x, 1) for x in per]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("phrases")
    ap.add_argument("--out", required=True)
    ap.add_argument("--enru", default="2.1,2.0")
    ap.add_argument("--browser", choices=("chrome", "headless"), default="headless")
    a = ap.parse_args()
    if os.path.commonpath([os.path.abspath(a.out), ROOT]) == ROOT:
        sys.exit("--out must be outside the repository: the phrases can be private")
    os.makedirs(a.out, exist_ok=True)
    items = load_phrases(a.phrases)
    versions = [v.strip() for v in a.enru.split(",") if v.strip()]
    files = ensure_models(versions)
    lines = [f"# Benchmark {time.strftime('%Y-%m-%d %H:%M')}", f"phrases: {len(items)} from {os.path.basename(a.phrases)}",
             f"machine: {platform.platform()} {platform.machine()}", ""]
    for v in versions:
        r = run_once({"enru": v, "files": files[v], "phrases": [i["he"] for i in items]}, a.browser)
        if not r.get("ok"):
            sys.exit(f"browser run failed for en-ru {v}: {r.get('error')}")
        ms = [x["ms"] for x in r["single"]]
        r["speed"] = {"median_ms": round(statistics.median(ms), 1), "p90_ms": round(sorted(ms)[int(len(ms) * 0.9) - 1], 1),
                      "max_ms": round(max(ms), 1), "batch_ms": round(r["batchMs"], 1),
                      "load_ms": round(r["load"]["totalMs"], 1)}
        r["quality"] = score(items, [x["ru"] for x in r["single"]])
        json.dump(r, open(os.path.join(a.out, f"results-enru{v}.json"), "w"), ensure_ascii=False, indent=1)
        q = r["quality"]
        lines.append(f"en-ru {v}: chrF++ {q['chrf_pp_mean'] if q else 'n/a'} (n={q['n'] if q else 0}); "
                     f"one phrase median {r['speed']['median_ms']} ms, p90 {r['speed']['p90_ms']} ms, "
                     f"max {r['speed']['max_ms']} ms; all {len(items)} at once {r['speed']['batch_ms']} ms; "
                     f"load {r['speed']['load_ms']} ms; {r['userAgent']}; cores {r['cores']}")
        print(lines[-1], flush=True)
    open(os.path.join(a.out, "summary.md"), "w").write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
