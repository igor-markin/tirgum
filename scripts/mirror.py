#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
"""One script for stage 1: engine check, model mirror, source copy, NOTICE, checksums.

    python3 scripts/mirror.py --repo OWNER/NAME --tag TAG [--out dist/release] [--no-sources | --models-only]

Steps, each fails loudly:
 1. engine: the pinned wasm and JS in engine/ match engine/lock.json; the wasm record on
    Remote Settings still has the same hash (warning only, if Mozilla changed it).
 2. models: every file in models/lock.json is downloaded from Mozilla's CDN, checked by size
    and SHA-256, and written as a flat release asset; manifest.json is built from the lock.
 3. sources: mozilla/translations at the wasm's source revision with all inference
    submodules, as one tar.gz, plus SOURCES.txt with every submodule commit.
 4. NOTICE: license texts of the libraries compiled into the wasm, from that source tree.
 5. SHA256SUMS over everything in the output folder.
Nothing is uploaded: scripts/publish.sh does that.
"""
import argparse, hashlib, json, os, shutil, subprocess, sys, tarfile, tempfile, urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RS = "https://firefox.settings.services.mozilla.com/v1"
# Libraries compiled into bergamot-translator.wasm (names found in the binary on 06.12.2026),
# path of each license file inside mozilla/translations at the source revision.
WASM_LIBS = [
    ("bergamot-translator (inference)", "LICENSE"),
    ("Marian NMT (marian-fork)", "inference/marian-fork/LICENSE.md"),
    ("SentencePiece", "inference/marian-fork/src/3rd_party/sentencepiece/LICENSE"),
    ("protobuf-lite (in SentencePiece)", "inference/marian-fork/src/3rd_party/sentencepiece/third_party/protobuf-lite/LICENSE"),
    ("Abseil (in SentencePiece)", "inference/marian-fork/src/3rd_party/sentencepiece/third_party/absl/LICENSE"),
    ("Darts-clone (in SentencePiece)", "inference/marian-fork/src/3rd_party/sentencepiece/third_party/darts_clone/LICENSE"),
    ("intgemm", "inference/marian-fork/src/3rd_party/intgemm/LICENSE"),
    ("yaml-cpp", "inference/marian-fork/src/3rd_party/yaml-cpp/LICENSE"),
    ("spdlog", "inference/marian-fork/src/3rd_party/spdlog/LICENSE"),
    ("Pathie", "inference/marian-fork/src/3rd_party/pathie-cpp/LICENSE"),
    ("CLI11", "inference/marian-fork/src/3rd_party/CLI/LICENSE"),
    ("PHF", "inference/marian-fork/src/3rd_party/phf/LICENSE"),
    ("ssplit-cpp", "inference/3rd_party/ssplit-cpp/LICENSE.md"),
]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def get_json(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def download(url, dest, size, digest):
    if os.path.exists(dest) and os.path.getsize(dest) == size and sha256(dest) == digest:
        return "cached"
    tmp = dest + ".part"
    with urllib.request.urlopen(url, timeout=300) as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f)
    got = (os.path.getsize(tmp), sha256(tmp))
    if got != (size, digest):
        os.remove(tmp)
        sys.exit(f"MISMATCH {url}: got size {got[0]} sha {got[1]}, lock says {size} {digest}")
    os.replace(tmp, dest)
    return "downloaded"


def step_engine(lock):
    for key in ("wasm", "glue"):
        e = lock[key]
        path = os.path.join(ROOT, e["file"])
        got = (os.path.getsize(path), sha256(path))
        if got != (e["size"], e["sha256"]):
            sys.exit(f"engine file {e['file']} does not match engine/lock.json: {got}")
    rec = lock["wasm"]["remote_settings"]
    records = get_json(f"{RS}/buckets/main/collections/{rec['collection']}/records")["data"]
    live = next((r for r in records if r["id"] == rec["record_id"]), None)
    if not live:
        print("WARNING: the wasm record is gone from Remote Settings; our copy stays the reference")
    elif live["attachment"]["hash"] != lock["wasm"]["sha256"]:
        print("WARNING: Mozilla changed the wasm record; review before updating engine/lock.json")
    newer = [r for r in records if r.get("name") == "bergamot-translator"
             and float(r.get("version", 0)) > float(lock["wasm"]["version"])]
    if newer:
        print("NOTE: newer engine on Remote Settings:", [(r["version"], r["release"]) for r in newer])
    print("engine: ok")


def step_models(lock, out, repo, tag):
    base = get_json(RS + "/")["capabilities"]["attachments"]["base_url"]
    manifest = {"schema": 1, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source": "Mozilla translation models (Remote Settings, translations-models), mirrored unchanged",
                "pairs": []}
    for p in lock["pairs"]:
        pair = p["from"] + p["to"]
        entry = {k: p[k] for k in ("from", "to", "version", "ship", "license")}
        entry["files"] = []
        for f in p["files"]:
            asset = f"{pair}-{p['version']}-{f['name']}"
            state = download(base + f["remote_settings"]["location"], os.path.join(out, asset), f["size"], f["sha256"])
            print(f"  {asset}: {state}")
            entry["files"].append({"type": f["type"], "name": f["name"], "asset": asset, "size": f["size"],
                                   "sha256": f["sha256"],
                                   "url": f"https://github.com/{repo}/releases/download/{tag}/{asset}",
                                   "upstream": base + f["remote_settings"]["location"]})
        manifest["pairs"].append(entry)
    with open(os.path.join(out, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=2)
    print("models: ok")


def step_sources(lock, out, work):
    rev = lock["wasm"]["source_revision"]
    src = os.path.join(work, "translations")
    if not os.path.isdir(os.path.join(src, ".git")):
        subprocess.run(["git", "clone", "-q", "--filter=blob:none", "--no-checkout",
                        lock["wasm"]["source_repo"] + ".git", src], check=True)
    git = lambda *a: subprocess.run(["git", "-C", src, *a], check=True, capture_output=True, text=True).stdout
    git("-c", "advice.detachedHead=false", "checkout", "-q", rev)
    git("submodule", "update", "--init", "--recursive", "--depth", "1", "--", "inference")
    status = git("submodule", "status", "--recursive", "--", "inference")
    name = f"engine-src-translations-{rev[:8]}.tar.gz"
    with open(os.path.join(out, "SOURCES.txt"), "w") as fh:
        fh.write(f"Source of engine/bergamot-translator.wasm (bergamot-translator {lock['wasm']['release']}, "
                 f"WASM {lock['wasm']['version']}).\nRepository: {lock['wasm']['source_repo']}\n"
                 f"Revision: {rev}\nArchive: {name} (inference/ with all submodules, LICENSE)\n"
                 f"Build: inference/scripts/build-wasm.py\n\nSubmodules:\n{status}")
    with tarfile.open(os.path.join(out, name), "w:gz") as tar:
        def no_git(t):
            return None if os.path.basename(t.name) == ".git" else t
        for item in ("LICENSE", "inference"):
            tar.add(os.path.join(src, item), arcname=f"translations-{rev[:8]}/{item}", filter=no_git)
    print("sources: ok")
    return src


def step_notice(src, out):
    parts = ["Third-party software in this extension.\n",
             "The translation engine (engine/bergamot-translator.wasm, engine/bergamot-translator.js) is "
             "bergamot-translator from https://github.com/mozilla/translations, MPL-2.0. Source: see SOURCES.txt "
             "in the release of the model mirror.\n",
             "Translation models are Mozilla's, MPL-2.0, downloaded on request from this project's releases.\n"]
    missing = []
    for lib, rel in WASM_LIBS:
        path = os.path.join(src, rel)
        if not os.path.exists(path):
            missing.append(rel)
            continue
        with open(path, encoding="utf-8", errors="replace") as fh:
            parts.append(f"\n{'=' * 72}\n{lib}\n{rel}\n{'=' * 72}\n{fh.read().strip()}\n")
    if missing:
        sys.exit("license files not found: " + ", ".join(missing))
    text = "".join(parts)
    for dest in (os.path.join(out, "NOTICE"), os.path.join(ROOT, "NOTICE")):
        with open(dest, "w") as fh:
            fh.write(text)
    print("notice: ok")


def step_sums(out):
    names = sorted(n for n in os.listdir(out) if n != "SHA256SUMS" and not n.endswith(".part"))
    with open(os.path.join(out, "SHA256SUMS"), "w") as fh:
        for n in names:
            fh.write(f"{sha256(os.path.join(out, n))}  {n}\n")
    total = sum(os.path.getsize(os.path.join(out, n)) for n in names)
    print(f"sums: {len(names)} files, {total / 1e6:.1f} MB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--out", default=os.path.join(ROOT, "dist", "release"))
    ap.add_argument("--work", default=os.path.join(ROOT, "dist", "work"))
    ap.add_argument("--no-sources", action="store_true")
    ap.add_argument("--models-only", action="store_true",
                    help="only model files, manifest.json and SHA256SUMS (for the public model mirror)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    os.makedirs(a.work, exist_ok=True)
    engine = json.load(open(os.path.join(ROOT, "engine", "lock.json")))
    models = json.load(open(os.path.join(ROOT, "models", "lock.json")))
    if not a.models_only:
        step_engine(engine)
        for n in ("bergamot-translator.wasm", "bergamot-translator.js", "lock.json"):
            shutil.copy(os.path.join(ROOT, "engine", n), os.path.join(a.out, "engine-" + n))
    step_models(models, a.out, a.repo, a.tag)
    if not (a.no_sources or a.models_only):
        step_notice(step_sources(engine, a.out, a.work), a.out)
    step_sums(a.out)


if __name__ == "__main__":
    main()
