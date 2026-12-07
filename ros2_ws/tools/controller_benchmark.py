#!/usr/bin/env python3
"""Run three fixed Nav2 goals and record metrics for DWB vs RPP controller comparison.

Designed for the native stack (fake_tb3_sim + Nav2, wall time). Run inside ros2_arm:

  /root/ros2_ws/scripts/controller_benchmark.sh --tag dwb
  # edit nav2_params.yaml (controller plugin), restart start_native.sh
  /root/ros2_ws/scripts/controller_benchmark.sh --tag rpp
  /root/ros2_ws/scripts/controller_benchmark.sh --compare dwb rpp

Output directory (bind-mounted with the repo):
  /root/ros2_ws/logs/controller_benchmark/<tag>.csv
  /root/ros2_ws/logs/controller_benchmark/<tag>.json
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import statistics
import subprocess
import sys
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import List, Optional

import rclpy
from action_msgs.msg import GoalStatus
from geometry_msgs.msg import PoseStamped, Twist
from nav2_msgs.action import NavigateToPose
from rclpy.action import ActionClient
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy

# action_msgs/GoalStatus has no STATUS_REJECTED; use when send_goal is not accepted.
GOAL_REJECTED = -1
GOAL_SEND_TIMEOUT = -2

HOME_X, HOME_Y, HOME_YAW = -2.0, -0.5, 0.0

# Three goals on tb3_world: open run, central area, longer cross-map leg.
BENCHMARK_GOALS = [
    {"name": "open_north", "x": -2.0, "y": 0.8, "yaw": 0.0},
    {"name": "center_pillar", "x": -0.55, "y": -0.55, "yaw": 0.0},
    {"name": "far_east", "x": 0.0, "y": -1.8, "yaw": 0.0},
]

OUT_DIR = Path("/root/ros2_ws/logs/controller_benchmark")


def yaw_from_quaternion(x: float, y: float, z: float, w: float) -> float:
    siny_cosp = 2.0 * (w * z + x * y)
    cosy_cosp = 1.0 - 2.0 * (y * y + z * z)
    return math.atan2(siny_cosp, cosy_cosp)


def quat_from_yaw(yaw: float):
    return 0.0, 0.0, math.sin(yaw / 2.0), math.cos(yaw / 2.0)


def normalize_angle(a: float) -> float:
    while a > math.pi:
        a -= 2.0 * math.pi
    while a < -math.pi:
        a += 2.0 * math.pi
    return a


def duration_to_sec(sec: int, nanosec: int) -> float:
    return float(sec) + float(nanosec) * 1e-9


def fmt_float(value: float, digits: int = 3) -> str:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return "nan"
    return f"{value:.{digits}f}"


def ros2_param_get(node_name: str, param: str) -> str:
    env = os.environ.copy()
    try:
        out = subprocess.check_output(
            ["ros2", "param", "get", node_name, param],
            env=env,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=15,
        )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        return f"UNKNOWN ({exc})"
    if "String value is:" in out:
        return out.split("String value is:", 1)[1].strip()
    if "Double value is:" in out:
        return out.split("Double value is:", 1)[1].strip()
    return out.strip()


def status_to_str(status: int) -> str:
    if status == GOAL_REJECTED:
        return "REJECTED"
    if status == GOAL_SEND_TIMEOUT:
        return "SEND_TIMEOUT"
    mapping = {
        GoalStatus.STATUS_SUCCEEDED: "SUCCEEDED",
        GoalStatus.STATUS_ABORTED: "ABORTED",
        GoalStatus.STATUS_CANCELED: "CANCELED",
        GoalStatus.STATUS_UNKNOWN: "UNKNOWN",
        GoalStatus.STATUS_ACCEPTED: "ACCEPTED",
        GoalStatus.STATUS_EXECUTING: "EXECUTING",
        GoalStatus.STATUS_CANCELING: "CANCELING",
    }
    return mapping.get(status, f"STATUS_{status}")


@dataclass
class CmdVelStats:
    samples: int = 0
    max_linear_x: float = 0.0
    mean_abs_linear_x: float = 0.0
    max_abs_angular_z: float = 0.0
    std_angular_z: float = 0.0
    angular_zero_crossings: int = 0
    _linear_abs: List[float] = field(default_factory=list, repr=False)
    _angular: List[float] = field(default_factory=list, repr=False)
    _prev_angular_sign: Optional[int] = field(default=None, repr=False)

    def ingest(self, twist: Twist) -> None:
        lx = twist.linear.x
        az = twist.angular.z
        self.samples += 1
        self.max_linear_x = max(self.max_linear_x, lx)
        self._linear_abs.append(abs(lx))
        self._angular.append(az)
        self.max_abs_angular_z = max(self.max_abs_angular_z, abs(az))
        sign = 0 if abs(az) < 0.05 else (1 if az > 0 else -1)
        if sign != 0:
            if self._prev_angular_sign is not None and sign != self._prev_angular_sign:
                self.angular_zero_crossings += 1
            self._prev_angular_sign = sign

    def finalize(self) -> None:
        if self._linear_abs:
            self.mean_abs_linear_x = statistics.mean(self._linear_abs)
        if len(self._angular) > 1:
            self.std_angular_z = statistics.pstdev(self._angular)


@dataclass
class GoalRunMetrics:
    goal_name: str
    goal_x: float
    goal_y: float
    goal_yaw: float
    status: str
    wall_time_sec: float
    navigation_time_sec: float
    number_of_recoveries: int
    final_distance_remaining: float
    final_xy_error_m: float
    final_yaw_error_rad: float
    cmd_vel_samples: int
    max_linear_x: float
    mean_abs_linear_x: float
    max_abs_angular_z: float
    std_angular_z: float
    angular_zero_crossings: int


class BenchmarkClient(Node):
    def __init__(self) -> None:
        super().__init__("controller_benchmark")
        self._client = ActionClient(self, NavigateToPose, "/navigate_to_pose")
        self._cmd_sub = self.create_subscription(
            Twist,
            "/cmd_vel_nav",
            self._on_cmd_vel,
            QoSProfile(depth=10, reliability=ReliabilityPolicy.BEST_EFFORT),
        )
        self._recording = False
        self._cmd_stats = CmdVelStats()
        self._reset_feedback_state()

    def _reset_feedback_state(self) -> None:
        self._last_nav_time = 0.0
        self._last_recoveries = 0
        self._last_dist = float("nan")
        self._last_x = float("nan")
        self._last_y = float("nan")
        self._last_yaw = float("nan")

    def _on_cmd_vel(self, msg: Twist) -> None:
        if self._recording:
            self._cmd_stats.ingest(msg)

    def wait_for_server(self, timeout_sec: float = 120.0) -> bool:
        self.get_logger().info("Waiting for /navigate_to_pose ...")
        return self._client.wait_for_server(timeout_sec=timeout_sec)

    def _make_pose(self, x: float, y: float, yaw: float) -> PoseStamped:
        qx, qy, qz, qw = quat_from_yaw(yaw)
        pose = PoseStamped()
        pose.header.frame_id = "map"
        pose.header.stamp = self.get_clock().now().to_msg()
        pose.pose.position.x = x
        pose.pose.position.y = y
        pose.pose.position.z = 0.0
        pose.pose.orientation.x = qx
        pose.pose.orientation.y = qy
        pose.pose.orientation.z = qz
        pose.pose.orientation.w = qw
        return pose

    def _feedback_cb(self, msg) -> None:
        fb = msg.feedback
        self._last_nav_time = duration_to_sec(
            fb.navigation_time.sec, fb.navigation_time.nanosec
        )
        self._last_recoveries = int(fb.number_of_recoveries)
        self._last_dist = float(fb.distance_remaining)
        p = fb.current_pose.pose
        self._last_x = p.position.x
        self._last_y = p.position.y
        self._last_yaw = yaw_from_quaternion(
            p.orientation.x,
            p.orientation.y,
            p.orientation.z,
            p.orientation.w,
        )

    def navigate(
        self,
        x: float,
        y: float,
        yaw: float,
        timeout_sec: float,
        record_cmd_vel: bool,
    ) -> tuple[int, float, float, int, float, float, float, CmdVelStats]:
        """Returns status, wall_time, nav_time, recoveries, dist_rem, xy_err, yaw_err, cmd_stats."""
        goal_msg = NavigateToPose.Goal()
        goal_msg.pose = self._make_pose(x, y, yaw)
        goal_msg.behavior_tree = ""

        self._cmd_stats = CmdVelStats()
        self._reset_feedback_state()
        self._recording = record_cmd_vel

        send_future = self._client.send_goal_async(
            goal_msg,
            feedback_callback=self._feedback_cb,
        )
        rclpy.spin_until_future_complete(self, send_future, timeout_sec=60.0)
        if not send_future.done():
            self._recording = False
            self._cmd_stats.finalize()
            return GOAL_SEND_TIMEOUT, 0.0, 0.0, 0, 0.0, float("nan"), float("nan"), self._cmd_stats

        goal_handle = send_future.result()
        if goal_handle is None or not goal_handle.accepted:
            self._recording = False
            self._cmd_stats.finalize()
            return GOAL_REJECTED, 0.0, 0.0, 0, 0.0, float("nan"), float("nan"), self._cmd_stats

        t0 = time.monotonic()
        result_future = goal_handle.get_result_async()

        while rclpy.ok():
            rclpy.spin_once(self, timeout_sec=0.1)
            if (time.monotonic() - t0) > timeout_sec:
                goal_handle.cancel_goal_async()
                self._recording = False
                self._cmd_stats.finalize()
                return (
                    GoalStatus.STATUS_CANCELED,
                    time.monotonic() - t0,
                    self._last_nav_time,
                    self._last_recoveries,
                    self._last_dist,
                    float("nan"),
                    float("nan"),
                    self._cmd_stats,
                )
            if result_future.done():
                break

        self._recording = False
        wall = time.monotonic() - t0
        result = result_future.result()
        status = result.status

        nav_time = self._last_nav_time
        recoveries = self._last_recoveries
        dist_rem = self._last_dist

        if not math.isnan(self._last_x):
            xy_err = math.hypot(self._last_x - x, self._last_y - y)
            yaw_err = abs(normalize_angle(self._last_yaw - yaw))
        else:
            xy_err = float("nan")
            yaw_err = float("nan")

        self._cmd_stats.finalize()
        return status, wall, nav_time, recoveries, dist_rem, xy_err, yaw_err, self._cmd_stats


def run_leg(
    node: BenchmarkClient,
    spec: dict,
    label: str,
    goal_timeout: float,
    pause_sec: float,
) -> GoalRunMetrics:
    node.get_logger().info(
        f"=== {label}: {spec['name']} -> ({spec['x']}, {spec['y']}) ==="
    )
    status, wall, nav_t, rec, dist, xy_e, yaw_e, cmd = node.navigate(
        spec["x"],
        spec["y"],
        spec["yaw"],
        timeout_sec=goal_timeout,
        record_cmd_vel=True,
    )
    metrics = GoalRunMetrics(
        goal_name=spec["name"],
        goal_x=spec["x"],
        goal_y=spec["y"],
        goal_yaw=spec["yaw"],
        status=status_to_str(status),
        wall_time_sec=round(wall, 2),
        navigation_time_sec=round(nav_t, 2),
        number_of_recoveries=rec,
        final_distance_remaining=round(dist, 3) if not math.isnan(dist) else float("nan"),
        final_xy_error_m=round(xy_e, 3) if not math.isnan(xy_e) else float("nan"),
        final_yaw_error_rad=round(yaw_e, 3) if not math.isnan(yaw_e) else float("nan"),
        cmd_vel_samples=cmd.samples,
        max_linear_x=round(cmd.max_linear_x, 3),
        mean_abs_linear_x=round(cmd.mean_abs_linear_x, 3),
        max_abs_angular_z=round(cmd.max_abs_angular_z, 3),
        std_angular_z=round(cmd.std_angular_z, 3),
        angular_zero_crossings=cmd.angular_zero_crossings,
    )
    node.get_logger().info(
        f"    {metrics.status} wall={wall:.1f}s nav={nav_t:.1f}s "
        f"recoveries={rec} xy_err={fmt_float(xy_e)} wiggle={cmd.angular_zero_crossings}"
    )
    time.sleep(pause_sec)
    return metrics


def run_benchmark(
    tag: str,
    reset_between: bool,
    goal_timeout: float,
    pause_sec: float,
) -> Path:
    rclpy.init()
    node = BenchmarkClient()
    if not node.wait_for_server():
        node.get_logger().error("/navigate_to_pose not available — run start_native.sh first")
        node.destroy_node()
        rclpy.shutdown()
        sys.exit(1)

    controller_plugin = ros2_param_get("/controller_server", "FollowPath.plugin")
    planner_plugin = ros2_param_get("/planner_server", "GridBased.plugin")
    node.get_logger().info(f"Controller plugin: {controller_plugin}")

    home = {"name": "home_reset", "x": HOME_X, "y": HOME_Y, "yaw": HOME_YAW}
    runs: List[GoalRunMetrics] = []

    if reset_between:
        run_leg(node, home, "reset-to-home", goal_timeout, pause_sec)

    for spec in BENCHMARK_GOALS:
        if reset_between:
            run_leg(node, home, "reset-to-home", goal_timeout, pause_sec)
        runs.append(
            run_leg(node, spec, "benchmark", goal_timeout, pause_sec)
        )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = OUT_DIR / f"{tag}.csv"
    json_path = OUT_DIR / f"{tag}.json"

    fieldnames = list(asdict(runs[0]).keys()) if runs else []
    with csv_path.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in runs:
            writer.writerow(asdict(row))

    meta = {
        "tag": tag,
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "controller_plugin": controller_plugin,
        "planner_plugin": planner_plugin,
        "reset_between_goals": reset_between,
        "home_pose": {"x": HOME_X, "y": HOME_Y, "yaw": HOME_YAW},
        "goals": BENCHMARK_GOALS,
        "runs": [asdict(r) for r in runs],
    }
    json_path.write_text(json.dumps(meta, indent=2))

    node.get_logger().info(f"Wrote {csv_path}")
    node.get_logger().info(f"Wrote {json_path}")
    node.destroy_node()
    rclpy.shutdown()
    return csv_path


def print_compare(tags: List[str]) -> None:
    tables = []
    for tag in tags:
        path = OUT_DIR / f"{tag}.json"
        if not path.is_file():
            print(f"Missing {path} — run benchmark with --tag {tag} first", file=sys.stderr)
            sys.exit(1)
        tables.append(json.loads(path.read_text()))

    print("\n=== Controller benchmark comparison ===\n")
    for meta in tables:
        print(f"[{meta['tag']}] controller={meta['controller_plugin']} planner={meta['planner_plugin']}")
    print()

    keys = [
        ("status", "status"),
        ("wall_time_sec", "wall_s"),
        ("navigation_time_sec", "nav_s"),
        ("number_of_recoveries", "recoveries"),
        ("final_xy_error_m", "xy_err_m"),
        ("final_yaw_error_rad", "yaw_err"),
        ("mean_abs_linear_x", "mean|vx|"),
        ("max_abs_angular_z", "max|wz|"),
        ("std_angular_z", "std_wz"),
        ("angular_zero_crossings", "wz_flip"),
    ]

    for goal in BENCHMARK_GOALS:
        name = goal["name"]
        print(f"--- {name} ({goal['x']}, {goal['y']}) ---")
        header = ["metric"] + [m["tag"] for m in tables]
        print(" | ".join(f"{h:>12}" for h in header))
        for field_key, label in keys:
            row = [label]
            for meta in tables:
                run = next((r for r in meta["runs"] if r["goal_name"] == name), None)
                row.append(str(run[field_key]) if run else "—")
            print(" | ".join(f"{c:>12}" for c in row))
        print()


def main() -> None:
    parser = argparse.ArgumentParser(description="Nav2 controller A/B benchmark (3 goals)")
    parser.add_argument(
        "--tag",
        type=str,
        help="Label for this run (e.g. dwb, rpp). Writes logs/controller_benchmark/<tag>.csv",
    )
    parser.add_argument(
        "--compare",
        nargs="+",
        metavar="TAG",
        help="Compare saved runs, e.g. --compare dwb rpp",
    )
    parser.add_argument(
        "--no-reset-between",
        action="store_true",
        help="Do not return to home pose before each goal (faster, less fair A/B)",
    )
    parser.add_argument(
        "--goal-timeout",
        type=float,
        default=180.0,
        help="Max seconds per navigation goal (default 180)",
    )
    parser.add_argument(
        "--pause",
        type=float,
        default=2.0,
        help="Seconds to pause after each leg (default 2)",
    )
    args = parser.parse_args()

    if args.compare:
        if len(args.compare) < 2:
            parser.error("--compare needs at least two tags")
        print_compare(args.compare)
        return

    if not args.tag:
        parser.error("Provide --tag for a benchmark run, or --compare tag1 tag2 ...")

    run_benchmark(
        tag=args.tag,
        reset_between=not args.no_reset_between,
        goal_timeout=args.goal_timeout,
        pause_sec=args.pause,
    )


if __name__ == "__main__":
    main()
