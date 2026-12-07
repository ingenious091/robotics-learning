#!/usr/bin/env bash
# Phase 5 stack (container ros2_arm): the Phase 4 stack (dynamic sim + Nav2 + foxglove_bridge)
# + a colcon build of the warehouse_* packages + waypoint markers for Foxglove.
#
#   docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh
#
# Optional environment overrides (everything start_phase4.sh accepts is passed through):
#   PATROL=1            (docker exec -e PATROL=1 ...) also start `ros2 run warehouse_patrol patrol_node` in the background (log: $LOG_DIR/patrol.log)
#   BUILD=0             skip the colcon build
#   PARAMS, SCENARIO, KILL_STALE, FOXGLOVE, LOG_DIR, ROS_DOMAIN_ID   see start_phase4.sh
#   STACK_TIMEOUT=240   seconds to wait for Nav2 to become active
#
# Your node is NOT part of this script by default: you rebuild and rerun it many times, and Nav2
# takes about 30 s to come up. Keep the stack running and restart only the node.
WS=/root/ros2_ws
source /opt/ros/humble/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=${ROS_DOMAIN_ID:-42}
export FASTRTPS_DEFAULT_PROFILES_FILE=$WS/config/fastdds_no_shm.xml
L=${LOG_DIR:-/tmp/native}; mkdir -p "$L"

# 1. Stale application processes (start_phase4.sh only kills sim / Nav2 / foxglove / ros2 launch).
pgrep -f "[p]atrol_node|[p]atrol_monitor" | xargs -r kill -9

# 2. Build the warehouse_* packages (symlink install: Python edits take effect without rebuilding).
PKGS=$(ls "$WS/src" | grep '^warehouse_' | tr '\n' ' ')
if [ "${BUILD:-1}" = 1 ] && [ -n "$PKGS" ]; then
  ( cd "$WS" && colcon build --symlink-install --packages-select $PKGS > "$L/colcon.log" 2>&1 ) || {
    echo "phase5: colcon build FAILED (see $L/colcon.log):"; tail -n 20 "$L/colcon.log"; exit 1; }
fi
[ -f "$WS/install/setup.bash" ] && source "$WS/install/setup.bash"

# New desktop terminals should see the overlay too (the DDS env is already in ~/.bashrc from Phase 3).
grep -q 'ros2_ws/install/setup.bash' ~/.bashrc 2>/dev/null || \
  echo '[ -f /root/ros2_ws/install/setup.bash ] && source /root/ros2_ws/install/setup.bash' >> ~/.bashrc

# 3. The Phase 4 stack (sim with obstacle layer, Nav2, Foxglove). Its own banner goes to a log.
timeout "${STACK_TIMEOUT:-240}" "$WS/scripts/start_phase4.sh" > "$L/stack.out" 2>&1 || {
  echo "phase5: Nav2 did not become active within ${STACK_TIMEOUT:-240}s (see $L/nav2.log, $L/stack.out)"; exit 1; }

# 4. Named-location markers on /patrol/waypoints (tiny node, Foxglove 3D panel).
nohup python3 "$WS/tools/patrol_monitor.py" --markers-only > "$L/markers.log" 2>&1 &

if [ "${PATROL:-0}" = 1 ]; then
  nohup ros2 run warehouse_patrol patrol_node > "$L/patrol.log" 2>&1 &
fi

N=$(grep -c '^  [a-z_]*: *{' "$WS/config/warehouse_waypoints.yaml")
echo "phase5 stack ready: Nav2 active, dynamic sim up, packages built: $(echo ${PKGS:-none}), waypoints: $N (config/warehouse_waypoints.yaml), patrol node: $([ "${PATROL:-0}" = 1 ] && echo running || echo not started)"
[ "${FOXGLOVE:-1}" = 1 ] && echo "Foxglove ws://localhost:8766 (3D panel: /patrol/waypoints shows the named locations, /sim/obstacles the unmapped obstacles)"
echo "Next: ros2 run warehouse_patrol patrol_node    check: /root/ros2_ws/scripts/patrol_monitor.sh --tag NAME --stop-after-all"
