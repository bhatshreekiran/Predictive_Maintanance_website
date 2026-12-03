"""
Motor Vibration Data Generator for cogxar
Simulates 30 days of realistic industrial 10-second vibration telemetry.

Physics & Operational Features:
- 11 kW continuous duty 3-phase induction motor
- Base vibration: ~1.4 mm/s RMS (ISO 10816-3 Class 1 Group 2 acceptable/good)
- Shift patterns: 2 shifts/day (06:00-14:00, 14:00-22:00) with warm-up transients
- Progressive bearing degradation from Day 18 onwards
- Random load variations, operational spikes, and simulated power outages
- Analog Physical AI 4-bit tag (0-15, DEMO ONLY)

Usage:
  python motor_vibration_generator.py csv [--days 30] [--out data]
  python motor_vibration_generator.py upload [--out data]
  python motor_vibration_generator.py live [--out data]
"""

import argparse
import csv
import json
import math
import os
import random
import statistics
import time
from datetime import datetime, timedelta, timezone

MACHINE = "motor-01"
STEP = 10                  # seconds per sample
BASE_RPM = 1480
WARN = 2.80                # mm/s RMS (ISO boundary C)
ALARM = 4.50               # mm/s RMS (ISO boundary D)
RUN_TH = 0.50              # mm/s RMS run threshold
DEGRADE_FROM_DAY = 18


class Model:
    def __init__(self, t0: datetime):
        self.t0 = t0
        self.rng = random.Random(42)
        self.state = "STOP"
        self.state_since = t0
        self.v_last = 0.08
        self.temp_k = 0.0

    def sample(self, t: datetime):
        dt = (t - self.t0).total_seconds()
        day = dt / 86400.0
        dow = t.weekday()                                            # 0=Mon, 6=Sun
        hour = t.hour + t.minute / 60.0

        # Operating schedule: Mon-Sat, two shifts: 06:00-14:00 and 14:00-22:00
        # Sunday: weekly preventive maintenance run 10:00-12:00
        if dow == 6:
            scheduled_run = 10.0 <= hour < 12.0
        else:
            scheduled_run = 6.0 <= hour < 22.0

        # Random failure/outage on Day 23 (unplanned downtime 4.5 hours)
        if 23.0 <= day < 23.1875:
            scheduled_run = False

        if scheduled_run and self.state != "RUN":
            self.state = "RUN"
            self.state_since = t
        elif not scheduled_run and self.state != "STOP":
            self.state = "STOP"
            self.state_since = t

        state_sec = (t - self.state_since).total_seconds()

        if self.state == "STOP":
            # Cooldown exponential decay to sensor noise floor (0.05-0.12 mm/s)
            target = 0.08 + self.rng.gauss(0, 0.015)
            v = max(0.04, self.v_last * math.exp(-state_sec / 180.0) + target * (1.0 - math.exp(-state_sec / 180.0)))
            self.v_last = v
            return round(v, 3), False, state_sec

        # Motor running:
        # Base healthy level: 1.35 - 1.45 mm/s
        base = 1.38 + 0.04 * math.sin(dt / 3600.0)

        # Thermal warm-up transient in first 30 minutes
        warmup = 0.18 * math.exp(-state_sec / 900.0)

        # Bearing degradation after Day 18 (quadratic acceleration of defect frequency harmonics)
        defect = 0.0
        if day > DEGRADE_FROM_DAY:
            d = (day - DEGRADE_FROM_DAY) / (30.0 - DEGRADE_FROM_DAY)
            defect = 1.85 * (d ** 2) + 0.40 * (d ** 4)

        # Random load swings & intermittent shock events (0.5% chance)
        load_swing = 0.12 * math.sin(dt / 140.0) * math.cos(dt / 37.0)
        spike = self.rng.uniform(0.6, 1.4) if self.rng.random() < 0.005 else 0.0

        noise = self.rng.gauss(0, 0.035)
        v = base + warmup + defect + load_swing + spike + noise
        v = max(RUN_TH + 0.1, v)
        self.v_last = v
        return round(v, 3), True, state_sec


def write_csv(path: str, headers: list[str], rows: list):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(headers)
        w.writerows(rows)


def make_alerts(rows: list):
    alerts = []
    alert_id = 1
    last_warn = datetime.min.replace(tzinfo=timezone.utc)
    last_alarm = datetime.min.replace(tzinfo=timezone.utc)
    cooldown = timedelta(minutes=30)

    for t, v, run, _ in rows:
        if not run:
            continue
        if v >= ALARM and (t - last_alarm) > cooldown:
            alerts.append((t, "critical", f"Vibration {v:.2f} mm/s exceeded ALARM limit ({ALARM} mm/s)", v))
            last_alarm = t
            last_warn = t
            alert_id += 1
        elif v >= WARN and (t - last_warn) > cooldown and (t - last_alarm) > cooldown:
            alerts.append((t, "warning", f"Vibration {v:.2f} mm/s exceeded WARNING limit ({WARN} mm/s)", v))
            last_warn = t
            alert_id += 1
    return alerts


def generate(days: int = 30, out: str = "data"):
    t0 = datetime.now(timezone.utc) - timedelta(days=days)
    t0 = t0.replace(minute=0, second=0, microsecond=0)
    m = Model(t0)
    total = int((days * 86400) / STEP)
    rng = random.Random(7)
    skip = set()
    for _ in range(8):
        s = rng.randrange(total)
        skip.update(range(s, s + rng.randint(6, 40)))
    if days > 17:
        s = 17 * 8640 + 1080
        skip.update(range(s, s + 270))                           # one 45-minute outage
    rows, written = [], []
    for i in range(total + 1):
        t = t0 + timedelta(seconds=i * STEP)
        v, run, ss = m.sample(t)                                 # always advance the model
        if i in skip:
            continue
        rows.append((t, v, run, ss))

        # Simulated Analog Physical AI 4-bit tag (0-15, DEMO ONLY)
        # Periodic tag assignments with occasional nulls
        if not run:
            tag_val = 2 if (i % 13 != 0) else None
        elif v >= ALARM:
            tag_val = 14 if (i % 11 != 0) else None
        elif v >= WARN:
            tag_val = 6 if (i % 9 != 0) else None
        else:
            tag_val = (i // 40) % 16 if (i % 15 != 0) else None

        written.append((MACHINE, t.strftime("%Y-%m-%dT%H:%M:%SZ"), v, tag_val if tag_val is not None else ""))

    healthy = [v for t, v, run, ss in rows if run and ss > 60 and (t - t0).days < DEGRADE_FROM_DAY - 2]
    write_csv(f"{out}/readings.csv", ["machine_id", "ts", "vib_rms", "tag"], written)
    write_csv(f"{out}/machines.csv",
              ["id", "name", "type", "rated_power_kw", "warn_limit", "alarm_limit",
               "run_threshold", "baseline_mean", "baseline_std"],
              [[MACHINE, "Motor 01", "motor", 11, WARN, ALARM, RUN_TH,
                round(statistics.mean(healthy), 3), round(statistics.pstdev(healthy), 3)]])
    alerts = make_alerts(rows)
    write_csv(f"{out}/alerts.csv", ["machine_id", "ts", "severity", "reason", "value"],
              [[MACHINE, t.strftime("%Y-%m-%dT%H:%M:%SZ"), s, r, v] for t, s, r, v in alerts])
    json.dump({"t0": t0.isoformat()}, open(f"{out}/t0.json", "w"))
    run_pct = 100 * sum(1 for r in rows if r[1] >= RUN_TH) / len(rows)
    print(f"{len(written)} readings, {len(alerts)} alerts, running {run_pct:.0f}% of the time, "
          f"healthy baseline {statistics.mean(healthy):.2f} mm/s")


def _headers():
    key = os.environ["SUPABASE_SERVICE_KEY"]
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def upload(out):
    import requests
    url = os.environ["SUPABASE_URL"]
    for table, upsert in (("machines", True), ("readings", False), ("alerts", False)):
        with open(f"{out}/{table}.csv") as f:
            rows = list(csv.DictReader(f))
        if table == "readings":
            for r in rows:
                if "tag" in r and r["tag"] == "":
                    r["tag"] = None
                elif "tag" in r and r["tag"] is not None:
                    r["tag"] = int(r["tag"])
        h = dict(_headers())
        if upsert:
            h["Prefer"] = "resolution=merge-duplicates"
        for i in range(0, len(rows), 1000):
            r = requests.post(f"{url}/rest/v1/{table}", headers=h, json=rows[i:i + 1000], timeout=60)
            r.raise_for_status()
        print(f"uploaded {len(rows)} rows to {table}")


def live(out):
    import requests
    url = os.environ["SUPABASE_URL"]
    t0 = datetime.fromisoformat(json.load(open(f"{out}/t0.json"))["t0"])
    m = Model(t0)
    print("live feed running, Ctrl+C to stop")
    while True:
        now = datetime.now(timezone.utc)
        t = now.replace(microsecond=0) - timedelta(seconds=now.second % STEP)
        v, run, _ = m.sample(t)
        tag_val = 10 if run else 2
        payload = {"machine_id": MACHINE, "vib_rms": v, "tag": tag_val}
        r = requests.post(f"{url}/rest/v1/readings", headers=_headers(), timeout=15, json=payload)
        print(t.isoformat(), v, f"tag={tag_val}", r.status_code)
        time.sleep(STEP - (time.time() % STEP))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["csv", "upload", "live"])
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--out", default="data")
    a = ap.parse_args()
    {"csv": lambda: generate(a.days, a.out), "upload": lambda: upload(a.out), "live": lambda: live(a.out)}[a.mode]()
