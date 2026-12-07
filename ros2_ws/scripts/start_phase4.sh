#!/usr/bin/env bash
# Phase 4 stack (container ros2_arm): fake TB3 sim WITH runtime obstacles + Nav2 + foxglove_bridge.
# Same as start_native.sh (wall time, UDP-only DDS, localhost-only) but runs tools/fake_tb3_sim_dyn.py.
#
#   docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh
#
# Optional environment overrides:
#   PARAMS=/root/ros2_ws/config/nav2_params.yaml   Nav2 params file (params are read only at startup)
#   SCENARIO=/root/ros2_ws/scenarios/s1_box_in_gap.yaml   obstacles loaded at sim start ('' = none)
#   KILL_STALE=1  FOXGLOVE=1  LOG_DIR=/tmp/native  ROS_DOMAIN_ID=42   (change for side-by-side tests)
source /opt/ros/humble/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=${ROS_DOMAIN_ID:-42}
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
PARAMS=${PARAMS:-/root/ros2_ws/config/nav2_params.yaml}
SCENARIO=${SCENARIO:-}
L=${LOG_DIR:-/tmp/native}; mkdir -p "$L"

if [ "${KILL_STALE:-1}" = 1 ]; then
  pgrep -f "[f]ake_tb3_sim|[c]omponent_container|[f]oxglove_bridge|[r]os2 launch" | xargs -r kill -9
  sleep 1
fi
: > "$L/nav2.log"
SIM_ARGS=(-p map_yaml:=/root/ros2_ws/maps/tb3_world.yaml)
[ -n "$SCENARIO" ] && SIM_ARGS+=(-p "scenario:=$SCENARIO")   # an empty value breaks rcl arg parsing
nohup python3 /root/ros2_ws/tools/fake_tb3_sim_dyn.py --ros-args "${SIM_ARGS[@]}" > "$L/sim.log" 2>&1 &
sleep 3
nohup ros2 launch nav2_bringup bringup_launch.py map:=/root/ros2_ws/maps/tb3_world.yaml \
  params_file:="$PARAMS" use_sim_time:=false > "$L/nav2.log" 2>&1 &
if [ "${FOXGLOVE:-1}" = 1 ]; then
  nohup ros2 run foxglove_bridge foxglove_bridge --ros-args -p port:=8765 > "$L/fox.log" 2>&1 &
fi
until grep -q "lifecycle_manager_navigation.*Managed nodes are active" "$L/nav2.log"; do sleep 2; done
echo "phase4 stack ready: Nav2 active, dynamic sim up (params: $PARAMS, scenario: ${SCENARIO:-none})"
[ "${FOXGLOVE:-1}" = 1 ] && echo "Foxglove ws://localhost:8766 (add a 3D panel; topic /sim/obstacles shows the unmapped obstacles)"
