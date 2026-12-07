#!/usr/bin/env python3
"""Command-line control for fake_tb3_sim_dyn (add / remove obstacles, read stats).

Run inside ros2_arm as ubuntu, with the same DDS env as the stack (new desktop terminals have it):

  sim_ctl.py box   crate  -1.07 -0.5 --w 0.4 --h 0.4        # static unmapped box
  sim_ctl.py circle post   0.5  0.5 --r 0.15                # static unmapped cylinder
  sim_ctl.py walker ped --path -0.55,-1.4 -0.55,1.4 --speed 0.2 [--r 0.2] [--mode pingpong|loop|once] [--delay 3]
  sim_ctl.py remove crate
  sim_ctl.py clear
  sim_ctl.py load  /root/ros2_ws/scenarios/s1_box_in_gap.yaml
  sim_ctl.py reset-stats
  sim_ctl.py stats                                           # print one /sim/stats message
"""

import argparse
import json
import sys
import time

import rclpy
from rclpy.node import Node
from std_msgs.msg import String


def build_command(a):
    if a.cmd == 'box':
        return {'op': 'add', 'id': a.id, 'shape': 'box', 'x': a.x, 'y': a.y, 'w': a.w, 'h': a.h}
    if a.cmd == 'circle':
        return {'op': 'add', 'id': a.id, 'shape': 'circle', 'x': a.x, 'y': a.y, 'r': a.r}
    if a.cmd == 'walker':
        path = [[float(v) for v in p.split(',')] for p in a.path]
        return {'op': 'add', 'id': a.id, 'shape': 'circle', 'r': a.r, 'path': path,
                'speed': a.speed, 'mode': a.mode, 'delay': a.delay}
    if a.cmd == 'remove':
        return {'op': 'remove', 'id': a.id}
    if a.cmd == 'clear':
        return {'op': 'clear'}
    if a.cmd == 'load':
        return {'op': 'load', 'file': a.file}
    if a.cmd == 'reset-stats':
        return {'op': 'reset_stats'}
    raise SystemExit(f'unknown command {a.cmd}')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd', required=True)
    for name in ('box', 'circle'):
        s = sub.add_parser(name)
        s.add_argument('id')
        s.add_argument('x', type=float)
        s.add_argument('y', type=float)
        s.add_argument('--w', type=float, default=0.4)
        s.add_argument('--h', type=float, default=0.4)
        s.add_argument('--r', type=float, default=0.2)
    s = sub.add_parser('walker')
    s.add_argument('id')
    s.add_argument('--path', nargs='+', required=True, help='waypoints as x,y x,y ...')
    s.add_argument('--speed', type=float, default=0.15)
    s.add_argument('--r', type=float, default=0.2)
    s.add_argument('--mode', choices=('pingpong', 'loop', 'once'), default='pingpong')
    s.add_argument('--delay', type=float, default=0.0)
    sub.add_parser('remove').add_argument('id')
    sub.add_parser('clear')
    sub.add_parser('load').add_argument('file')
    sub.add_parser('reset-stats')
    sub.add_parser('stats')
    a = p.parse_args()

    rclpy.init()
    node = Node('sim_ctl')
    if a.cmd == 'stats':
        got = []
        node.create_subscription(String, 'sim/stats', lambda m: got.append(m.data), 10)
        end = time.time() + 6
        while not got and time.time() < end:
            rclpy.spin_once(node, timeout_sec=0.2)
        print(got[0] if got else 'no /sim/stats (is start_phase4.sh running, and is your env set?)')
        sys.exit(0 if got else 1)

    pub = node.create_publisher(String, 'sim/obstacle_cmd', 10)
    end = time.time() + 6
    while pub.get_subscription_count() == 0 and time.time() < end:
        rclpy.spin_once(node, timeout_sec=0.1)
    if pub.get_subscription_count() == 0:
        print('no subscriber on /sim/obstacle_cmd: dynamic sim not running, or DDS env differs')
        sys.exit(1)
    msg = String()
    msg.data = json.dumps(build_command(a))
    pub.publish(msg)
    rclpy.spin_once(node, timeout_sec=0.3)
    print('sent', msg.data)
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
