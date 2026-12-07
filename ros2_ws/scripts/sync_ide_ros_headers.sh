#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${ROS2_IDE_CONTAINER:-ros2_dev}"
WS="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$WS/.ide/ros/humble/include"

mkdir -p "$DEST"
docker cp "${CONTAINER}:/opt/ros/humble/include/." "$DEST"
echo "Synced ROS headers to $DEST"
