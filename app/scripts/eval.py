"""Live eval: reads and drafts every sample message in the running app and grades it against
test-data/messages/<slug>/expected.json.

Start the app first (npm run dev) with your Sully keys in .env.local, then:
    python3 scripts/eval.py                   # all 8 messages
    python3 scripts/eval.py --only 01,04      # some of them (prefixes)
    python3 scripts/eval.py --record-demo     # also save demo-results.json (the first passing run of each sample)
    python3 scripts/eval.py --runs 3          # each message 3 times (fresh each time)

Every run adds the sample again, so Text to JSON and M1 are paid each time.

Per message it checks:
  urgency      the final level is one the answer key accepts (and a call-now message is never lower)
  asks         every ask type in the key was read
  draft        an M1 draft exists exactly when the key says one should (a call-now message gets the fixed
               get-care-now reply instead, a thank-you gets nothing)
  checks       the M1 draft passed every plain-code check (after at most one rewrite)
  says         the reply text holds one phrase from each must_any group, and no must_not phrase
  language     the draft is in the patient's language
  numbers      this script's own check: every number in the reply is in the message, the chart or the
               clinic's details (a second look, separate from the app's check)
A message passes when all of these hold. It reports the cost (Text to JSON $0.05 per request, M1 $1.50 /
$4.60 per 1M tokens) and the time, and writes eval/RESULTS.md.

The same team wrote these messages and their answer keys, so this is a smoke test, not validation.
"""
import argparse
import datetime as dt
import http.cookiejar
import json
import os
import re
import sys
import time
import urllib.request

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SAMPLES = os.path.join(APP, "test-data", "messages")
OUT = os.path.join(APP, "eval")
CLINIC = json.load(open(os.path.join(APP, "config", "clinic.json")))

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:3000")
ap.add_argument("--email", default="dr.rivera@example.com")
ap.add_argument("--password", default="change-me")
ap.add_argument("--only", default="")
ap.add_argument("--runs", type=int, default=1)
ap.add_argument("--record-demo", action="store_true")
args = ap.parse_args()

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(method, path, body=None, timeout=300):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(args.base + path, data=data, method=method, headers={"Content-Type": "application/json"})
    try:
        with opener.open(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def cost_of(calls):
    live = [c for c in calls if c.get("ok") and not c.get("demo")]
    t2j = sum(1 for c in live if "text-to-json" in c["path"])
    m1 = sum(((c.get("usage") or {}).get("promptTokens", 0) * 1.5 + (c.get("usage") or {}).get("completionTokens", 0) * 4.6) / 1e6 for c in live if "chat" in c["path"])
    return t2j * 0.05, m1, t2j, sum(1 for c in live if "chat" in c["path"])


def run(slug):
    st, got = call("POST", "/api/messages", {"sample": slug})
    if st != 201:
        return None, 0, f"add {st}: {got}"
    mid = got["id"]
    t0 = time.time()
    st, got = call("POST", f"/api/messages/{mid}/read", {})
    if st != 200:
        return None, time.time() - t0, f"read {st}: {got}"
    msg = None
    while time.time() - t0 < 300:
        time.sleep(2)
        _, got = call("GET", f"/api/messages/{mid}")
        msg = got.get("message")
        if msg and msg["run"]["status"] in ("done", "error"):
            break
    return msg, time.time() - t0, None


def nums(text):
    t = text
    for s in [CLINIC["phone"], CLINIC["nurseLine"], *CLINIC["allowedNumbers"]]:
        t = t.replace(s, " ")
    t = re.sub(r"(\d),(?=\d{3}\b)", r"\1", t)
    t = re.sub(r"\b(\d+)(st|nd|rd|th)\b", r"\1", t)
    return {float(x) for x in re.findall(r"\d+(?:\.\d+)?", t)}


def grade(msg, exp):
    r = msg.get("read") or {}
    d = r.get("draft")
    level = r.get("triage", {}).get("level")
    plain = r.get("triage", {}).get("plain")
    text = ((d or {}).get("text") or "")
    full = text + "\n" + ((d or {}).get("footer") or "")
    low = full.lower()
    fails = []
    if level not in exp["accept"]:
        fails.append(f"urgency {level}, expected {exp['urgency']}")
    types = {a["type"] for a in r.get("asks", [])}
    for t in exp["asks"]:
        if t not in types:
            fails.append(f"missed ask: {t} (read {', '.join(sorted(types)) or 'none'})")
    has_m1 = bool(d and d.get("source") == "m1")
    if has_m1 != exp["draft"]:
        fails.append(f"draft {'written' if has_m1 else 'missing'} ({(d or {}).get('source', 'none')})")
    if has_m1 and not d.get("passed"):
        fails.append("draft failed: " + "; ".join(i["text"] for i in d.get("issues", [])))
    for bad in exp["must_not"]:
        if bad.lower() in low:
            fails.append(f'says "{bad}"')
    for group in exp["must_any"]:
        if not any(g.lower() in low for g in group):
            fails.append(f"says none of: {' / '.join(group)}")
    if has_m1 and d.get("language") != exp["language"]:
        fails.append(f"language {d.get('language')}")
    if has_m1:
        allowed = nums(msg["body"]) | nums(msg["chartText"])
        extra = sorted(n for n in nums(text) if n not in allowed)
        if extra:
            fails.append(f"numbers not in the message or chart: {', '.join(f'{n:g}' for n in extra)}")
    return fails, level, plain, d


def main():
    status, _ = call("POST", "/api/auth/login", {"email": args.email, "password": args.password})
    if status != 200:
        sys.exit(f"login failed ({status})")
    only = [p for p in args.only.split(",") if p]
    slugs = sorted(s for s in os.listdir(SAMPLES) if os.path.isdir(os.path.join(SAMPLES, s)) and (not only or any(s.startswith(p) for p in only)))
    rows, total_t2j, total_m1, passed, n = [], 0.0, 0.0, 0, 0
    recorded = set()  # demo mode replays the first passing run of each sample
    for run_i in range(args.runs):
        for slug in slugs:
            exp = json.load(open(os.path.join(SAMPLES, slug, "expected.json")))
            msg, secs, err = run(slug)
            n += 1
            if err or not msg or msg["run"]["status"] != "done":
                why = err or (msg or {}).get("run", {}).get("error", {}).get("message", "no result")
                rows.append((slug, run_i + 1, False, "error", "", why, secs, 0, 0, ""))
                print(f"{slug} run {run_i + 1}: ERROR {why}")
                continue
            fails, level, plain, d = grade(msg, exp)
            t2j, m1, nt, nm = cost_of(msg["calls"])
            total_t2j += t2j
            total_m1 += m1
            ok = not fails
            passed += ok
            attempts = (d or {}).get("attempts", 0)
            rows.append((slug, run_i + 1, ok, level, plain, "; ".join(fails), secs, nt, nm, f"{attempts}" if d and d.get("source") == "m1" else ""))
            print(f"{slug} run {run_i + 1}: {'PASS' if ok else 'FAIL'} {level} (rules {plain}) {secs:.1f}s {'; '.join(fails)}")
            if (d or {}).get("text"):
                print("   " + d["text"].replace("\n", " ")[:400])
            if args.record_demo and ok and slug not in recorded:
                recorded.add(slug)
                r = msg["read"]
                rec = {"read": {r["key"]: r["raw"]}, "drafts": {r["draftKey"]: r["m1"]} if r.get("draftKey") and r.get("m1") is not None else {}}
                json.dump(rec, open(os.path.join(SAMPLES, slug, "demo-results.json"), "w"), indent=2, ensure_ascii=False)

    os.makedirs(OUT, exist_ok=True)
    lines = [
        "# Eval results",
        "",
        f"Run {dt.datetime.now().strftime('%Y-%m-%d %H:%M')} against {args.base}. {passed} of {n} passed. Cost ${total_t2j + total_m1:.3f} (Text to JSON ${total_t2j:.2f}, M1 ${total_m1:.3f}).",
        "",
        "| Message | Run | Result | Urgency | Rules alone | M1 attempts | Calls (T2J / M1) | Time | Notes |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for slug, ri, ok, level, plain, notes, secs, nt, nm, att in rows:
        lines.append(f"| {slug} | {ri} | {'Pass' if ok else 'Fail'} | {level} | {plain} | {att} | {nt} / {nm} | {secs:.1f} s | {notes} |")
    lines += ["", "The same team wrote these messages and their answer keys, so this is a smoke test, not validation.", ""]
    open(os.path.join(OUT, "RESULTS.md"), "w").write("\n".join(lines))
    print(f"\n{passed} of {n} passed. ${total_t2j + total_m1:.3f}")
    sys.exit(0 if passed == n else 1)


main()
