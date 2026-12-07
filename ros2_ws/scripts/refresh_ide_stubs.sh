#!/usr/bin/env bash
# Run on the Mac (host). Copies ROS 2 Python sources out of the ros2_arm container into
# ros2_ws/.ros_stubs so Cursor/Pylance can Cmd+click into rclpy, std_msgs, nav2_msgs, ...
set -e
cd "$(dirname "$0")/.."
rm -rf .ros_stubs && mkdir -p .ros_stubs
docker exec ros2_arm bash -c 'cd /opt/ros/humble; for p in rclpy std_msgs geometry_msgs nav_msgs sensor_msgs visualization_msgs action_msgs nav2_msgs builtin_interfaces tf2_ros tf2_msgs unique_identifier_msgs rcl_interfaces rosgraph_msgs lifecycle_msgs; do for d in lib/python3.10/site-packages local/lib/python3.10/dist-packages; do [ -d $d/$p ] && echo $d/$p; done; done | xargs tar -chf - --exclude="*.so" --exclude="__pycache__"' | tar -xf - -C .ros_stubs
for d in lib/python3.10/site-packages local/lib/python3.10/dist-packages; do [ -d .ros_stubs/$d ] && cp -R .ros_stubs/$d/. .ros_stubs/; done
rm -rf .ros_stubs/lib .ros_stubs/local
# Workspace-built interface packages (rosidl-generated Python). On the host, ros2_ws/install/ only holds
# symlinks to /root/ros2_ws/build/... (dangling on the Mac), so dereference them inside the container.
# Re-run this script after changing a .srv/.msg and rebuilding.
docker exec ros2_arm bash -c 'cd /root/ros2_ws/install; for p in warehouse_interfaces; do d=$p/local/lib/python3.10/dist-packages/$p; [ -d $d ] && echo $d; done | xargs -r tar -chf - --exclude="*.so" --exclude="*.c" --exclude="__pycache__"' | tar -xf - -C .ros_stubs --strip-components=5
echo "stubs refreshed: $(ls .ros_stubs | wc -l) packages"
