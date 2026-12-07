#!/usr/bin/env python3
"""Phase 5 ground-truth checker for the patrol node. It does not depend on your node at all.

It reads the simulator's true pose (/sim/stats, not AMCL) and the named waypoints
(config/warehouse_waypoints.yaml), and answers "did the robot really visit them, in what order,
how long did each leg take, and did it touch anything".

Modes
  default          print every arrival, write logs/phase5/<tag>.csv, print a summary on exit
  --markers-only   just publish /patrol/waypoints (MarkerArray, frame map) so Foxglove shows the
                   named locations; start_phase5.sh runs this in the background

An ARRIVAL is the robot truly within --radius (default 0.45 m: Nav2's xy tolerance is 0.25 m plus AMCL
error, same band as scenario_runner) of a waypoint AND moving slower than --still (default 0.08 m/s). A robot driving past a waypoint does
not count; one that stops or rotates to its goal heading does. Repeated samples at the same
waypoint count once until the robot has left its radius. The robot starts parked on `dock`, so that
does not count as a visit until it has driven away and come back.

Run inside ros2_arm as ubuntu (stack started with scripts/start_phase5.sh):

  /root/ros2_ws/scripts/patrol_monitor.sh --tag p51_first_patrol --stop-after-all --timeout 300
  /root/ros2_ws/scripts/patrol_monitor.sh --tag soak --timeout 900

Exit code 0 when every waypoint in patrol_order was visited at least once (so it can gate a script),
1 otherwise.
"""

import argparse
import csv
import json
import math
import sys
import time
from pathlib import Path

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import String
from visualization_msgs.msg import Marker, MarkerArray

sys.path.insert(0, '/root/ros2_ws/src/warehouse_patrol')
from warehouse_patrol.waypoints import DEFAULT_WAYPOINTS_FILE, load_waypoints  # noqa: E402

OUT_DIR = Path('/root/ros2_ws/logs/phase5')
FIELDS = ['tag', 't_s', 'event', 'waypoint', 'err_m', 'leg_s', 'contacts', 'min_clearance_m']


class Monitor(Node):
    def __init__(self, args):
        super().__init__('patrol_monitor')
        self.args = args
        self.frame, self.order, self.wps = load_waypoints(args.waypoints)
        self.stats = {}
        self.prev = None          # (t, x, y) of the previous sample, for speed
        self.inside = None        # waypoint name the robot is currently "arrived" at
        self.seen_outside = False  # has the robot been away from every waypoint yet?
        self.t0 = time.time()
        self.last_arrival_t = None
        self.arrivals = []        # (t_s, name, err_m, leg_s)
        self.visits = {n: 0 for n in self.wps}
        self.writer = None
        self.marker_pub = self.create_publisher(MarkerArray, 'patrol/waypoints', 10)
        self.create_timer(1.0, self.publish_markers)
        if not args.markers_only:
            self.create_subscription(String, 'sim/stats', self.on_stats, 10)

    def publish_markers(self):
        arr = MarkerArray()
        now = self.get_clock().now().to_msg()
        for i, w in enumerate(self.wps.values()):
            s = Marker()
            s.header.frame_id, s.header.stamp = self.frame, now
            s.ns, s.id, s.type, s.action = 'patrol_wp', i, Marker.CYLINDER, Marker.ADD
            s.pose.position.x, s.pose.position.y, s.pose.position.z = w.x, w.y, 0.01
            s.pose.orientation.w = 1.0
            s.scale.x = s.scale.y = 0.5
            s.scale.z = 0.02
            s.color.r, s.color.g, s.color.b, s.color.a = 0.1, 0.6, 0.9, 0.8
            s.lifetime.sec = 3
            t = Marker()
            t.header = s.header
            t.ns, t.id, t.type, t.action = 'patrol_wp_name', i, Marker.TEXT_VIEW_FACING, Marker.ADD
            t.pose.position.x, t.pose.position.y, t.pose.position.z = w.x, w.y, 0.35
            t.pose.orientation.w = 1.0
            t.scale.z = 0.18
            t.color.r = t.color.g = t.color.b = t.color.a = 1.0
            t.text = w.name
            t.lifetime.sec = 3
            arr.markers += [s, t]
        self.marker_pub.publish(arr)

    def on_stats(self, msg):
        try:
            st = json.loads(msg.data)
        except ValueError:
            return
        self.stats = st
        now = time.time()
        x, y = st['x'], st['y']
        speed = None
        if self.prev is not None and now > self.prev[0]:
            speed = math.hypot(x - self.prev[1], y - self.prev[2]) / (now - self.prev[0])
        self.prev = (now, x, y)

        nearest, err = min(((n, math.hypot(x - w.x, y - w.y)) for n, w in self.wps.items()), key=lambda p: p[1])
        if err > self.args.radius:
            self.inside = None
            self.seen_outside = True
            return
        if not self.seen_outside:  # robot starts parked on a waypoint (dock): not a visit until it leaves and returns
            self.inside = nearest
            return
        if self.inside == nearest or speed is None or speed > self.args.still:
            return
        self.inside = nearest
        t = now - self.t0
        leg = None if self.last_arrival_t is None else t - self.last_arrival_t
        self.last_arrival_t = t
        self.visits[nearest] += 1
        self.arrivals.append((t, nearest, err, leg))
        leg_txt = '' if leg is None else f'  (leg {leg:.1f} s)'
        print(f'[t={t:7.1f}s] ARRIVED {nearest:<8} err={err:.2f} m  visit #{self.visits[nearest]}{leg_txt}'
              f'  contacts={st.get("contacts")}', flush=True)
        self.log_row('arrive', nearest, err, leg)

    def log_row(self, event, name, err, leg):
        if self.writer is None:
            return
        self.writer.writerow({
            'tag': self.args.tag, 't_s': round(time.time() - self.t0, 1), 'event': event, 'waypoint': name,
            'err_m': None if err is None else round(err, 2), 'leg_s': None if leg is None else round(leg, 1),
            'contacts': self.stats.get('contacts'), 'min_clearance_m': self.stats.get('min_clearance_m')})
        self.file.flush()

    def all_visited(self):
        return all(self.visits[n] > 0 for n in self.order)

    def summary(self):
        print('\n=== patrol summary ===')
        print(f'{"waypoint":<10}{"visits":>7}')
        for n in self.wps:
            tag = '' if n in self.order else '  (not in patrol_order)'
            print(f'{n:<10}{self.visits[n]:>7}{tag}')
        print('sequence:', ' -> '.join(n for _, n, _, _ in self.arrivals) or '(no arrivals)')
        legs = [leg for *_, leg in self.arrivals if leg is not None]
        if legs:
            print(f'legs: n={len(legs)} mean={sum(legs) / len(legs):.1f} s max={max(legs):.1f} s')
        print(f'ground truth: contacts={self.stats.get("contacts")} min_clearance_m={self.stats.get("min_clearance_m")} '
              '(about runtime obstacles only)')
        ok = self.all_visited()
        print(f'RESULT: {"OK, every patrol_order waypoint visited" if ok else "INCOMPLETE, missing: " + ", ".join(n for n in self.order if not self.visits[n])}')
        return ok


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--tag', default='run', help='label for this run (CSV file name in logs/phase5)')
    p.add_argument('--waypoints', default=DEFAULT_WAYPOINTS_FILE)
    p.add_argument('--radius', type=float, default=0.45)
    p.add_argument('--still', type=float, default=0.08, help='max speed (m/s) that counts as stopped')
    p.add_argument('--timeout', type=float, default=0.0, help='stop after this many seconds (0 = until Ctrl-C)')
    p.add_argument('--stop-after-all', action='store_true', help='stop as soon as every patrol_order waypoint was visited')
    p.add_argument('--markers-only', action='store_true')
    args = p.parse_args()

    rclpy.init()
    m = Monitor(args)
    if args.markers_only:
        try:
            rclpy.spin(m)
        except (KeyboardInterrupt, ExternalShutdownException):
            pass
        return 0

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f'{args.tag}.csv'
    new = not out.exists()
    m.file = open(out, 'a', newline='')
    m.writer = csv.DictWriter(m.file, FIELDS)
    if new:
        m.writer.writeheader()
    print(f'monitoring ground truth ({len(m.wps)} waypoints, radius {args.radius} m); CSV: {out}  (Ctrl-C to stop)', flush=True)
    try:
        while rclpy.ok():
            rclpy.spin_once(m, timeout_sec=0.2)
            if args.timeout and time.time() - m.t0 > args.timeout:
                print('timeout reached')
                break
            if args.stop_after_all and m.all_visited():
                break
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    ok = m.summary()
    m.file.close()
    m.destroy_node()
    if rclpy.ok():
        rclpy.shutdown()
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
