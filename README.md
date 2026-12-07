# Warehouse AMR on ROS 2 + Nav2

A simulated warehouse robot that localizes on a saved map, drives itself between named shelf locations with Nav2, avoids obstacles that are not on the map, and runs a patrol through a custom ROS 2 node. The patrol node enforces its own per-goal deadline, retries and skips goals, and takes live redirect requests.

Built in phases on ROS 2 Humble in Docker on an Apple Silicon Mac, with a test harness that scores every run against simulator ground truth.

## Architecture

```mermaid
flowchart LR
    subgraph Sim["Simulator (tools/fake_tb3_sim_dyn.py)"]
        S["Diff-drive robot<br/>+ ray-cast lidar"]
        O["Runtime obstacles<br/>boxes, walls, walkers"]
    end

    subgraph Nav2["Nav2 stack"]
        M["map_server<br/>maps/tb3_world"]
        A["AMCL"]
        BT["bt_navigator<br/>custom BT nav_p4.xml"]
        P["Smac 2D planner"]
        C["DWB controller"]
        CM["Costmaps<br/>static + voxel + inflation"]
    end

    subgraph App["Application (ros2_ws/src)"]
        PN["warehouse_patrol<br/>patrol_node"]
        SRV["/patrol/go_to_location<br/>GoToLocation.srv"]
    end

    S -- "/scan, /odom, TF" --> A
    S -- "/scan" --> CM
    M --> A
    M --> CM
    A -- "map → odom" --> BT
    BT --> P --> C
    CM --> P
    CM --> C
    C -- "/cmd_vel" --> S
    O --> S
    PN -- "NavigateToPose action" --> BT
    SRV --> PN
    PN -- "/patrol/status" --> F[Foxglove / RViz]
    S -- "/sim/stats (ground truth)" --> H[Scenario runner<br/>+ patrol monitor → CSV]
```

| Layer | What it does | Where |
|---|---|---|
| Simulator | Differential-drive TurtleBot3 (waffle size), 360-ray lidar ray-cast from the map image, collision against walls, plus runtime obstacles the map does not contain (static boxes, pop-up walls, moving walkers). Publishes ground truth: pose, contacts, minimum clearance. | `ros2_ws/tools/fake_tb3_sim.py`, `fake_tb3_sim_dyn.py`, `sim_ctl.py` |
| Map + localization | Occupancy grid built once with `slam_toolbox`, then AMCL localization on later runs. | `ros2_ws/maps/` |
| Navigation | Nav2 with Smac 2D planner, DWB controller, voxel + inflation costmaps and a tuned behavior tree. | `ros2_ws/config/nav2_params.yaml`, `config/bt/nav_p4.xml` |
| Application | `rclpy` patrol node: `NavigateToPose` action client, state machine, deadlines, retry/skip policy, redirect service, status topic, one-command launch. | `ros2_ws/src/warehouse_patrol`, `ros2_ws/src/warehouse_interfaces` |
| Test harness | YAML scenarios (s0–s6) run against Nav2 and scored from `/sim/stats`; patrol monitor checks visit order, leg times and contacts. | `ros2_ws/scenarios/`, `tools/scenario_runner.py`, `tools/patrol_monitor.py`, `ros2_ws/logs/` |

## The patrol node

`patrol_node` visits `shelf_a → shelf_b → shelf_c → shelf_d → dock` from `config/warehouse_waypoints.yaml` and loops.

- **States:** `WAITING_FOR_NAV2`, `SENDING_GOAL`, `NAVIGATING`, `CANCELLING`, `DWELL`, `RETRY_WAIT`, `COMPLETED`, `FAILED`.
- **Own per-goal deadline (45 s by default).** Nav2 alone took about 130 s to abort a goal placed inside an unmapped obstacle (6 behavior-tree retries plus waits), so the node cancels earlier and moves on.
- **Failure policy:** configurable attempts per goal, skip after the last attempt, stop after N consecutive skips, loop limit.
- **Redirects:** the `/patrol/go_to_location` service (custom `GoToLocation.srv`) can send the robot to a named location mid-patrol. It cancels the current goal, waits for the old result before sending the new one, and the latest request wins. Normal patrol resumes afterwards.
- **Startup safety:** the launch file refuses to start a second simulator/Nav2 stack if one is already running (`with_stack:=false` reuses an existing stack). Two overlapping stacks once caused inconsistent geometry and repeated aborts.
- **Status:** JSON on `/patrol/status` once a second (state, target, attempt, completed loops, last outcome, visited, skipped, pending redirect).

All limits are ROS parameters in `src/warehouse_patrol/config/patrol_params.yaml`.

## Results

All numbers come from the CSVs in `ros2_ws/logs/`, scored against simulator ground truth rather than the robot's own estimate.

**Patrol (Phase 5)**, `logs/phase5/p54_launch_recovery_20261208.csv`:

- Two full loops: **10/10 goals reached, in order, 0 contacts**.
- Leg times 11.5–20 s; final position error 0.15–0.32 m.

**Obstacle scenarios (Phase 4)**, `logs/phase4/baseline.csv`, two batches of three runs each:

| Scenario | What happens | Result |
|---|---|---|
| s0 baseline | Empty route | 6/6 succeeded, ~13 s, 0 contacts |
| s1 box in gap | Unmapped box in a pillar gap | 6/6 succeeded, 24–31 s, min clearance 0.08–0.14 m, 0 contacts |
| s2 pop-up box | Box appears in front of the moving robot | 6/6 succeeded, 26–35 s, 0 contacts |
| s4 walker cross | Person-sized obstacle crosses the path | 6/6 succeeded, 17–23 s, min clearance 0.29–0.42 m, 0 contacts |
| s3 wall block | Route fully blocked | Aborts after ~16 recoveries with 0 contacts (expected); succeeds once the wall is removed |

**Tuning (Phase 4)**, one parameter at a time, `logs/phase4/param_tuning.csv`:

| Change | Outcome | Decision |
|---|---|---|
| `inflation_radius` 0.80 | s2 timed out, s4 aborted after 22 recoveries | Too wide: pillar gaps look closed |
| `inflation_radius` 0.30 | s2 timed out | Too tight |
| DWB `BaseObstacle.scale` 0.10 | s1 and s2 timed out | Critic too strong for narrow gaps |
| DWB `BaseObstacle.scale` 0.01 | All passed, slower | Softer but workable |
| **Kept:** `inflation_radius` 0.55, `BaseObstacle.scale` 0.02 | All scenarios pass | |

## Run it

Requires Docker (Docker Desktop or Rancher Desktop). Uses a native arm64 image, no Gazebo.

```bash
git clone https://github.com/ingenious091/robotics-learning.git ~/Desktop/Robotics-learning

docker run -d --name ros2_arm -p 6081:80 -p 8766:8765 \
  -v ~/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws \
  --shm-size=1g tiryoh/ros2-desktop-vnc:humble

docker exec -it ros2_arm bash -c "apt update && apt install -y \
  ros-humble-navigation2 ros-humble-nav2-bringup ros-humble-foxglove-bridge \
  ros-humble-slam-toolbox python3-numpy python3-yaml"
```

Start the simulator, Nav2 and the patrol:

```bash
docker exec -u ubuntu -e PATROL=1 ros2_arm /root/ros2_ws/scripts/start_phase5.sh
docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/stop_phase5.sh   # when done
```

Watch it in the Foxglove desktop app at `ws://localhost:8766` (layout: `ros2_ws/config/foxglove_nav2_layout.json`) or the browser desktop at `http://localhost:6081`.

Useful extras, from a shell inside the container (`docker exec -it -u ubuntu ros2_arm bash`, with ROS and `install/setup.bash` sourced):

```bash
# Send the robot somewhere mid-patrol
ros2 service call /patrol/go_to_location warehouse_interfaces/srv/GoToLocation "{location: shelf_c}"

# Drop a 0.4 m unmapped crate into the map
python3 /root/ros2_ws/tools/sim_ctl.py box crate -1.07 -0.5 --w 0.4 --h 0.4

# Run scored obstacle scenarios (CSV in ros2_ws/logs/phase4/)
/root/ros2_ws/scripts/run_scenarios.sh --tag mytest s0_baseline s1_box_in_gap s4_walker_cross
```

Full environment notes and known setup issues: [docs/context/environment-work-laptop.md](docs/context/environment-work-laptop.md).

## Known limitations

- **Phases 3–5 use a custom lightweight simulator, not Gazebo.** Gazebo Classic and `turtlebot3_gazebo` have no arm64 packages, and the emulated x86 image suffered TF freezes and high CPU load under Nav2. Phases 0–2 (teleop, TF, SLAM mapping, AMCL) ran in Gazebo with TurtleBot3. The custom sim models kinematics, lidar and collisions, but not wheel slip, inertia or sensor noise.
- **Not yet verified:** a 15-minute soak test and three repeated cold starts. The results above come from single clean runs and small batches.
- **Deferred in the patrol node:** handling a redirect that arrives while a goal is still being accepted, and per-goal serial numbers to drop stale results.
- **DWB avoids obstacles locally but does not reroute globally** around a fully blocked aisle; that case ends in recoveries and an abort (scenario s3).

## Repo layout

```
ros2_ws/
├── src/warehouse_patrol/      patrol node, params, launch, tests
├── src/warehouse_interfaces/  GoToLocation.srv
├── src/robot_telemetry/       C++ (rclcpp) talker/listener warm-up
├── maps/                      saved occupancy grid
├── config/                    Nav2 params, behavior tree, waypoints, Foxglove layout
├── tools/                     simulator, scenario runner, patrol monitor, benchmarks
├── scenarios/                 s0–s6 obstacle scenarios
├── scripts/                   start/stop, scenario and health scripts
└── logs/                      scored CSVs from Phases 4 and 5
docs/                          phase plans and revision notes (start at docs/README.md)
output/                        revision PDF/DOCX for Phases 1–4
```
