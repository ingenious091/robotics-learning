#!/usr/bin/env bash
# Wrapper: run Phase 4 scenarios with the right ROS env.  Run inside ros2_arm as ubuntu.
#   /root/ros2_ws/scripts/run_scenarios.sh --tag baseline s0_baseline s1_box_in_gap s2_popup_box
#   /root/ros2_ws/scripts/run_scenarios.sh --compare baseline tuned
source /opt/ros/humble/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=${ROS_DOMAIN_ID:-42}
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
exec python3 /root/ros2_ws/tools/scenario_runner.py "$@"
