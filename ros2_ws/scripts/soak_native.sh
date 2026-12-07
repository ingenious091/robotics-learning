#!/usr/bin/env bash
# Soak test for the native stack: goal -> idle gap -> freshness check, repeated. Run inside ros2_arm as ubuntu.
# Usage: soak_native.sh [rounds=5] [idle_seconds=150]   Log: /tmp/native/soak.log
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42 FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
source /opt/ros/humble/setup.bash
R=${1:-5}; IDLE=${2:-150}; OUT=/tmp/native/soak.log; : > $OUT
GOALS=("-2.0 0.8" "-0.55 -0.55" "-2.0 -0.5" "-2.0 1.5" "0.0 -1.8" "-1.0 1.6" "1.5 0.0")
fresh() { fp=$(timeout 8 ros2 topic echo /local_costmap/published_footprint --once --field header.stamp.sec 2>/dev/null | grep -m1 -E '^[0-9]+$'); now=$(date +%s)
  [[ "$fp" =~ ^[0-9]+$ ]] && echo "lag=$((now-fp))s" || echo "lag=NO_MSG"; }
for i in $(seq 1 $R); do
  set -- ${GOALS[$((i % ${#GOALS[@]}))]}
  res=$(timeout 120 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: $1, y: $2}, orientation: {w: 1.0}}}}" 2>&1 | grep -oE "SUCCEEDED|ABORTED|CANCELED|rejected" | head -1)
  echo "$(date +%T) round $i goal($1,$2): ${res:-TIMEOUT} $(fresh)" >> $OUT
  sleep $IDLE
  echo "$(date +%T) round $i after ${IDLE}s idle: $(fresh)" >> $OUT
done
echo "DONE" >> $OUT
