#!/usr/bin/env bash
# Quick health check for the Nav2 stack. Works for BOTH setups:
#   - native (ros2_arm, fake sim, wall time, no /clock)  -> uses the wall clock as reference
#   - Gazebo (sim time, /clock present)                  -> uses /clock as reference
# Run inside the container as the user that launched the stack (`ubuntu`) with the same env
# (ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42 FASTRTPS_DEFAULT_PROFILES_FILE=... on ros2_arm).
#
#   ./scripts/nav2_health.sh
#
# Detects the failure mode where the Nav2 local costmap / controller TF buffer silently freezes:
#   - /local_costmap/published_footprint stamp stops following /clock
#   - controller_server then logs: "map" passed to lookupTransform ... does not exist
#   - RViz logs: Message Filter dropping message: frame 'odom' at time <constant>
# If it reports FROZEN: restart Nav2 (and RViz). Do NOT just re-send goals.

set +u
source /opt/ros/humble/setup.bash
set -u

# sim-time mode only when /clock is actually being published
if timeout 4 ros2 topic echo /clock --once >/dev/null 2>&1; then SIMTIME=1; else SIMTIME=0; fi
echo "time source: $([ $SIMTIME = 1 ] && echo '/clock (sim time)' || echo 'wall clock (native fake sim)')"

sec() { timeout 8 ros2 topic echo "$1" --once --field "$2" 2>/dev/null | grep -m1 -E "^-?[0-9.]+$"; }

echo "== processes =="
echo "gzserver:  $(pgrep -c gzserver || true)   gzclient: $(pgrep -c gzclient || true) (should be 0 - it is the main CPU hog)"
echo "nav2 container: $(pgrep -fc component_container_isolated || true)   rviz2: $(pgrep -c -x rviz2 || true)"
echo "hung 'ros2 lifecycle/param get' CLIs (pkill -9 them): $(pgrep -fc 'ros2 (lifecycle|param) ' || true)"
echo "duplicate node names: $(ros2 node list 2>/dev/null | sort | uniq -d | tr '\n' ' ')"

echo "== load =="
cores=$(nproc); load=$(cut -d' ' -f1 /proc/loadavg)
echo "load1=${load} cores=${cores}"
awk -v l="$load" -v c="$cores" 'BEGIN{ if (l > 1.5*c) print "WARN: load > 1.5 x cores -> Nav2 TF/BT timing will degrade" }'

if [ "$SIMTIME" = 1 ]; then
  echo "== sim clock / real-time factor (10 s) =="
  t0=$(date +%s.%N); c0=$(sec /clock clock.sec); sleep 10; t1=$(date +%s.%N); c1=$(sec /clock clock.sec)
  awk -v a="$c0" -v b="$c1" -v t0="$t0" -v t1="$t1" 'BEGIN{ printf "sim advanced %d s in %.1f s wall  (RTF ~ %.2f; want >= 0.8)\n", b-a, t1-t0, (b-a)/(t1-t0) }'
fi

echo "== local costmap TF freshness =="
fp=$(sec /local_costmap/published_footprint header.stamp.sec)
if [ "$SIMTIME" = 1 ]; then ck=$(sec /clock clock.sec); else ck=$(date +%s); fi
if ! [[ "${fp}" =~ ^[0-9]+$ && "${ck}" =~ ^[0-9]+$ ]]; then
  echo "no valid footprint/clock sample yet (Nav2 not active or still starting): fp='${fp}' clock='${ck}'"
else
  lag=$((ck - fp))
  echo "footprint stamp=${fp}s  clock=${ck}s  lag=${lag}s"
  if (( lag > 10 )); then
    echo "RESULT: FROZEN - local costmap/controller TF buffer is dead. Restart Nav2 + RViz."
    exit 1
  fi
fi

echo "== map->odom =="
if timeout 8 ros2 run tf2_ros tf2_echo map odom --ros-args -p use_sim_time:=$([ $SIMTIME = 1 ] && echo true || echo false) 2>&1 | grep -q "At time"; then
  echo "map->odom OK"
else
  echo "map->odom MISSING: set 2D Pose Estimate (AMCL has no initial pose)"
  exit 2
fi
echo "RESULT: OK"
