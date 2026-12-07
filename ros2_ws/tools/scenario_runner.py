#!/usr/bin/env python3
"""Run Phase 4 obstacle scenarios against Nav2 and record comparable numbers.

For each scenario file (scenarios/*.yaml) it:
  1. clears runtime obstacles and drives the robot back to the scenario `start` if it is >0.4 m away
  2. adds the scenario obstacles, resets the sim stats, sends the goal
  3. fires timed `events` (e.g. an obstacle that appears mid-route) while the goal runs
  4. records status, time, recoveries, contacts, min clearance and final error (ground truth from
     /sim/stats, not AMCL) as one CSV row

Run inside ros2_arm as ubuntu (stack started with scripts/start_phase4.sh):

  /root/ros2_ws/scripts/run_scenarios.sh --tag baseline s0_baseline s1_box_in_gap s2_popup_box
  /root/ros2_ws/scripts/run_scenarios.sh --tag tuned s1_box_in_gap --repeat 3
  /root/ros2_ws/scripts/run_scenarios.sh --compare baseline tuned

Output (bind-mounted, survives container delete): /root/ros2_ws/logs/phase4/<tag>.csv
"""

import argparse
import csv
import json
import math
import sys
import time
from pathlib import Path

import rclpy
import yaml
from action_msgs.msg import GoalStatus
from geometry_msgs.msg import PoseStamped, PoseWithCovarianceStamped
from nav2_msgs.action import NavigateToPose
from rclpy.action import ActionClient
from rclpy.node import Node
from std_msgs.msg import String

SCEN_DIR = Path('/root/ros2_ws/scenarios')
OUT_DIR = Path('/root/ros2_ws/logs/phase4')
FIELDS = ['tag', 'scenario', 'run', 'status', 'time_s', 'recoveries', 'contacts',
          'min_clearance_m', 'final_err_m', 'note']
STATUS = {GoalStatus.STATUS_SUCCEEDED: 'SUCCEEDED', GoalStatus.STATUS_ABORTED: 'ABORTED',
          GoalStatus.STATUS_CANCELED: 'CANCELED'}
# Nav2 xy_goal_tolerance is 0.25 m; sim truth should match within this band on real success.
SIM_GOAL_OK_M = 0.45


class Runner(Node):
    def __init__(self):
        super().__init__('scenario_runner')
        self.client = ActionClient(self, NavigateToPose, 'navigate_to_pose')
        self.pub = self.create_publisher(String, 'sim/obstacle_cmd', 10)
        self.initial_pub = self.create_publisher(PoseWithCovarianceStamped, '/initialpose', 10)
        self.stats = {}
        self.create_subscription(String, 'sim/stats', self.on_stats, 10)

    def on_stats(self, msg):
        self.stats = json.loads(msg.data)

    def spin_for(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            rclpy.spin_once(self, timeout_sec=0.05)

    def cmd(self, **kw):
        m = String()
        m.data = json.dumps(kw)
        self.pub.publish(m)
        self.spin_for(0.2)

    def wait_ready(self):
        end = time.time() + 20
        while time.time() < end and not (self.stats and self.pub.get_subscription_count()):
            rclpy.spin_once(self, timeout_sec=0.1)
        if not self.stats:
            sys.exit('no /sim/stats: start the stack with scripts/start_phase4.sh and use the same DDS env')
        if not self.client.wait_for_server(timeout_sec=20):
            sys.exit('navigate_to_pose server not available (Nav2 not active?)')

    def send(self, goal):
        """Send a NavigateToPose goal. Returns (goal_handle, feedback_state, t0) or None if rejected."""
        g = NavigateToPose.Goal()
        g.pose = PoseStamped()
        g.pose.header.frame_id = 'map'
        g.pose.header.stamp = self.get_clock().now().to_msg()
        g.pose.pose.position.x, g.pose.pose.position.y = float(goal['x']), float(goal['y'])
        yaw = float(goal.get('yaw', 0.0))
        g.pose.pose.orientation.z, g.pose.pose.orientation.w = math.sin(yaw / 2), math.cos(yaw / 2)
        state = {'rec': 0}

        def fb(m):
            state['rec'] = max(state['rec'], m.feedback.number_of_recoveries)

        fut = self.client.send_goal_async(g, feedback_callback=fb)
        t0 = time.time()
        while not fut.done() and time.time() - t0 < 10:
            rclpy.spin_once(self, timeout_sec=0.05)
        if not fut.done() or not fut.result().accepted:
            return None
        return fut.result(), state, t0

    def run_goal(self, goal, timeout, events=()):
        """Run one goal to completion. Returns (status, seconds, recoveries)."""
        started = self.send(goal)
        if started is None:
            return 'REJECTED', 0.0, 0
        handle, state, t0 = started
        res = handle.get_result_async()
        pending = sorted(events, key=lambda e: e['at'])
        while not res.done():
            rclpy.spin_once(self, timeout_sec=0.05)
            el = time.time() - t0
            while pending and el >= pending[0]['at']:
                ev = dict(pending.pop(0))
                ev.pop('at')
                self.cmd(**ev)
            if el > timeout:
                handle.cancel_goal_async()
                self.spin_for(1.0)
                return 'TIMEOUT', el, state['rec']
        return STATUS.get(res.result().status, str(res.result().status)), time.time() - t0, state['rec']

    def dist_to(self, goal):
        return math.hypot(self.stats.get('x', 0) - goal['x'], self.stats.get('y', 0) - goal['y'])

    def sync_amcl_to_pose(self, pose):
        """Seed AMCL at a known map pose (matches sim start after reset)."""
        msg = PoseWithCovarianceStamped()
        msg.header.frame_id = 'map'
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.pose.pose.position.x = float(pose['x'])
        msg.pose.pose.position.y = float(pose['y'])
        yaw = float(pose.get('yaw', 0.0))
        msg.pose.pose.orientation.z = math.sin(yaw / 2)
        msg.pose.pose.orientation.w = math.cos(yaw / 2)
        for i in (0, 7, 35):
            msg.pose.covariance[i] = 0.05
        self.initial_pub.publish(msg)
        self.spin_for(1.2)

    def ensure_at_start(self, start, timeout=120):
        """Sim truth at scenario start; Nav2/AMCL aligned so the next goal is not a false success."""
        if self.dist_to(start) <= 0.4:
            self.sync_amcl_to_pose(start)
            return True
        st, _, _ = self.run_goal(start, timeout)
        print(f'  reset to start: {st}')
        t0 = time.time()
        while self.dist_to(start) > 0.4 and time.time() - t0 < timeout:
            rclpy.spin_once(self, timeout_sec=0.05)
        self.sync_amcl_to_pose(start)
        self.spin_for(0.5)
        ok = self.dist_to(start) <= 0.4
        if not ok:
            print('  WARNING: sim never reached start; results below may be unreliable')
        elif st == 'SUCCEEDED' and self.dist_to(start) > 0.4:
            print('  WARNING: Nav2 reported reset success but sim pose disagrees (AMCL desync)')
        return ok

    def reconcile_status(self, nav_status, goal):
        err = self.dist_to(goal)
        if nav_status == 'SUCCEEDED' and err > SIM_GOAL_OK_M:
            print(f'  WARNING: Nav2 SUCCEEDED but sim err={err:.2f} m — treating as FALSE_SUCCESS '
                  '(restart stack or check AMCL vs /sim/stats)')
            return 'FALSE_SUCCESS', err
        return nav_status, err


def load(name):
    p = Path(name)
    if not p.exists():
        p = SCEN_DIR / (name if name.endswith('.yaml') else name + '.yaml')
    return yaml.safe_load(open(p))


def run(args):
    rclpy.init()
    r = Runner()
    r.wait_ready()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f'{args.tag}.csv'
    new = not out.exists()
    rows = []
    with open(out, 'a', newline='') as f:
        w = csv.DictWriter(f, FIELDS)
        if new:
            w.writeheader()
        for name in args.scenarios:
            sc = load(name)
            for i in range(1, args.repeat + 1):
                r.cmd(op='clear')
                r.spin_for(0.6)
                r.ensure_at_start(sc['start'])
                r.spin_for(1.0)
                for o in sc.get('obstacles') or []:
                    r.cmd(op='add', **o)
                r.spin_for(args.settle)  # let the costmaps see pre-existing obstacles before driving
                r.cmd(op='reset_stats')
                st, el, rec = r.run_goal(sc['goal'], sc.get('timeout', 90), sc.get('events') or [])
                r.spin_for(0.7)
                st, err = r.reconcile_status(st, sc['goal'])
                row = {'tag': args.tag, 'scenario': sc['name'], 'run': i, 'status': st,
                       'time_s': round(el, 1), 'recoveries': rec,
                       'contacts': r.stats.get('contacts'),
                       'min_clearance_m': r.stats.get('min_clearance_m'),
                       'final_err_m': round(err, 2), 'note': args.note}
                w.writerow(row)
                f.flush()
                rows.append(row)
                print(f"{sc['name']:<18} run {i}: {st:<9} {row['time_s']:>6}s  rec={rec}  "
                      f"contacts={row['contacts']}  min_gap={row['min_clearance_m']}  err={row['final_err_m']} m")
        r.cmd(op='clear')
    r.destroy_node()
    rclpy.shutdown()


def compare(tags):
    data = {}
    for t in tags:
        p = OUT_DIR / f'{t}.csv'
        if not p.exists():
            sys.exit(f'missing {p}')
        for row in csv.DictReader(open(p)):
            data.setdefault(row['scenario'], {}).setdefault(t, []).append(row)
    print(f"{'scenario':<18}" + ''.join(f'{t:>34}' for t in tags))
    for sc, per in data.items():
        cells = []
        for t in tags:
            rs = per.get(t, [])
            if not rs:
                cells.append('-')
                continue
            ok = sum(r['status'] == 'SUCCEEDED' for r in rs)
            times = [float(r['time_s']) for r in rs]
            rec = sum(int(r['recoveries']) for r in rs)
            con = sum(int(r['contacts'] or 0) for r in rs)
            cells.append(f'ok {ok}/{len(rs)} t~{sum(times)/len(times):.0f}s rec={rec} contacts={con}')
        print(f'{sc:<18}' + ''.join(f'{c:>34}' for c in cells))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('scenarios', nargs='*', help='scenario names (files in scenarios/) or paths')
    p.add_argument('--tag', default='run', help='label for this batch (CSV file name)')
    p.add_argument('--repeat', type=int, default=1)
    p.add_argument('--settle', type=float, default=2.5,
                   help='seconds between adding scenario obstacles and sending the goal (default 2.5)')
    p.add_argument('--note', default='', help='free text stored in each row (e.g. what you changed)')
    p.add_argument('--compare', nargs='+', metavar='TAG', help='print a summary of existing CSVs and exit')
    a = p.parse_args()
    if a.compare:
        compare(a.compare)
    elif a.scenarios:
        run(a)
    else:
        p.error('give scenario names or --compare TAG TAG')


if __name__ == '__main__':
    main()
