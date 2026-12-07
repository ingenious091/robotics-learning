#!/usr/bin/env bash
# Native arm64 stack (container ros2_arm): fake TB3 sim + Nav2 + foxglove_bridge, wall time (no /clock).
# Run inside ros2_arm as ubuntu:  /root/ros2_ws/scripts/start_native.sh
# GUI: Foxglove on the Mac -> ws://localhost:8766
source /opt/ros/humble/setup.bash
# Isolate from other containers on the Docker network (they share DDS discovery otherwise).
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42
# UDP-only DDS (no shared memory): long-lived /tf subscribers went deaf after idle periods with SHM.
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
pgrep -f "[f]ake_tb3_sim|[c]omponent_container|[f]oxglove_bridge|[r]os2 launch" | xargs -r kill -9
sleep 1
L=/tmp/native; mkdir -p $L
nohup python3 /root/ros2_ws/tools/fake_tb3_sim.py --ros-args -p map_yaml:=/root/ros2_ws/maps/tb3_world.yaml > $L/sim.log 2>&1 &
sleep 3
nohup ros2 launch nav2_bringup bringup_launch.py map:=/root/ros2_ws/maps/tb3_world.yaml \
  params_file:=/root/ros2_ws/config/nav2_params.yaml use_sim_time:=false > $L/nav2.log 2>&1 &
nohup ros2 run foxglove_bridge foxglove_bridge --ros-args -p port:=8765 > $L/fox.log 2>&1 &
until grep -q "lifecycle_manager_navigation.*Managed nodes are active" $L/nav2.log; do sleep 2; done
echo "native stack ready: Nav2 active, Foxglove ws://localhost:8766"
