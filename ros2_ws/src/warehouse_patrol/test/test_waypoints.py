"""Offline checks on config/warehouse_waypoints.yaml and the helpers (no ROS graph needed).

Run:  cd /root/ros2_ws && python3 -m pytest src/warehouse_patrol/test -q
"""

import math
from pathlib import Path

import pytest

from warehouse_patrol.waypoints import DEFAULT_WAYPOINTS_FILE, load_waypoints, yaw_to_quaternion

CANDIDATES = [Path(DEFAULT_WAYPOINTS_FILE), Path(__file__).resolve().parents[3] / 'config' / 'warehouse_waypoints.yaml']
WAYPOINTS_FILE = next((str(p) for p in CANDIDATES if p.exists()), None)

# Arena bounds from maps/tb3_world.yaml (112 x 103 cells, 0.05 m, origin -2.95 -2.56).
X_MIN, X_MAX, Y_MIN, Y_MAX = -2.95, 2.65, -2.56, 2.59


@pytest.mark.skipif(WAYPOINTS_FILE is None, reason='waypoints file not found')
def test_file_loads_and_order_is_valid():
    frame, order, wps = load_waypoints(WAYPOINTS_FILE)
    assert frame == 'map'
    assert len(order) >= 3
    assert set(order) <= set(wps)


@pytest.mark.skipif(WAYPOINTS_FILE is None, reason='waypoints file not found')
def test_waypoints_inside_arena_and_apart():
    _, _, wps = load_waypoints(WAYPOINTS_FILE)
    pts = list(wps.values())
    for w in pts:
        assert X_MIN < w.x < X_MAX and Y_MIN < w.y < Y_MAX, w
    for i, a in enumerate(pts):
        for b in pts[i + 1:]:
            assert math.dist((a.x, a.y), (b.x, b.y)) > 0.8, (a.name, b.name)


def test_yaw_to_quaternion_unit_and_axis():
    for yaw in (0.0, 1.5708, -1.5708, math.pi, 3.0):
        x, y, z, w = yaw_to_quaternion(yaw)
        assert x == 0.0 and y == 0.0
        assert abs(z * z + w * w - 1.0) < 1e-9
    assert yaw_to_quaternion(0.0) == (0.0, 0.0, 0.0, 1.0)
