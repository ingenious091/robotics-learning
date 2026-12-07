#!/usr/bin/env python3
"""Phase 4 simulator: fake_tb3_sim + obstacles that are NOT on the saved map (static and moving).

Still no Gazebo / GL / /clock. It subclasses FakeTb3 (tools/fake_tb3_sim.py, unchanged) and only
changes what the lidar ray-cast and the robot collision test see: the saved-map grid OR-ed with a
small grid that holds the runtime obstacles. map_server / AMCL keep the original map, so the new
obstacles are genuinely "unknown" to Nav2 until the lidar hits them.

Obstacle shapes: circle (r) and axis-aligned box (w x h). Moving obstacles follow a polyline at a
constant speed (pingpong | loop | once). Positions are computed from elapsed wall time, so there is
no integration drift and no extra CPU worth measuring (about 20 Hz x a few 112x103 masks).

Control (JSON in a std_msgs/String on /sim/obstacle_cmd; tools/sim_ctl.py wraps it):
  {"op":"add","id":"box1","shape":"box","x":-1.0,"y":-0.5,"w":0.4,"h":0.4}
  {"op":"add","id":"walker","shape":"circle","r":0.2,"path":[[-0.5,-1.4],[-0.5,1.4]],
   "speed":0.2,"mode":"pingpong","delay":0.0}
  {"op":"remove","id":"box1"} | {"op":"clear"} | {"op":"load","file":"/root/ros2_ws/scenarios/x.yaml"}
  {"op":"reset_stats"}

Outputs besides the usual /odom, /scan, TF:
  /sim/stats      std_msgs/String JSON at 2 Hz: ground-truth pose, contacts, min_clearance_m
  /sim/obstacles  visualization_msgs/MarkerArray at 5 Hz in frame 'map' (Foxglove / RViz)

"contact" = robot collision circle within 5 cm of a runtime obstacle (rising edge counted once).
"min_clearance_m" = smallest gap between the robot circle (0.18 m) and any runtime obstacle since
the last reset_stats. Both are about runtime obstacles only, not the saved walls.

Usage (inside the arm64 container, as ubuntu):
  python3 /root/ros2_ws/tools/fake_tb3_sim_dyn.py --ros-args \
      -p map_yaml:=/root/ros2_ws/maps/tb3_world.yaml -p scenario:=/root/ros2_ws/scenarios/s1_box_in_gap.yaml
"""

import json
import math
import os
import sys
import time

import numpy as np
import rclpy
import yaml
from std_msgs.msg import String
from visualization_msgs.msg import Marker, MarkerArray

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fake_tb3_sim import FakeTb3  # noqa: E402

CONTACT_MARGIN = 0.05  # m between robot circle and obstacle edge that counts as touching


class Obstacle:
    def __init__(self, spec, t_add):
        self.id = str(spec['id'])
        self.shape = spec.get('shape', 'circle')
        if self.shape not in ('circle', 'box'):
            raise ValueError(f"shape must be circle or box, got {self.shape!r}")
        self.r = max(float(spec.get('r', 0.2)), 0.06)  # below ~0.06 m a circle can miss all 5 cm cells
        self.w = max(float(spec.get('w', 0.4)), 0.06)
        self.h = max(float(spec.get('h', 0.4)), 0.06)
        self.path = [(float(p[0]), float(p[1])) for p in spec.get('path', [])]
        self.speed = float(spec.get('speed', 0.0))
        self.mode = spec.get('mode', 'pingpong')
        self.delay = float(spec.get('delay', 0.0))
        self.t_add = t_add
        if self.path:
            pts = list(self.path)
            if self.mode == 'loop':
                pts.append(pts[0])
            self.pts = pts
            self.seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
            self.total = sum(self.seg)
            self.x0, self.y0 = pts[0]
        else:
            self.pts, self.seg, self.total = [], [], 0.0
            self.x0, self.y0 = float(spec['x']), float(spec['y'])
        self.moving = bool(self.path) and self.speed > 0.0 and self.total > 0.0

    def position(self, now):
        if not self.moving:
            return self.x0, self.y0
        s = self.speed * max(0.0, now - self.t_add - self.delay)
        if self.mode == 'pingpong':
            s = s % (2 * self.total)
            if s > self.total:
                s = 2 * self.total - s
        elif self.mode == 'loop':
            s = s % self.total
        else:  # once
            s = min(s, self.total)
        for (a, b), length in zip(zip(self.pts, self.pts[1:]), self.seg):
            if s <= length or length == 0.0:
                f = 0.0 if length == 0.0 else s / length
                return a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])
            s -= length
        return self.pts[-1]

    def mask(self, X, Y, x, y):
        if self.shape == 'circle':
            return (X - x) ** 2 + (Y - y) ** 2 <= self.r ** 2
        return (np.abs(X - x) <= self.w / 2) & (np.abs(Y - y) <= self.h / 2)

    def edge_distance(self, px, py, x, y):
        """Distance from a point to the obstacle edge (0 if inside)."""
        if self.shape == 'circle':
            return max(0.0, math.hypot(px - x, py - y) - self.r)
        dx = max(abs(px - x) - self.w / 2, 0.0)
        dy = max(abs(py - y) - self.h / 2, 0.0)
        return math.hypot(dx, dy)


class DynSim(FakeTb3):
    def __init__(self):
        super().__init__()
        self.declare_parameter('scenario', '')
        self.occ_static = self.occ.copy()
        cols = self.origin[0] + (np.arange(self.w) + 0.5) * self.res
        rows = self.origin[1] + (self.h - 1 - np.arange(self.h) + 0.5) * self.res
        self.X, self.Y = np.meshgrid(cols, rows)

        self.obstacles = {}
        self.contacts = 0
        self.in_contact = False
        self.min_clear = math.inf

        self.create_subscription(String, 'sim/obstacle_cmd', self.on_obstacle_cmd, 10)
        self.stats_pub = self.create_publisher(String, 'sim/stats', 10)
        self.marker_pub = self.create_publisher(MarkerArray, 'sim/obstacles', 10)
        self.create_timer(0.05, self.update_dyn)
        self.create_timer(0.5, self.publish_stats)
        self.create_timer(0.2, self.publish_markers)

        scenario = self.get_parameter('scenario').value
        if scenario:
            self.load_file(scenario)
        self.get_logger().info('dynamic obstacle layer ready: send JSON to /sim/obstacle_cmd')

    # ---- obstacle bookkeeping ------------------------------------------------------------
    def add_obstacle(self, spec):
        self.obstacles[str(spec['id'])] = Obstacle(spec, time.monotonic())
        self.get_logger().info(f"obstacle added: {spec}")

    def load_file(self, path):
        with open(path) as f:
            cfg = yaml.safe_load(f) or {}
        for spec in cfg.get('obstacles', []):
            self.add_obstacle(spec)
        self.get_logger().info(f"loaded {len(cfg.get('obstacles', []))} obstacles from {path}")

    def on_obstacle_cmd(self, msg):
        try:
            c = json.loads(msg.data)
            op = c.get('op')
            if op == 'add':
                self.add_obstacle(c)
            elif op == 'remove':
                self.obstacles.pop(str(c['id']), None)
                self.get_logger().info(f"obstacle removed: {c['id']}")
            elif op == 'clear':
                self.obstacles.clear()
                self.get_logger().info('all obstacles cleared')
            elif op == 'load':
                self.load_file(c['file'])
            elif op == 'reset_stats':
                self.contacts, self.in_contact, self.min_clear = 0, False, math.inf
                self.get_logger().info('stats reset')
            else:
                self.get_logger().warn(f'unknown op {op!r}')
        except Exception as e:  # bad JSON must never kill the sim
            self.get_logger().error(f'bad obstacle command {msg.data!r}: {e}')

    # ---- periodic work ---------------------------------------------------------------------
    def update_dyn(self):
        if not self.obstacles:
            self.occ = self.occ_static
            self.in_contact = False
            return
        now = time.monotonic()
        mask = np.zeros_like(self.occ_static)
        clear = math.inf
        for o in self.obstacles.values():
            x, y = o.position(now)
            mask |= o.mask(self.X, self.Y, x, y)
            clear = min(clear, o.edge_distance(self.x, self.y, x, y) - self.ROBOT_RADIUS)
        self.occ = self.occ_static | mask
        self.min_clear = min(self.min_clear, clear)
        touching = clear <= CONTACT_MARGIN
        if touching and not self.in_contact:
            self.contacts += 1
            self.get_logger().warn(f'CONTACT #{self.contacts} at ({self.x:.2f}, {self.y:.2f}), gap {clear:.3f} m')
        self.in_contact = touching

    def publish_stats(self):
        m = String()
        m.data = json.dumps({
            'x': round(self.x, 3), 'y': round(self.y, 3), 'yaw': round(self.yaw, 3),
            'contacts': self.contacts,
            'min_clearance_m': None if math.isinf(self.min_clear) else round(self.min_clear, 3),
            'obstacles': len(self.obstacles),
        })
        self.stats_pub.publish(m)

    def publish_markers(self):
        now = time.monotonic()
        arr = MarkerArray()
        for i, o in enumerate(self.obstacles.values()):
            x, y = o.position(now)
            k = Marker()
            k.header.frame_id = 'map'
            k.header.stamp = self.get_clock().now().to_msg()
            k.ns, k.id = 'sim_obstacles', i
            k.type = Marker.CYLINDER if o.shape == 'circle' else Marker.CUBE
            k.action = Marker.ADD
            k.pose.position.x, k.pose.position.y, k.pose.position.z = x, y, 0.2
            k.pose.orientation.w = 1.0
            k.scale.x = 2 * o.r if o.shape == 'circle' else o.w
            k.scale.y = 2 * o.r if o.shape == 'circle' else o.h
            k.scale.z = 0.4
            k.color.r, k.color.g, k.color.b, k.color.a = (1.0, 0.55, 0.0, 0.9) if o.moving else (0.9, 0.1, 0.1, 0.9)
            k.lifetime.sec = 1
            arr.markers.append(k)
        if arr.markers:
            self.marker_pub.publish(arr)


def main():
    rclpy.init()
    node = DynSim()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
