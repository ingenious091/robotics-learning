"""Pure-Python helpers for the named waypoints (no rclpy import, so pytest can run them anywhere).

The YAML format lives in config/warehouse_waypoints.yaml:

    frame_id: map
    patrol_order: [shelf_a, ...]
    waypoints:
      shelf_a: {x: -0.5, y: 1.9, yaw: 1.5708}
"""

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple

import yaml

DEFAULT_WAYPOINTS_FILE = '/root/ros2_ws/config/warehouse_waypoints.yaml'


@dataclass(frozen=True)
class Waypoint:
    name: str
    x: float
    y: float
    yaw: float


def yaw_to_quaternion(yaw: float) -> Tuple[float, float, float, float]:
    """Return (x, y, z, w) for a rotation of `yaw` radians about +z (planar robot)."""
    return 0.0, 0.0, math.sin(yaw / 2.0), math.cos(yaw / 2.0)


def load_waypoints(path: str = DEFAULT_WAYPOINTS_FILE) -> Tuple[str, List[str], Dict[str, Waypoint]]:
    """Load and validate the waypoint file.

    Returns (frame_id, patrol_order, waypoints_by_name). Raises ValueError with a readable message
    if a name in patrol_order is missing or a waypoint lacks x / y / yaw, so the node can fail at
    startup instead of halfway through a patrol.
    """
    data = yaml.safe_load(Path(path).read_text()) or {}
    raw = data.get('waypoints') or {}
    if not raw:
        raise ValueError(f'{path}: no `waypoints` section')
    waypoints: Dict[str, Waypoint] = {}
    for name, spec in raw.items():
        missing = [k for k in ('x', 'y', 'yaw') if k not in (spec or {})]
        if missing:
            raise ValueError(f'{path}: waypoint {name!r} is missing {missing}')
        waypoints[name] = Waypoint(name, float(spec['x']), float(spec['y']), float(spec['yaw']))
    order = list(data.get('patrol_order') or waypoints.keys())
    unknown = [n for n in order if n not in waypoints]
    if unknown:
        raise ValueError(f'{path}: patrol_order names not defined under waypoints: {unknown}')
    return str(data.get('frame_id', 'map')), order, waypoints
