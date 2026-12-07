#!/usr/bin/env bash
# Start Gazebo (headless, no camera) + Nav2 + RViz in the background, in the safe order.
# Run inside ros2_gui as user ubuntu:  /root/ros2_ws/scripts/start_stack.sh [--rviz]
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
export TURTLEBOT3_MODEL=waffle
export GAZEBO_MODEL_PATH=/opt/ros/humble/share/turtlebot3_gazebo/models:/usr/share/gazebo-11/models
source /opt/ros/humble/setup.bash
/root/ros2_ws/scripts/clean_slate.sh | tail -1
ros2 daemon start >/dev/null 2>&1
: > /tmp/stack_gz.log; : > /tmp/stack_nav2.log
nohup ros2 launch /root/ros2_ws/launch/tb3_world_headless.launch.py > /tmp/stack_gz.log 2>&1 &
until ros2 topic list 2>/dev/null | grep -q '^/scan$'; do sleep 2; done
until grep -q "Successfully spawned" /tmp/stack_gz.log; do sleep 2; done
nohup ros2 launch nav2_bringup bringup_launch.py map:=/root/ros2_ws/maps/tb3_world.yaml \
  params_file:=/root/ros2_ws/config/nav2_params.yaml use_sim_time:=true > /tmp/stack_nav2.log 2>&1 &
until grep -q "lifecycle_manager_navigation.*Managed nodes are active" /tmp/stack_nav2.log; do sleep 2; done
echo "Nav2 active"
# Lightweight GUI: Foxglove on the Mac (see mac_foxglove_tunnel.sh). RViz in VNC is opt-in via --rviz.
nohup ros2 run foxglove_bridge foxglove_bridge --ros-args -p port:=8765 -p use_sim_time:=true > /tmp/stack_fox.log 2>&1 &
echo "foxglove_bridge on :8765"
if [ "$1" = "--rviz" ]; then
  DISPLAY=:1 nohup ros2 run rviz2 rviz2 -d /root/ros2_ws/config/nav2_light.rviz \
    --ros-args -p use_sim_time:=true > /tmp/stack_rviz.log 2>&1 &
  echo "RViz started"
fi
