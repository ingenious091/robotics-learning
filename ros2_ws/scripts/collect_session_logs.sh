#!/usr/bin/env bash
# Snapshot ROS 2 / Gazebo / Nav2 / RViz logs from inside ros2_gui onto the bind-mounted
# ros2_ws/session_logs/ folder (visible on the Mac host). Run after a failed session,
# before docker rm or full process cleanup.
#
# Usage:
#   ./scripts/collect_session_logs.sh              # auto timestamp dir
#   ./scripts/collect_session_logs.sh my_debug_run   # session_logs/my_debug_run
#
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROS_WS="$(cd "${SCRIPT_DIR}/.." && pwd)"
LABEL="${1:-$(date +%Y-%m-%d_%H%M%S)_postmortem}"
SESSION="${ROS_WS}/session_logs/${LABEL}"
ROS_LOG="${HOME}/.ros/log"

mkdir -p "${SESSION}/ros_launch_logs"

if [[ -f /opt/ros/humble/setup.bash ]]; then
  set +u
  # shellcheck source=/dev/null
  source /opt/ros/humble/setup.bash
  set -u
fi

echo "Collecting session logs -> ${SESSION}"

# --- Ad-hoc logs (if present) ---
for f in /tmp/gazebo.log /tmp/nav2.log "${HOME}/stack.log"; do
  if [[ -f "${f}" ]]; then
    cp -a "${f}" "${SESSION}/$(basename "${f}")"
  fi
done

# --- ROS 2 node logs (Nav2 container, RViz, gzserver helpers) — latest 5 each ---
copy_latest_logs() {
  local glob_pattern="$1"
  local count=0
  while IFS= read -r f; do
    [[ -z "${f}" ]] && break
    cp -a "${f}" "${SESSION}/"
    count=$((count + 1))
    [[ "${count}" -ge 5 ]] && break
  done < <(ls -t ${ROS_LOG}/${glob_pattern} 2>/dev/null || true)
}
copy_latest_logs "component_container_isolated_*.log"
copy_latest_logs "rviz2_*.log"
copy_latest_logs "gzserver_*.log"
copy_latest_logs "robot_state_publisher_*.log"

# --- Latest launch directories (last 3) ---
LAUNCH_DIRS=()
while IFS= read -r dir; do
  [[ -n "${dir}" ]] && LAUNCH_DIRS+=("${dir}")
done < <(ls -dt "${ROS_LOG}"/20* 2>/dev/null | head -3 || true)
for dir in "${LAUNCH_DIRS[@]}"; do
  if [[ -d "${dir}" ]]; then
    base="$(basename "${dir}")"
    cp -a "${dir}" "${SESSION}/ros_launch_logs/${base}"
  fi
done

# --- Process + graph snapshot ---
{
  echo "=== collected at $(date -Iseconds 2>/dev/null || date) ==="
  echo "=== hostname $(hostname) ==="
  echo ""
  echo "=== pgrep gzserver ==="
  pgrep -a gzserver || echo "(none)"
  echo "=== pgrep gzclient ==="
  pgrep -a gzclient || echo "(none)"
  echo "=== pgrep robot_state_publisher ==="
  pgrep -a -f robot_state_publisher/robot_state || echo "(none)"
  echo "=== pgrep component_container ==="
  pgrep -a -f component_container || echo "(none)"
  echo "=== pgrep rviz2 ==="
  pgrep -a rviz2 || echo "(none)"
  echo ""
  echo "=== ros2 node list ==="
  ros2 node list 2>&1 || true
  echo ""
  echo "=== duplicate node names ==="
  ros2 node list 2>/dev/null | sort | uniq -d || true
  echo ""
  echo "=== ros2 topic list (clock, map, tf, scan) ==="
  ros2 topic list 2>/dev/null | grep -E '^/clock$|^/map$|^/tf$|^/scan$' || true
} > "${SESSION}/processes_and_graph.txt"

# --- One-shot params (when nodes exist) ---
{
  for n in amcl controller_server map_server; do
    echo -n "/${n} use_sim_time: "
    ros2 param get "/${n}" use_sim_time 2>&1 || echo "(node missing)"
  done
} > "${SESSION}/use_sim_time.txt" 2>&1 || true

# --- Error summary from copied Nav2 logs ---
SUMMARY="${SESSION}/error_summary.txt"
count_matches() {
  grep -c "$1" "$2" 2>/dev/null || true
}
{
  echo "Error grep summary (component_container logs in ${SESSION})"
  echo "Generated: $(date -Iseconds 2>/dev/null || date)"
  echo ""
  shopt -s nullglob
  for f in "${SESSION}"/component_container_isolated_*.log; do
    echo "========== $(basename "${f}") =========="
    echo "Transform data too old: $(count_matches "Transform data too old" "${f}")"
    echo "Failed to make progress: $(count_matches "Failed to make progress" "${f}")"
    echo "Goal failed: $(count_matches "Goal failed" "${f}")"
    echo "set the initial pose: $(count_matches "set the initial pose" "${f}")"
    echo "Invalid frame ID map: $(count_matches 'Invalid frame ID "map"' "${f}")"
    echo "Behavior Tree tick rate exceeded: $(count_matches "Behavior Tree tick rate" "${f}")"
    echo "Sample TF mismatch (last 3 unique Data/Transform lines):"
    grep -E "Data time:|Transform time:" "${f}" 2>/dev/null | sort -u | tail -3 || true
    echo ""
  done
  for f in "${SESSION}"/rviz2_*.log; do
    echo "========== $(basename "${f}") =========="
    echo "queue is full: $(count_matches "queue is full" "${f}")"
    echo "earlier than transform cache: $(count_matches "earlier than all the data in the transform cache" "${f}")"
    echo ""
  done
  shopt -u nullglob
} > "${SUMMARY}"

echo "Done."
echo "  Session folder: ${SESSION}"
echo "  Start with:     ${SUMMARY}"
echo "  Host path:      ros2_ws/session_logs/${LABEL}/"
