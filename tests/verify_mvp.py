#!/usr/bin/env python3
"""BL-047 verify_mvp.py — runs app.js core logic under node + static checks. Exit 0 = all pass."""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0


def check(name, cond, info=""):
    global passed, failed
    if cond:
        passed += 1
        print("PASS", name)
    else:
        failed += 1
        print("FAIL", name, info)


def node(expr):
    js = "const C=require(%s);console.log(JSON.stringify(%s));" % (json.dumps(os.path.join(ROOT, "app.js")), expr)
    r = subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        raise RuntimeError(r.stderr)
    return json.loads(r.stdout)


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


BASE = ("{months:3,monthlyHours:20,grant:false,A:{total:632500,down:0,n:1,apr:8.5},"
        "B:{fee:6980,lessonsPerMonth:4,lessonMin:25},C:{fee:3278,minPerDay:30},D:{books:7500,exams:1,examFee:7810}}")

# T01 一括＋給付金上限
a = node("C.calcCoaching({total:632500,down:0,n:1,apr:8.5,grant:true})")
check("T01 grant capped at 100000", a["grant"] == 100000, a)
check("T01 net 532500", a["net"] == 532500, a)

# T02 36回分割
b = node("C.calcCoaching({total:632500,down:15000,n:36,apr:8.5,grant:false})")
check("T02 interest ~8.4万円帯", 83000 <= b["interest"] <= 86000, b)
check("T02 gross > lump sum", b["gross"] > 632500, b)

# T03 幽霊受講
r = node("C.calcRoutes({months:3,monthlyHours:0,grant:false,A:{total:0,down:0,n:1,apr:0},"
         "B:{fee:6980,lessonsPerMonth:4,lessonMin:25},C:{fee:0,minPerDay:0},D:{books:0,exams:0,examFee:0}})")
rb = [x for x in r["routes"] if x["id"] == "B"][0]
check("T03 hours 5", abs(rb["hours"] - 5) < 1e-9, rb)
check("T03 per hour 4188", rb["perHour"] == 4188, rb)
g = node("C.ghostBreakeven({dailyFee:6980,planFee:4880,planCount:8,lessons:4})")
check("T03 recommends count plan", g["countPlanCheaper"] is True and g["annualSaving"] == 25200, g)
check("T03 breakeven floor 11", g["breakEvenFloor"] == 11, g)
g2 = node("C.ghostBreakeven({dailyFee:6980,planFee:4880,planCount:8,lessons:20})")
check("T03b heavy user no switch", g2["countPlanCheaper"] is False, g2)

# T04 特商法
c = node("C.cancelLimit({total:300000,months:3,consumedRatio:40,started:true,daysSinceContract:20})")
check("T04 cap 36000", c["cap"] == 36000, c)
check("T04 refund 144000", c["refund"] == 144000, c)
check("T04 consumed 120000 / remaining 180000", c["consumed"] == 120000 and c["remaining"] == 180000, c)
c2 = node("C.cancelLimit({total:1000000,months:6,consumedRatio:10,started:true,daysSinceContract:5})")
check("T04b cap limited to 50000", c2["cap"] == 50000 and c2["coolingOff"] is True, c2)
c3 = node("C.cancelLimit({total:30000,months:6,consumedRatio:0,started:false,daysSinceContract:''})")
check("T04c under 50k not applicable", c3["applicable"] is False, c3)
c4 = node("C.cancelLimit({total:300000,months:3,consumedRatio:0,started:false,daysSinceContract:3})")
check("T04d pre-start cap 15000", c4["cap"] == 15000 and c4["coolingOff"] is True, c4)

# T05 学習時間0
z = node("C.calcRoutes({months:3,monthlyHours:0,grant:false,A:{total:632500,down:0,n:1,apr:0},"
         "B:{fee:6980,lessonsPerMonth:0,lessonMin:25},C:{fee:3278,minPerDay:0},D:{books:7500,exams:1,examFee:7810}})")
check("T05 no division by zero", all(x["perHour"] is None for x in z["routes"]), z)
check("T05 message", all("算出不可" in x["message"] for x in z["routes"]), z)
check("T05 cheapest null", z["cheapest"] is None, z)

# edge cases
e = node("C.calcRoutes(" + BASE + ")")
check("E01 cheapest exists", e["cheapest"] in "ABCD", e)
e2 = node("C.calcRoutes({months:99,monthlyHours:'abc',grant:true,A:{},B:{},C:{},D:{}})")
check("E02 garbage input safe (months clamp, no NaN)", e2["months"] == 12 and "NaN" not in json.dumps(e2), e2)
check("E03 interest zero when apr 0", node("C.installmentInterest(100000,0,12)") == 0)
check("E04 interest zero lump", node("C.installmentInterest(100000,8.5,1)") == 0)
check("E05 checklist has 188", "188" in node("C.checklist({})"))

# static checks
html, js, css = read("index.html"), read("app.js"), read("style.css")
check("S01 key", "bl047_english_cost_v1" in js)
check("S02 badge on presets", html.count("参考目安（2026年12月時点）") >= 4)
check("S03 no external scripts/CDN", not re.search(r"(src|href)=[\"']https?://", html) and "http" not in css)
check("S04 hotline 188", "188" in html)
check("S05 viewport", 'name="viewport"' in html)
check("S06 no ASP/affiliate links", "a8.net" not in html.lower() and "amazon" not in html.lower())

print("\n%d passed, %d failed" % (passed, failed))
sys.exit(0 if failed == 0 else 1)
