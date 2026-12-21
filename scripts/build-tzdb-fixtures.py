#!/usr/bin/env python3
"""Regenerate the independent tzdb expectation fixture from compiled zoneinfo.

The expected values are read with Python's standard-library zoneinfo from the
compiled TZif tree produced by the pinned tzdata/tzcode archives. They are
never read from src/timezone-rules.js or src/timezone-rules-data.js.
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, reset_tzpath


def state_at(zone: str, instant: int) -> tuple[int, bool]:
    local = datetime.fromtimestamp(instant, timezone.utc).astimezone(ZoneInfo(zone))
    offset = local.utcoffset()
    dst = local.dst()
    assert offset is not None
    return int(offset.total_seconds()), bool(dst and dst != timedelta(0))


def instant_expected(zone: str, instant: int) -> dict:
    local = datetime.fromtimestamp(instant, timezone.utc).astimezone(ZoneInfo(zone))
    offset = local.utcoffset()
    dst = local.dst()
    assert offset is not None
    return {
        "offsetSeconds": int(offset.total_seconds()),
        "isDst": bool(dst and dst != timedelta(0)),
        "local": local.strftime("%Y-%m-%dT%H:%M:%S"),
    }


def transition_between(zone: str, low: int, high: int) -> int:
    """Find the first instant in (low, high] whose state differs from low."""
    before = state_at(zone, low)
    while high - low > 1:
        middle = (low + high) // 2
        if state_at(zone, middle) == before:
            low = middle
        else:
            high = middle
    assert state_at(zone, high - 1) == before
    assert state_at(zone, high) != before
    return high


def transitions_in_year(zone: str, year: int) -> list[int]:
    start = int(datetime(year, 1, 1, tzinfo=timezone.utc).timestamp())
    end = int(datetime(year + 1, 1, 1, tzinfo=timezone.utc).timestamp())
    # One-hour sampling is independent of the implementation under test.
    step = 3600
    transitions: list[int] = []
    previous = start
    for sample in range(start + step, end + step, step):
        if state_at(zone, sample) != state_at(zone, previous):
            transitions.append(transition_between(zone, previous, sample))
        previous = min(sample, end)
    return transitions


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--zoneinfo-dir", required=True, type=Path)
    parser.add_argument("--fixture", required=True, type=Path)
    parser.add_argument("--release", required=True)
    parser.add_argument("--release-date", required=True)
    parser.add_argument("--release-commit", required=True)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    reset_tzpath([str(args.zoneinfo_dir.resolve())])

    fixture = json.loads(args.fixture.read_text(encoding="utf-8"))
    source = fixture["source"]

    # Force Python to read only the compiled tree supplied by the caller.
    zones_for_transitions = sorted(
        {case["zone"] for case in fixture["transitionCases"]}
        | set(fixture["noTransitionsIn2026"])
    )
    years_by_zone: dict[str, set[int]] = {zone: {2026} for zone in zones_for_transitions}
    for case in fixture["transitionCases"]:
        years_by_zone.setdefault(case["zone"], set()).add(
            datetime.fromisoformat(case["at"].replace("Z", "+00:00")).year
        )

    for fixture_case in fixture["instantCases"]:
        instant = int(
            datetime.fromisoformat(fixture_case["instant"].replace("Z", "+00:00")).timestamp()
        )
        for zone in fixture_case["zones"]:
            fixture_case["zones"][zone] = instant_expected(zone, instant)

    transitions: list[dict] = []
    for zone in zones_for_transitions:
        instants = sorted(
            {
                instant
                for year in years_by_zone[zone]
                for instant in transitions_in_year(zone, year)
            }
        )
        for instant in instants:
            before_offset, before_dst = state_at(zone, instant - 1)
            after_offset, after_dst = state_at(zone, instant)
            transitions.append(
                {
                    "zone": zone,
                    "at": datetime.fromtimestamp(instant, timezone.utc).isoformat(
                        timespec="milliseconds"
                    ).replace("+00:00", "Z"),
                    "before": {
                        "offsetSeconds": before_offset,
                        "isDst": before_dst,
                    },
                    "after": {
                        "offsetSeconds": after_offset,
                        "isDst": after_dst,
                    },
                }
            )
    fixture["transitionCases"] = transitions

    fixture["noTransitionsIn2026"] = [
        zone
        for zone in zones_for_transitions
        if not transitions_in_year(zone, 2026)
    ]

    for check in fixture["rollbackChecks"]:
        before = int(
            datetime.fromisoformat(check["before"].replace("Z", "+00:00")).timestamp()
        )
        after = int(
            datetime.fromisoformat(check["after"].replace("Z", "+00:00")).timestamp()
        )
        check["beforeOffset"] = state_at(check["zone"], before)[0]
        check["afterOffset"] = state_at(check["zone"], after)[0]

    source["release"] = args.release
    source["releaseDate"] = args.release_date
    source["releaseCommit"] = args.release_commit
    source["method"] = (
        "Expected values were generated independently from the pinned "
        "tzdata/tzcode build with Python zoneinfo; they were not generated "
        "with src/timezone-rules.js."
    )

    encoded = json.dumps(fixture, indent=2, ensure_ascii=False) + "\n"
    if args.write:
        args.fixture.write_text(encoded, encoding="utf-8")
        print(
            f"Wrote {args.fixture}: {len(fixture['instantCases'])} instant cases, "
            f"{len(fixture['transitionCases'])} transition cases"
        )
    else:
        print(encoded, end="")


if __name__ == "__main__":
    main()
