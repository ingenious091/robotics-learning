from pathlib import Path

from launch import LaunchDescription
from launch.actions import (
    DeclareLaunchArgument,
    ExecuteProcess,
    GroupAction,
    IncludeLaunchDescription,
    OpaqueFunction,
    TimerAction,
)
from launch.conditions import IfCondition
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import (
    LaunchConfiguration,
    PathJoinSubstitution,
)
from launch_ros.actions import Node
from launch_ros.substitutions import FindPackageShare


def check_existing_processes(context):
    """Refuse to overlap this single-robot launch with an existing session."""
    with_stack = IfCondition(
        LaunchConfiguration('with_stack')
    ).evaluate(context)

    stack_executables = {
        'fake_tb3_sim.py', 'fake_tb3_sim_dyn.py',
        'component_container', 'component_container_isolated',
        'amcl', 'map_server', 'planner_server', 'controller_server',
        'bt_navigator', 'behavior_server', 'smoother_server',
        'waypoint_follower', 'velocity_smoother',
    }
    patrol_conflicts = []
    stack_conflicts = []
    for process in Path('/proc').iterdir():
        if not process.name.isdecimal():
            continue
        try:
            args = (process / 'cmdline').read_bytes().split(b'\0')
        except OSError:
            continue  # The process may have exited while we were inspecting it.
        names = {
            Path(arg.decode(errors='replace')).name
            for arg in args if arg
        }
        if 'patrol_node' in names:
            patrol_conflicts.append(f'PID {process.name}: patrol_node')
        elif with_stack:
            matches = names & stack_executables
            if matches:
                stack_conflicts.append(
                    f'PID {process.name}: {", ".join(sorted(matches))}'
                )

    if patrol_conflicts:
        raise RuntimeError(
            'Another patrol process is still running; no new processes started. '
            + '; '.join(patrol_conflicts)
            + '. with_stack:=false reuses simulator/Nav2, but still starts a '
            'NEW patrol node. Stop the existing patrol before retrying. '
            'COMPLETED stops goal dispatch, not the process. '
            'Keep simulator/Nav2 running when retrying with_stack:=false.'
        )
    if stack_conflicts:
        raise RuntimeError(
            'Existing robot processes detected; no new processes started. '
            + '; '.join(stack_conflicts)
            + '. For an existing simulator/Nav2 stack with no patrol node, '
            'use with_stack:=false. For a fresh full-stack start, first run '
            'on the Mac: docker exec ros2_arm '
            '/root/ros2_ws/scripts/stop_phase5.sh'
        )
    return []


def generate_launch_description():
    with_stack = LaunchConfiguration('with_stack')
    map_file = LaunchConfiguration('map')
    nav2_params_file = LaunchConfiguration('nav2_params_file')

    default_patrol_params = PathJoinSubstitution([
        FindPackageShare('warehouse_patrol'),
        'config',
        'patrol_params.yaml',
    ])

    arguments = [
        DeclareLaunchArgument(
            'with_stack',
            default_value='true',
            description='Start the simulator and Nav2 too',
        ),
        DeclareLaunchArgument(
            'params_file',
            default_value=default_patrol_params,
            description='Patrol parameter YAML file',
        ),
        DeclareLaunchArgument(
            'map',
            default_value='/root/ros2_ws/maps/tb3_world.yaml',
            description='Saved map used by simulator and Nav2',
        ),
        DeclareLaunchArgument(
            'nav2_params_file',
            default_value='/root/ros2_ws/config/nav2_params.yaml',
            description='Nav2 parameter YAML file',
        ),
    ]

    simulator = ExecuteProcess(
        condition=IfCondition(with_stack),
        cmd=[
            'python3',
            '/root/ros2_ws/tools/fake_tb3_sim_dyn.py',
            '--ros-args',
            '-p', ['map_yaml:=', map_file],
            '-p', 'use_sim_time:=false',
        ],
        output='screen',
    )

    nav2_bringup = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(
            PathJoinSubstitution([
                FindPackageShare('nav2_bringup'),
                'launch',
                'bringup_launch.py',
            ])
        ),
        launch_arguments={
            'map': map_file,
            'params_file': nav2_params_file,
            'use_sim_time': 'false',
            'autostart': 'true',
            'slam': 'False',
        }.items(),
    )

    delayed_nav2 = TimerAction(
        condition=IfCondition(with_stack),
        period=3.0,
        actions=[
            GroupAction(actions=[nav2_bringup]),
        ],
    )

    patrol = Node(
        package='warehouse_patrol',
        executable='patrol_node',
        name='patrol_node',
        output='screen',
        parameters=[
            LaunchConfiguration('params_file'),
            {'use_sim_time': False},
        ],
    )

    return LaunchDescription(
        arguments + [
            OpaqueFunction(function=check_existing_processes),
            simulator,
            delayed_nav2,
            patrol,
        ]
    )
