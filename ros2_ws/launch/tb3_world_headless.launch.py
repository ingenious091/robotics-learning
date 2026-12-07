#!/usr/bin/env python3
"""TurtleBot3 world WITHOUT gzclient (Gazebo GUI).

Why: on Apple-Silicon Docker (amd64 under Rosetta) gzclient burns ~1.5 cores and pushes the
load average far above the core count. In that state the Nav2 local costmap's TF buffer can
silently freeze (see docs/context/environment-work-laptop.md, "Nav2 goal stuck, map frame
does not exist"). Use RViz as the only GUI.

Usage (inside ros2_gui):
  ros2 launch /root/ros2_ws/launch/tb3_world_headless.launch.py
Optional: x_pose:=-2.0 y_pose:=-0.5
"""

import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    launch_file_dir = os.path.join(get_package_share_directory('turtlebot3_gazebo'), 'launch')
    pkg_gazebo_ros = get_package_share_directory('gazebo_ros')

    use_sim_time = LaunchConfiguration('use_sim_time', default='true')
    x_pose = LaunchConfiguration('x_pose', default='-2.0')
    y_pose = LaunchConfiguration('y_pose', default='-0.5')

    world = os.path.join(
        get_package_share_directory('turtlebot3_gazebo'), 'worlds', 'turtlebot3_world.world'
    )

    gzserver_cmd = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(os.path.join(pkg_gazebo_ros, 'launch', 'gzserver.launch.py')),
        launch_arguments={'world': world}.items(),
    )

    robot_state_publisher_cmd = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(
            os.path.join(launch_file_dir, 'robot_state_publisher.launch.py')
        ),
        launch_arguments={'use_sim_time': use_sim_time}.items(),
    )

    # Waffle WITHOUT the 1920x1080@30Hz camera (software-rendered under emulation it costs
    # several cores and Nav2 never uses it). Model lives in ros2_ws/models/.
    model_sdf = '/root/ros2_ws/models/turtlebot3_waffle_nocam/model.sdf'
    spawn_turtlebot_cmd = Node(
        package='gazebo_ros',
        executable='spawn_entity.py',
        arguments=[
            '-entity', 'waffle',
            '-file', model_sdf,
            '-x', x_pose,
            '-y', y_pose,
            '-z', '0.01',
        ],
        output='screen',
    )

    ld = LaunchDescription()
    ld.add_action(gzserver_cmd)  # no gzclient on purpose
    ld.add_action(robot_state_publisher_cmd)
    ld.add_action(spawn_turtlebot_cmd)
    return ld
