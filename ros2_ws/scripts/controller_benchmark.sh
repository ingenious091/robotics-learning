#!/usr/bin/env bash
# Run controller A/B metrics (see tools/controller_benchmark.py). Inside ros2_arm as ubuntu.
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
source /opt/ros/humble/setup.bash
exec python3 /root/ros2_ws/tools/controller_benchmark.py "$@"
