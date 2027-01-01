"""Replay the savings ledger from the integration's measurements and show where the money comes from.

    cd ems && uv run python -m backtest.ledger /path/to/ems/messung --since 2026-11-16

Reads /config/ems/messung/*.jsonl (copied from HA), books every quarter hour with shadow.advance like the
integration does, and splits the result:

- by action: grid charging (l), hold (h, f), and normal quarter hours with and without a difference in
  content to the shadow battery (the charged or held energy is used up there);
- per day;
- the inverter's own draw at night per setting (measured: import − export − load + discharge − charge).

The replay uses today's model for every day, so it can differ a little from the live ledger, which was
booked by the versions that ran then.
"""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ems import shadow
from ems.core.model import Battery, Tariff

NIGHT_PV_KW = 0.05
MIN_COVERED_S = shadow.MIN_COVERED_S


@dataclass(frozen=True)
class Booked:
    start: str
    action: str
    price_ct: float | None
    saved_ct: float
    diff_before: float
    diff_after: float
    record: dict[str, Any]


def read(folder: Path, since: str | None) -> list[dict[str, Any]]:
    rows = []
    for f in sorted(folder.glob("*.jsonl")):
        if since and f.stem < since:
            continue
        rows += [json.loads(line) for line in f.read_text().splitlines() if line.strip()]
    return rows


def replay(
    records: list[dict[str, Any]], battery: Battery, tariff: Tariff, since: str
) -> tuple[list[Booked], dict]:
    ledger = shadow.new_ledger(since)
    booked = []
    for m in records:
        shadow.roll_day(ledger, m["start"][:10])
        cash, diff = ledger["cash_ct"], ledger["diff_kwh"]
        shadow.advance(ledger, m, battery, tariff)
        booked.append(
            Booked(
                m["start"], m.get("aktion", "n"), m.get("preis_ct"), ledger["cash_ct"] - cash, diff,
                ledger["diff_kwh"], m,
            )
        )  # fmt: skip
    shadow.roll_day(ledger, "9999-12-31")
    return booked, ledger


def by_action(booked: list[Booked]) -> dict[str, tuple[float, int]]:
    out: dict[str, list[float]] = defaultdict(lambda: [0.0, 0])
    for b in booked:
        if b.action == "n":
            key = "n, same content" if abs(b.diff_before) < shadow.SAME_KWH else "n, content differs"
        else:
            key = b.action
        out[key][0] += b.saved_ct
        out[key][1] += 1
    return {k: (v[0], int(v[1])) for k, v in out.items()}


def night_draw(booked: list[Booked]) -> dict[str, tuple[float, int]]:
    """Mean own draw of the inverter (W) at night per setting."""
    out: dict[str, list[float]] = defaultdict(lambda: [0.0, 0])
    for b in booked:
        m = b.record
        if m["pv_kw"] >= NIGHT_PV_KW or m.get("soc_prozent") is None:
            continue
        if m.get("abgedeckt_s", 900) < MIN_COVERED_S or b.action not in ("n", "h", "f", "l"):
            continue
        if b.action == "n":
            key = "n, discharging" if m["akku_entladen_kwh"] > 0.01 else "n, idle"
        elif b.action == "l":
            key = "l, charging" if m["akku_geladen_kwh"] > 0.01 else "l, full"
        else:
            key = b.action
        draw = (
            m["netz_bezug_kwh"] - m["netz_einspeisung_kwh"] - m["last_kw"] / 4
            + m["akku_entladen_kwh"] - m["akku_geladen_kwh"]
        )  # fmt: skip
        out[key][0] += draw
        out[key][1] += 1
    return {k: (v[0] / v[1] * 4000, int(v[1])) for k, v in out.items()}


def report(booked: list[Booked], ledger: dict) -> str:
    total = ledger["cash_ct"] / 100
    lines = [f"saved (cash, without the value of the extra content): {total:.2f} €", "", "by action:"]
    for key, (ct, n) in sorted(by_action(booked).items()):
        lines.append(f"  {key:20} {ct / 100:8.2f} €  ({n} quarter hours)")
    lines += ["", "per day (cash only):"]
    lines += [f"  {d['tag']}  {d['wert']:6.2f} €" for d in ledger["days"]]
    lines += ["", "inverter's own draw at night:"]
    for key, (w, n) in sorted(night_draw(booked).items()):
        lines.append(f"  {key:16} {w:6.0f} W  ({n} quarter hours)")
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", type=Path, help="folder with the measurement files (ems/messung)")
    ap.add_argument("--since", help="first day (YYYY-MM-DD), default: the first file")
    ap.add_argument("--wear", type=float, default=None, help="wear in ct/kWh (default: the model's)")
    ap.add_argument("--feed-in", type=float, default=7.0, help="feed-in compensation in ct/kWh")
    args = ap.parse_args()
    records = read(args.folder, args.since)
    if not records:
        raise SystemExit(f"no measurements in {args.folder}")
    battery = Battery() if args.wear is None else Battery(wear_ct=args.wear)
    since = args.since or records[0]["start"][:10]
    booked, ledger = replay(records, battery, Tariff(feed_in_ct=args.feed_in), since)
    print(report(booked, ledger))


if __name__ == "__main__":
    main()
