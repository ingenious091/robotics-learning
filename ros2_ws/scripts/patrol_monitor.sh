#!/usr/bin/env bash
# Wrapper: Phase 5 ground-truth patrol checker with the right ROS env.  Run inside ros2_arm as ubuntu.
#   /root/ros2_ws/scripts/patrol_monitor.sh --tag p51 --stop-after-all --timeout 300
source /opt/ros/humble/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=${ROS_DOMAIN_ID:-42}
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
exec python3 /root/ros2_ws/tools/patrol_monitor.py "$@"
