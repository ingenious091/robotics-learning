# Project context (warehouse AMR learning path)

**Anchor project:** Simulated **warehouse AMR** — TurtleBot3 in Gazebo, map + AMCL, Nav2 autonomous navigation, obstacle tuning, custom patrol node, optional FastAPI fleet wrapper (Phases 0–6). Option 1 (A→B nav + obstacle avoidance), not SLAM-first.

**Learning style:** Build-first; pause to understand inner-ring concepts (SLAM math, Kalman) when the project forces them — don’t front-load reading.

**Estimated effort (core Phases 0–5):** ~55–85 focused hours; ~4–6 weeks at ~15–16 h/week.

## Phase status (update as you go)

| Phase | Topic | Status |
|-------|--------|--------|
| 0 | Docker + ROS2 Humble + Gazebo + TurtleBot3 + bind-mounted `ros2_ws` | Done (Air); **redo container smoke test on each new machine** |
| 1 | Teleop, RViz, tf (`odom`/`base_link`/`base_scan`), odometry drift | Done (Air) |
| 2 | Map once (`slam_toolbox`) + save map; fresh run + AMCL localization | In progress / plan in `docs/canvases/phase2-*` |
| 3 | Nav2 autonomous navigation | Not started |
| 4 | Dynamic obstacles + recovery tuning | In progress — sim + scenarios + baseline CSV; see [phase4 simulation reference](../phase4-dynamic-obstacles-simulation-reference.md) |
| 5 | Custom ROS2 application node (patrol / goals) | Core learning/implementation complete (5.1–5.4), with 5.3 acceptance-window handling/goal serials explicitly deferred. Final clean baseline: two loops, ten successful goals, zero contacts, health OK. Three cold-start repetitions, combined soak and walker-contact follow-up remain unverified; full original checklist is not claimed passed. See [patrol revision](../phase5-patrol-node-revision.md). |
| 6 | Optional FastAPI over nav | Deferred (8 Dec 2026) — focus moved to the portfolio write-up after Phase 5 |

## Environment (summary)

- **Not using a full Ubuntu VM** on Mac — **Docker** with:
  - **`ros2_dev`** (optional): CLI-only `osrf/ros:humble-desktop`, bind mount
  - **`ros2_gui`**: `tiryoh/ros2-desktop-vnc:humble`, port **6080**, browser desktop for Gazebo/RViz
- **Phases 1–4:** run everything inside **`ros2_gui`** (separate container network from `ros2_dev`).
- **Workspace on host:** `ros2_ws/` mounted at `/root/ros2_ws` — **maps and `src/` survive container delete**; `apt install` inside container does not — reinstall packages on new machine/container.
- **Apple Silicon:** images are often **amd64** → emulation; Pro Mac helps (more CPU/RAM) but same limitation unless native arm64 images.

Details: [environment-work-laptop.md](environment-work-laptop.md).

## ROS 2 workspace artifacts

- **`ros2_ws/src/robot_telemetry`:** C++ ament_cmake talker/listener (Phase 0 exercise).
- **`ros2_ws/maps/`:** Saved occupancy grid (`.pgm` + `.yaml`) after Phase 2 — **copy this folder when moving machines** to skip re-mapping.

## Phase 4 setup (native arm64, no Gazebo)

- **How it works (revision):** [phase4-dynamic-obstacles-simulation-reference.md](../phase4-dynamic-obstacles-simulation-reference.md) — two-world model (saved map vs runtime obstacles), `/sim/obstacle_cmd`, lidar/collision merge, scenario runner, CSV columns; **Steps 4.2–4.3** (popup + s3 recovery); **Step 4.4** (inflation/DWB tuning, `ros2 param get`, voxel vs obstacle layer, `param_tuning.csv` lessons, what “tuned params” means for 4.5); **Step 4.5** (s4/s5 moving obstacles); **local vs global replan + fleet reroute** (DWB does not reroute globally).
- **Sim:** `ros2_ws/tools/fake_tb3_sim_dyn.py` = Phase 3 fake sim + runtime obstacles (static boxes/circles, moving walkers) that the saved map does not contain. Control with `tools/sim_ctl.py`; ground truth on `/sim/stats`, markers on `/sim/obstacles`.
- **Start:** `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh` (do not run together with `start_native.sh`).
- **Test cases:** `ros2_ws/scenarios/s0..s6_*.yaml`, run with `/root/ros2_ws/scripts/run_scenarios.sh --tag NAME <scenarios>`; CSVs in `ros2_ws/logs/phase4/`.
- Gazebo Fortress on arm64 (`ros-humble-ros-gz-sim`) was NOT tried; listed as an optional last-step spike in the Phase 4 canvas.

## Phase 5 setup (same native stack, plus an application layer)

- **Core learning/implementation complete (8 Dec 2026):** [phase5-patrol-node-revision.md](../phase5-patrol-node-revision.md) covers steps 5.1–5.4: callbacks, states, cancellation, retry/skip policy, redirect service, YAML configuration, both launch modes, overlapping-stack recovery, commands and final baseline evidence. Default loop limit is two index wraps (`max_loops: 0` means unlimited); skips and redirect jumps mean this does not guarantee complete tours. Original unverified validation and explicitly deferred 5.3 hardening are kept separate from this core completion status.
- **Revision:** [phase5-navigate-to-pose-action-reference.md](../phase5-navigate-to-pose-action-reference.md) — `NavigateToPose` goal/feedback/result, `/navigate_to_pose` clients vs server, patrol sequence diagram, rclpy mapping for 5.1.
- **Start:** `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh` — runs `start_phase4.sh` (dynamic sim + Nav2 + Foxglove), `colcon build --symlink-install` of every `src/warehouse_*` package, and publishes the named locations on `/patrol/waypoints`. `docker exec -e PATROL=1 ...` also starts the patrol node. New desktop terminals source `install/setup.bash` via `~/.bashrc`.
- **Waypoints:** `ros2_ws/config/warehouse_waypoints.yaml` (`dock`, `shelf_a..d`, `patrol_order`), each ≥ 0.5 m from walls/pillars and driven to once through Nav2 (all SUCCEEDED, legs 10–21 s).
- **Packages:** `ros2_ws/src/warehouse_patrol` (ament_python) implements waypoint loading, the action client/patrol loop, status publishing, accepted-goal deadline (default 45 s), cancellation, configurable attempts/skips/dispatch interval/loop limit, plus `config/patrol_params.yaml` and `launch/patrol.launch.py`. `ros2_ws/src/warehouse_interfaces` (ament_cmake) generates `GoToLocation.srv`; the patrol declares this dependency and serves `/patrol/go_to_location`. The original skeleton docstring is historical.
- **5.4 startup incident/fix (8 Dec 2026):** full `ros2 launch warehouse_patrol patrol.launch.py` was run while a development-script simulator/Nav2 stack still existed; two actual simulators and two Nav2 containers produced inconsistent RViz geometry and repeated aborts. The launch now checks existing robot processes before starting children and refuses overlap. Use `with_stack:=false` against an existing stack with no patrol node, or stop the old session as root before a full launch. `COMPLETED` leaves the old patrol process alive; stop it before launching another. One clean recovery baseline completed two loops (ten successful goals, ten arrivals in order, zero contacts); final saved health showed one Nav2 container, no duplicate names, fresh footprint (1 s lag) and valid map-to-odom. Evidence: `ros2_ws/session_logs/p54_duplicate_stack_20261208/`, recovery batch `ros2_ws/logs/phase5/p54_launch_recovery_20261208.csv`. Three repeated cold starts and the 15-minute soak remain unverified.
- **5.3 chosen checkpoint (8 Dec 2026):** the user confirmed single redirects and expanded state handling working and considers this enough for the learning step. Valid names in `patrol_order` can redirect during `NAVIGATING`, replace pending intent during `CANCELLING`, or reschedule during `DWELL`, `RETRY_WAIT` and `WAITING_FOR_NAV2`. Invalid names and requests during `SENDING_GOAL`, `COMPLETED` or `FAILED` are refused. Cancellation waits for the old terminal result before scheduling; the latest accepted request wins, and normal patrol resumes after the requested target. No detailed per-state/stress log was supplied. Acceptance-window redirect handling and per-goal serial guards were proposed but deliberately skipped; do not assume they exist or require them before continuing the user's learning. Cancellation acknowledgements/missing-result recovery remain follow-ups.
- **Checker:** `scripts/patrol_monitor.sh --tag NAME --stop-after-all` reads ground truth (`/sim/stats`) and reports visited waypoints, order, leg times, contacts; CSV in `ros2_ws/logs/phase5/`.
- **Measured facts that shape the design:** a goal inside an unmapped obstacle (`sim_ctl.py box ... 0.6x0.6` on `shelf_c`) is ABORTED only after about 130 s with `nav_p4.xml` (6 outer retries + 5 s waits), so the node needs its own per-goal deadline. A launch file can start sim + Nav2 + node together, but the node starts about 7 s before Nav2 is active and must wait/retry.

## Plan overview

- **`docs/canvases/warehouse-amr-execution-plan`** — full phase breakdown Phases 0–6

## Key technical reminders

- **`use_sim_time:=true`** for all sim + SLAM + Nav2 launches when using Gazebo (including RViz).
- **One sim, one Nav2 stack:** before each session, **check and kill stale `gzserver` / Nav2 / duplicate `robot_state_publisher`** — see [environment-work-laptop.md — Before each session](environment-work-laptop.md#before-each-session-check-and-clean-stale-processes-phases-23). Leftover processes (including **root-owned `gzserver`**) caused `map→odom` TF vs sim-time mismatches and failed long Nav2 goals in practice.
- **Phase 1:** no `map` frame — only `odom` → `base_link` → sensors.
- **Phase 2:** two runs — **Run A** SLAM (build map), **Run B** AMCL only (never both publishing `map→odom`).
- **Initial pose** required for AMCL (`2D Pose Estimate` in RViz).
