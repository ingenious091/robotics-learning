#!/usr/bin/env python3
"""Lightweight TurtleBot3 (waffle-sized) simulator for Nav2 learning. No Gazebo, no GL, no /clock.

Replaces Gazebo + robot_state_publisher + diff-drive/lidar plugins with ~150 lines:
  - subscribes   /cmd_vel (geometry_msgs/Twist)
  - integrates a differential-drive pose with collision against the saved map
  - publishes    /odom, TF odom->base_footprint (50 Hz), static TF base_footprint->base_link->base_scan
  - publishes    /scan (360 rays, 0.12-3.5 m, 5 Hz) ray-cast from the map image

Frames match the TurtleBot3 setup in config/nav2_params.yaml. Runs on WALL time
(use use_sim_time:=false everywhere), which removes the simulated-clock timing issues.

The true robot pose lives in the map frame; the odom frame starts at the start pose, so with the
AMCL initial pose set to the same start pose, map->odom is the identity-offset AMCL expects.

Usage (inside the arm64 container, as ubuntu):
  python3 /root/ros2_ws/tools/fake_tb3_sim.py --ros-args -p map_yaml:=/root/ros2_ws/maps/tb3_world.yaml
"""

import math
import os

import numpy as np
import rclpy
from geometry_msgs.msg import Quaternion, Twist, TransformStamped
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, HistoryPolicy
from sensor_msgs.msg import LaserScan
from tf2_ros import StaticTransformBroadcaster, TransformBroadcaster


def read_pgm(path):
    with open(path, 'rb') as f:
        data = f.read()
    tokens, pos = [], 0
    while len(tokens) < 4:  # P5 width height maxval
        while data[pos:pos + 1].isspace():
            pos += 1
        if data[pos:pos + 1] == b'#':
            while data[pos:pos + 1] != b'\n':
                pos += 1
            continue
        start = pos
        while not data[pos:pos + 1].isspace():
            pos += 1
        tokens.append(data[start:pos])
    pos += 1  # single whitespace after maxval
    w, h = int(tokens[1]), int(tokens[2])
    return np.frombuffer(data[pos:pos + w * h], dtype=np.uint8).reshape(h, w)


def read_map_yaml(path):
    cfg = {}
    for line in open(path):
        if ':' in line:
            k, v = line.split(':', 1)
            cfg[k.strip()] = v.strip()
    origin = [float(x) for x in cfg['origin'].strip('[]').split(',')]
    return cfg['image'], float(cfg['resolution']), origin, int(cfg.get('negate', 0))


def yaw_to_quat(yaw):
    return Quaternion(x=0.0, y=0.0, z=math.sin(yaw / 2), w=math.cos(yaw / 2))


class FakeTb3(Node):
    ROBOT_RADIUS = 0.18  # collision circle (waffle half-diagonal is ~0.21)
    SCAN_OFFSET = (-0.064, 0.0)  # base_scan relative to base_link, as on the waffle

    def __init__(self):
        super().__init__('fake_tb3_sim')
        self.declare_parameter('map_yaml', '/root/ros2_ws/maps/tb3_world.yaml')
        self.declare_parameter('start_x', -2.0)
        self.declare_parameter('start_y', -0.5)
        self.declare_parameter('start_yaw', 0.0)
        self.declare_parameter('scan_noise', 0.005)

        yaml_path = self.get_parameter('map_yaml').value
        image, self.res, self.origin, negate = read_map_yaml(yaml_path)
        img = read_pgm(os.path.join(os.path.dirname(yaml_path), image))
        if negate:
            img = 255 - img
        self.occ = img < 240  # occupied or unknown -> obstacle (free is 254)
        self.h, self.w = self.occ.shape

        self.x0 = self.x = float(self.get_parameter('start_x').value)
        self.y0 = self.y = float(self.get_parameter('start_y').value)
        self.yaw0 = self.yaw = float(self.get_parameter('start_yaw').value)
        self.noise = float(self.get_parameter('scan_noise').value)

        self.v = 0.0
        self.w_cmd = 0.0
        self.last_cmd = self.get_clock().now()
        self.last_t = self.get_clock().now()

        self.create_subscription(Twist, 'cmd_vel', self.on_cmd, 10)
        self.odom_pub = self.create_publisher(Odometry, 'odom', 10)
        sensor_qos = QoSProfile(
            reliability=ReliabilityPolicy.BEST_EFFORT, history=HistoryPolicy.KEEP_LAST, depth=5)
        self.scan_pub = self.create_publisher(LaserScan, 'scan', sensor_qos)
        self.tf_pub = TransformBroadcaster(self)
        self.static_pub = StaticTransformBroadcaster(self)
        self.publish_static()

        self.angles = np.arange(360) * (2 * math.pi / 360)
        self.steps = np.arange(0.12, 3.5, 0.02)
        self.create_timer(0.02, self.step)
        self.create_timer(0.2, self.publish_scan)
        self.get_logger().info(
            f'fake TB3 up: map {self.w}x{self.h} @ {self.res} m, start ({self.x0}, {self.y0}, {self.yaw0})')

    # ---- helpers -------------------------------------------------------------------------
    def is_occupied(self, x, y):
        col = np.floor((np.asarray(x) - self.origin[0]) / self.res).astype(int)
        row = self.h - 1 - np.floor((np.asarray(y) - self.origin[1]) / self.res).astype(int)
        inside = (col >= 0) & (col < self.w) & (row >= 0) & (row < self.h)
        out = np.ones(np.shape(col), dtype=bool)  # outside the map counts as obstacle
        out[inside] = self.occ[row[inside], col[inside]]
        return out

    def collides(self, x, y):
        ang = np.linspace(0, 2 * math.pi, 12, endpoint=False)
        px = np.concatenate(([x], x + self.ROBOT_RADIUS * np.cos(ang)))
        py = np.concatenate(([y], y + self.ROBOT_RADIUS * np.sin(ang)))
        return bool(self.is_occupied(px, py).any())

    def on_cmd(self, msg):
        self.v, self.w_cmd = msg.linear.x, msg.angular.z
        self.last_cmd = self.get_clock().now()

    def odom_pose(self):
        dx, dy = self.x - self.x0, self.y - self.y0
        c, s = math.cos(-self.yaw0), math.sin(-self.yaw0)
        return c * dx - s * dy, s * dx + c * dy, self.yaw - self.yaw0

    # ---- publishers ----------------------------------------------------------------------
    def publish_static(self):
        out = []
        for parent, child, xyz in (('base_footprint', 'base_link', (0.0, 0.0, 0.01)),
                                   ('base_link', 'base_scan', (-0.064, 0.0, 0.122))):
            t = TransformStamped()
            t.header.stamp = self.get_clock().now().to_msg()
            t.header.frame_id, t.child_frame_id = parent, child
            t.transform.translation.x, t.transform.translation.y, t.transform.translation.z = xyz
            t.transform.rotation.w = 1.0
            out.append(t)
        self.static_pub.sendTransform(out)

    def step(self):
        now = self.get_clock().now()
        dt = (now - self.last_t).nanoseconds * 1e-9
        self.last_t = now
        if dt <= 0.0 or dt > 0.5:
            dt = 0.02
        if (now - self.last_cmd).nanoseconds * 1e-9 > 1.0:
            self.v = self.w_cmd = 0.0
        self.yaw += self.w_cmd * dt
        self.yaw = math.atan2(math.sin(self.yaw), math.cos(self.yaw))
        nx = self.x + self.v * math.cos(self.yaw) * dt
        ny = self.y + self.v * math.sin(self.yaw) * dt
        moving = self.v
        if not self.collides(nx, ny):
            self.x, self.y = nx, ny
        else:
            moving = 0.0

        ox, oy, oyaw = self.odom_pose()
        stamp = now.to_msg()
        t = TransformStamped()
        t.header.stamp = stamp
        t.header.frame_id, t.child_frame_id = 'odom', 'base_footprint'
        t.transform.translation.x, t.transform.translation.y = ox, oy
        t.transform.rotation = yaw_to_quat(oyaw)
        self.tf_pub.sendTransform(t)

        od = Odometry()
        od.header.stamp = stamp
        od.header.frame_id, od.child_frame_id = 'odom', 'base_footprint'
        od.pose.pose.position.x, od.pose.pose.position.y = ox, oy
        od.pose.pose.orientation = yaw_to_quat(oyaw)
        od.twist.twist.linear.x = moving
        od.twist.twist.angular.z = self.w_cmd
        self.odom_pub.publish(od)

    def publish_scan(self):
        sx = self.x + self.SCAN_OFFSET[0] * math.cos(self.yaw)
        sy = self.y + self.SCAN_OFFSET[0] * math.sin(self.yaw)
        world_ang = self.yaw + self.angles  # (360,)
        px = sx + np.outer(np.cos(world_ang), self.steps)  # (360, N)
        py = sy + np.outer(np.sin(world_ang), self.steps)
        hit = self.is_occupied(px, py)
        first = hit.argmax(axis=1)
        any_hit = hit.any(axis=1)
        ranges = np.where(any_hit, self.steps[first], np.inf)
        if self.noise > 0:
            ranges = ranges + np.where(any_hit, np.random.normal(0, self.noise, 360), 0.0)

        m = LaserScan()
        m.header.stamp = self.get_clock().now().to_msg()
        m.header.frame_id = 'base_scan'
        m.angle_min, m.angle_max = 0.0, 2 * math.pi - 2 * math.pi / 360
        m.angle_increment = 2 * math.pi / 360
        m.time_increment, m.scan_time = 0.0, 0.2
        m.range_min, m.range_max = 0.12, 3.5
        m.ranges = [float(r) for r in ranges]
        m.intensities = [0.0] * 360
        self.scan_pub.publish(m)


def main():
    rclpy.init()
    node = FakeTb3()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
