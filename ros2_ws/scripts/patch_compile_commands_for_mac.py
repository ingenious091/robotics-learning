#!/usr/bin/env python3
"""Rewrite Docker compile_commands.json paths for local macOS IDE use."""

from __future__ import annotations

import json
import sys
from pathlib import Path

DOCKER_WS = "/root/ros2_ws"
DOCKER_ROS = "/opt/ros/humble"


def main() -> int:
    ws = Path(__file__).resolve().parents[1]
    src = ws / "build" / "compile_commands.json"
    dst = ws / "compile_commands.json"
    local_ros = ws / ".ide" / "ros" / "humble"

    if not src.is_file():
        print(f"Missing {src}. Build the workspace in Docker first.", file=sys.stderr)
        return 1

    data = json.loads(src.read_text())
    for entry in data:
        for key in ("directory", "command", "file"):
            if key not in entry:
                continue
            entry[key] = (
                entry[key]
                .replace(DOCKER_WS, str(ws))
                .replace(DOCKER_ROS, str(local_ros))
            )
        if "command" in entry and "-std=c++17" not in entry["command"]:
            entry["command"] = entry["command"].replace(
                "/usr/bin/c++ ", "/usr/bin/c++ -std=c++17 ", 1
            )

    dst.write_text(json.dumps(data, indent=2) + "\n")
    print(f"Wrote {dst} ({len(data)} entries)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
