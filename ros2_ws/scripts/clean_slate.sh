#!/usr/bin/env bash
# Kill EVERYTHING ROS/Gazebo/Nav2/RViz related inside ros2_gui so the next launch starts clean.
# Run it inside the container before every fresh session (and after any crash / Ctrl+C that
# did not fully stop a tab):
#
#   cd /root/ros2_ws && ./scripts/clean_slate.sh          # normal
#   ./scripts/clean_slate.sh --deep                       # also delete /tmp crash dumps + launch_params_* files
#
# Why this exists: leftover gzserver / Nav2 containers / rviz2 / hung `ros2 lifecycle get` CLIs
# were the source of duplicate TF publishers, 'map frame does not exist', and the CPU overload
# that froze the Nav2 local costmap TF buffer. Works as `ubuntu` (uses sudo -n for root-owned procs).

set -u
DEEP=0; [[ "${1:-}" == "--deep" ]] && DEEP=1

SUDO=""
if [[ $EUID -ne 0 ]]; then
  if sudo -n true 2>/dev/null; then SUDO="sudo -n"; else echo "note: no passwordless sudo; root-owned leftovers may survive"; fi
fi

# shellcheck disable=SC1091
set +u; source /opt/ros/humble/setup.bash 2>/dev/null; set -u

# Patterns for everything that belongs to a sim session. (Deliberately NOT matching
# Xtigervnc / websockify / mate-* so your browser desktop survives.)
PATTERNS=(
  "ros2 launch"
  "component_container"
  "gzserver"
  "gzclient"
  "robot_state_publisher"
  "spawn_entity"
  "rviz2"
  "teleop_twist_keyboard"
  "slam_toolbox"
  "ros2 (lifecycle|param|topic|node|action|service|run|bag|doctor)"
  "tf2_echo|view_frames"
)

# "[r]os2 launch" matches "ros2 launch" but NOT the pkill/sudo command line that contains the pattern text.
br() { echo "[${1:0:1}]${1:1}"; }

# Never kill ourselves or any ancestor shell (e.g. `docker exec bash -lc "... clean_slate.sh"`).
ANCESTORS=" $$ "
_p=$$
while [[ "$_p" -gt 1 ]]; do _p=$(ps -o ppid= -p "$_p" 2>/dev/null | tr -d ' '); [[ -z "$_p" ]] && break; ANCESTORS+="$_p "; done

# kill_pat <signal> <pattern>: signal every matching pid except our own ancestors
kill_pat() {
  local sig=$1 pat=$2 pid
  for pid in $(pgrep -f -- "$(br "$pat")" 2>/dev/null); do
    [[ "$ANCESTORS" == *" $pid "* ]] && continue
    $SUDO kill "-$sig" "$pid" 2>/dev/null || true
  done
}

cnt() {
  local n=0 pid
  for pid in $(pgrep -f -- "$(br "$1")" 2>/dev/null); do [[ "$ANCESTORS" == *" $pid "* ]] || n=$((n + 1)); done
  echo "$n"
}   # pgrep -c prints 0 AND exits 1 when nothing matches

count_left() {
  local n=0 c
  for p in "${PATTERNS[@]}"; do c=$(cnt "$p"); n=$((n + ${c:-0})); done
  echo "$n"
}

echo "== 1/4 graceful stop (SIGINT to launch files so Nav2 shuts down cleanly) =="
kill_pat INT "ros2 launch"
for _ in $(seq 1 10); do [[ "$(cnt "ros2 launch")" -eq 0 ]] && break; sleep 1; done

echo "== 2/4 force kill everything left =="
for p in "${PATTERNS[@]}"; do kill_pat 9 "$p"; done
sleep 2
# second pass for anything that respawned/lingered (root-owned gzserver is the usual one)
for p in "${PATTERNS[@]}"; do kill_pat 9 "$p"; done
sleep 1

echo "== 3/4 reset ROS 2 daemon + stale DDS shared-memory files =="
ros2 daemon stop >/dev/null 2>&1 || true
if [[ "$(count_left)" -eq 0 ]]; then
  # safe only when no ROS process is alive (they would still be using these)
  $SUDO rm -f /dev/shm/fastrtps_* /dev/shm/sem.fastrtps_* 2>/dev/null || true
else
  echo "   skipped /dev/shm cleanup: ROS processes still alive"
fi
ros2 daemon start >/dev/null 2>&1 || true

if [[ $DEEP -eq 1 ]]; then
  echo "== deep: removing /tmp crash dumps and launch_params_* =="
  $SUDO rm -f /tmp/core /tmp/core.* /tmp/launch_params_* /home/ubuntu/qemu_*.core /home/ubuntu/core 2>/dev/null || true
fi

echo "== 4/4 verify =="
left=$(count_left)
for p in gzserver gzclient component_container rviz2 robot_state_publisher "ros2 (lifecycle|param)"; do
  printf "  %-26s %s\n" "$p" "$(cnt "$p")"
done
echo "  nodes visible on graph:    $(ros2 node list 2>/dev/null | wc -l)"
if [[ "$left" -eq 0 ]]; then
  echo "CLEAN: safe to start Tab 1 (Gazebo)."
else
  echo "NOT CLEAN: $left process(es) still match. Run again, or: ps -eo pid,user,args | grep -E 'gz|ros2|rviz|component'"
  exit 1
fi
