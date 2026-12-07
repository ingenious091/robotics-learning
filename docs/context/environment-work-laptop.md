# Environment: Mac Air, work Pro (M1), Rancher Desktop

## What copying the repo does / does not include

| Copied with folder | Not copied |
|--------------------|------------|
| `ros2_ws/src`, `ros2_ws/maps` | Docker images, containers |
| Plans in `docs/` | Packages installed via `apt` inside old container |

On a **new machine or new container**, run a **smoke test** (below) then continue the current phase. You do **not** need to repeat full Phase 0/1 checklists unless you want a refresher.

## Rancher Desktop (work laptop)

Works like Docker Desktop if the **Docker/Moby** engine is enabled:

```bash
docker version
docker run hello-world
```

Same containers as the Air setup.

### Start GUI stack (Phases 1–4)

Adjust the host path if your clone lives elsewhere:

```bash
docker pull tiryoh/ros2-desktop-vnc:humble

docker run -d --name ros2_gui \
  -p 6080:80 \
  -v "$HOME/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws" \
  --shm-size=1g \
  tiryoh/ros2-desktop-vnc:humble
```

Browser on **that machine:** `http://localhost:6080`

Inside the desktop terminal:

```bash
echo 'export TURTLEBOT3_MODEL=waffle' >> ~/.bashrc
echo 'export GAZEBO_MODEL_PATH=/opt/ros/humble/share/turtlebot3_gazebo/models:/usr/share/gazebo-11/models' >> ~/.bashrc
# Optional belt-and-suspenders (fresh containers): link TurtleBot3 models into Gazebo’s default search path
mkdir -p ~/.gazebo/models && for d in /opt/ros/humble/share/turtlebot3_gazebo/models/*; do ln -sfn "$d" ~/.gazebo/models/$(basename "$d"); done
# new terminal tab, then:
sudo apt update
sudo apt install -y ros-humble-gazebo-ros-pkgs \
  ros-humble-turtlebot3 ros-humble-turtlebot3-msgs ros-humble-turtlebot3-simulations
```

**Phase 2 prep (inside same container, once):**

```bash
sudo apt install -y ros-humble-slam-toolbox ros-humble-navigation2 ros-humble-nav2-bringup
mkdir -p /root/ros2_ws/maps
```

### Smoke test (~15 min)

```bash
ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py
# new tab: teleop + rviz — robot moves, /scan visible
```

If that works, proceed to Phase 2 plan (or **Run B only** if `ros2_ws/maps/tb3_world.yaml` already exists).

**If Gazebo stays on “Preparing your world…” and `spawn_entity` times out:** the world file references `model://turtlebot3_world`, which is not under `/usr/share/gazebo-11/models` until `GAZEBO_MODEL_PATH` or `~/.gazebo/models` symlinks (above) are set. `gzserver` then hangs waiting on Fuel/download and never advertises `/spawn_entity`.

**If teleop does nothing and RViz shows no scan / “Frame [map] does not exist”:** stop everything (`Ctrl+C` in all tabs, then run the **clean slate** steps below). Confirm the sim is alive: `ros2 topic hz /clock` should show ~10 Hz. For RViz with Gazebo, always launch with `use_sim_time:=true` (see Phase 2 canvas Tab 3).

## Before each session: check and clean stale processes (Phases 2–3)

Leftover Gazebo / Nav2 / `robot_state_publisher` processes are a common cause of:

- **`gzserver` exit code 255** on a new launch, **`/clock` missing**, spawn stuck on `/spawn_entity`
- RViz **“Message Filter dropping message”** and Nav2 **`Transform data too old` (`map` → `odom`)** with sim times hundreds of seconds apart
- **Duplicate `/robot_state_publisher`** (ROS warns: nodes share an exact name) → smeared costmaps and stuck navigation

This often happens after **background** launches (`nohup`, `docker exec -d`, a forgotten tab), **Gazebo Reset** without restarting Nav2, or **`pkill` as `ubuntu` when `gzserver` runs as `root`** (process survives — e.g. PID still listed after `pkill`).

### Check (inside `ros2_gui`, after `source /opt/ros/humble/setup.bash`)

```bash
# OS processes — expect 0 before start, or exactly 1 of each when intentionally running
pgrep -a gzserver || echo "no gzserver"
pgrep -a gzclient  || true          # 0 or 1 with GUI
pgrep -a robot_state || echo "no robot_state_publisher"
pgrep -a component_container || echo "no Nav2 container"

# Counts (quick)
echo "gzserver=$(pgrep -c gzserver 2>/dev/null || echo 0) rsp=$(pgrep -c -f robot_state_publisher/robot_state 2>/dev/null || echo 0)"

# ROS graph — duplicate node names should be empty
ros2 node list 2>/dev/null | sort | uniq -d

# Before launching a second Gazebo — must be 0
pgrep gzserver && echo "STOP: gzserver already running" || echo "OK to launch Gazebo"
```

When the stack is **up**, also verify sim time: `ros2 topic hz /clock` (~10 Hz), and `ros2 param get /amcl use_sim_time` → `True` (Nav2/AMCL tab).

### Clean slate (run after `Ctrl+C` in all launch/RViz tabs)

Use **`sudo`** so root-owned `gzserver` from old background runs actually die:

```bash
sudo pkill -9 -f gzserver
sudo pkill -9 -f gzclient
sudo pkill -9 -f component_container
sudo pkill -9 -f "ros2 launch"
sudo pkill -9 -f robot_state_publisher
sudo pkill -9 rviz2 2>/dev/null
sleep 2

pgrep gzserver || echo "no gzserver — good"
pgrep -f component_container || echo "no Nav2 — good"
ros2 node list 2>/dev/null | wc -l   # should be 0 or negligible
```

If the graph looks stale but processes are gone: `ros2 daemon stop && ros2 daemon start`.

### Start order after cleanup (same rules as Phase 3)

0. **Clean slate:** `/root/ros2_ws/scripts/clean_slate.sh` (add `--deep` to also clear core dumps and `/tmp` leftovers). Must print `CLEAN`.  
1. **One** headless Gazebo (no `gzclient`): `ros2 launch /root/ros2_ws/launch/tb3_world_headless.launch.py` — wait until spawn succeeds; **`ros2 topic hz /clock`** ~10 Hz  
2. **One** Nav2 bringup with `use_sim_time:=true`, `map:=.../tb3_world.yaml`, `params_file:=.../nav2_params.yaml`  
3. Set the initial pose (CLI `/initialpose` or `set_initial_pose: true` in AMCL params) until `map → odom` exists  
4. **Last:** RViz with `--ros-args -p use_sim_time:=true` → Nav2 Goal  
5. Optional check: `/root/ros2_ws/scripts/nav2_health.sh` (reports `FROZEN` if the local costmap TF has stalled)  

**Biggest CPU hog found (Oct 2026):** even headless, `gzserver` used ~650% CPU because the stock waffle simulates a 1920×1080@30 Hz camera in software. `tb3_world_headless.launch.py` now spawns `ros2_ws/models/turtlebot3_waffle_nocam` (camera removed): `gzserver` ~50%, load avg 14 → 3, three CLI goals SUCCEEDED with RViz open. RViz itself still costs ~2 cores under VNC; lower its Frame Rate (Global Options 30 → 10) and untick Amcl Particle Swarm / MarkerArray if it lags.  

**DDS transport (Oct 2026):** the TF freeze came back with load only ~8 (RViz goal click). Long-lived `/tf` subscribers (Nav2 container, RViz) went deaf while a fresh `tf2_echo` still worked, which points at Fast DDS shared memory under emulation (unproven). Mitigation: `export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml` (UDP only) in **every** tab, or just run `/root/ros2_ws/scripts/start_stack.sh` (clean slate, Gazebo, Nav2, RViz in the right order, all with that env). First 8-goal run with it: no freeze, RTF ~1.0. Lighter RViz config: `ros2_ws/config/nav2_light.rviz` (10 fps, TF/particles/markers/bumper off).  

**GUI decision (Oct 2026):** RViz inside the VNC browser desktop kept hanging even at low load (software GL + emulated x86 image). The container image is **x86-64 emulated** on the arm64 Mac (`docker exec ros2_gui uname -m` = x86_64) although a native arm64 build of `tiryoh/ros2-desktop-vnc:humble` exists. Preferred GUI now: **Foxglove (Mac app) + `foxglove_bridge` in the container** — `ros2_ws/scripts/start_stack.sh` starts the bridge, run `ros2_ws/scripts/mac_foxglove_tunnel.sh` on the Mac, connect to `ws://localhost:8765`. RViz is opt-in (`start_stack.sh --rviz`).  

**NEW PRIMARY SETUP (Oct 12, 2026) — native arm64, no Gazebo:** container **`ros2_arm`** (`docker run -d --name ros2_arm -p 6081:80 -p 8766:8765 -v ~/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws --shm-size=1g tiryoh/ros2-desktop-vnc:humble` after `docker pull --platform linux/arm64`). Gazebo Classic + `turtlebot3_gazebo` have **no arm64 apt packages**, so the sim is `ros2_ws/tools/fake_tb3_sim.py` (diff-drive + ray-cast lidar on the saved map, wall time, `use_sim_time:=false`). Start: `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_native.sh`; GUI: Foxglove on the Mac → `ws://localhost:8766` (no tunnel). Result: 8/8 goals SUCCEEDED, load ~2, Nav2 ~30% CPU. **Always** set `ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42` in native tabs: containers on the same Docker network otherwise share DDS discovery (old Gazebo TF leaked into the new stack). The old emulated `ros2_gui` is legacy (use it only if you need real Gazebo physics later).  

**Native stack froze too (Oct 13) -> fix = UDP-only DDS.** Symptom on `ros2_arm`: after ~6 min and an idle gap, next goal fails with `Transform data too old ... map to odom`; RViz repeats `Message Filter dropping message ... odom at time <same stamp>`; `/tf` and `/odom` still live (55 Hz), only long-lived subscribers (Nav2 container, RViz) go deaf. Both processes used Fast DDS shared memory (the default). `start_native.sh` now exports `FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml` and it is in `~ubuntu/.bashrc` of `ros2_arm`, so desktop terminals (RViz) inherit it. Soak test `scripts/soak_native.sh` (goal -> 150 s idle -> freshness check): 5 rounds / 14+ min with RViz open, lag 0 s every time. **If you start RViz some other way, make sure that env var is set.**  

**Phase 4 setup (Oct 15, 2026) — same native container, obstacle-capable sim.** `ros2_ws/tools/fake_tb3_sim_dyn.py` subclasses the Phase 3 sim and OR-s a runtime obstacle grid into the lidar ray-cast and collision test (map_server/AMCL still use the original map). Start with `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh` (kills the same process names as `start_native.sh`, so run one or the other). Smoke-tested on a second DDS domain next to the live Phase 3 stack: load average about 1.8 on 10 cores. Optional env overrides: `PARAMS`, `SCENARIO`, `KILL_STALE`, `FOXGLOVE`, `LOG_DIR`, `ROS_DOMAIN_ID`. Plan: `docs/canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx`. **Behind-the-hood + CSV/scenario runner:** `docs/phase4-dynamic-obstacles-simulation-reference.md`.  
**Phase 5 setup (Oct 19, 2026) — same `ros2_arm` stack plus a colcon overlay.** `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh` wraps `start_phase4.sh`, builds `src/warehouse_*` with `colcon build --symlink-install`, and starts `/patrol/waypoints` markers for Foxglove; `~ubuntu/.bashrc` in the container now also sources `/root/ros2_ws/install/setup.bash` (re-source a terminal after the first build of a NEW package such as `warehouse_interfaces`). Ground-truth checker: `scripts/patrol_monitor.sh`. Plan: `docs/canvases/phase5-custom-ros2-application-node-plan.canvas.tsx`. Note: `docker exec ... bash -c` does not read `.bashrc`, so scripts must `source /opt/ros/humble/setup.bash` and the overlay themselves (the repo scripts do).  

Step-by-step with checkpoints: `docs/canvases/phase3-nav2-autonomous-navigation-plan.canvas.tsx`. The headless launch file was only syntax-checked when written; fall back to the stock `turtlebot3_world.launch.py` if it misbehaves.  

Do **not** run a second full Gazebo launch while any `gzserver` is still listed. Do **not** run **slam_toolbox** and **AMCL** together on Run B.

### RViz frozen / robot stuck in RViz but Gazebo moves

**Symptoms:** RViz UI barely clicks; log spam `Message Filter dropping message` … **`queue is full`** or **`timestamp … earlier than all the data in the transform cache`**; `odom` / `base_scan` times **jump backward** (e.g. 49 s then 42 s) in the same log.

**Meaning:** RViz cannot align sensor data with TF in time. The robot **is** moving in Gazebo (`/odom` from sim); the **display** is starved or using a broken time/TF view. Common on **amd64 emulation** when RViz + Gazebo GUI + Nav2 costmaps overload CPU.

**Avoid / fix:**

1. **Launch RViz last**, only after `/clock` is stable ~10 Hz and Nav2 (if used) is up. Always:
   ```bash
   ros2 run rviz2 rviz2 -d $(ros2 pkg prefix nav2_bringup)/share/nav2_bringup/rviz/nav2_default_view.rviz \
     --ros-args -p use_sim_time:=true
   ```
   Plain `rviz2` without `use_sim_time:=true` → this failure mode.

2. **One RViz:** `pgrep -a rviz2` — kill extras; if frozen, `pkill -9 rviz2` and reopen (often enough without restarting Gazebo).

3. **Full clean** if timestamps keep jumping (sim reset or stale processes) — use **Clean slate** above, then start order again. Do not use **Gazebo Reset** mid-session without restarting Nav2 + RViz.

4. **Reduce RViz load** (emulation): disable **Global Costmap** / **Local Costmap** temporarily while debugging; lower **LaserScan** history; set **Fixed Frame** to `odom` briefly — if the model moves, the bug is **`map` → `odom` / AMCL** (set **2D Pose Estimate**). With Nav2, **Fixed Frame** should be **`map`** after initial pose.

5. **Sanity check in a terminal** (while driving in Gazebo):
   ```bash
   ros2 param get /rviz use_sim_time   # if node exists; else you forgot --ros-args on launch
   ros2 topic echo /clock --once
   ros2 topic echo /odom/header/stamp --once
   ```
   Clock and odom stamps should be **close** and **increase** when you move the robot.

6. **Duplicate TF:** `ros2 node list | sort | uniq -d` must be empty (especially duplicate `robot_state_publisher`).

### Nav2 goal stuck, `"map" ... does not exist`, `Unable to transform robot pose into global plan's frame`

**Symptoms (all at once):** keyboard teleop works; a Nav2 goal in RViz makes the robot sit still; `controller_server` spams `"map" passed to lookupTransform argument target_frame does not exist` + `Controller patience exceeded`; `behavior_server` says `Current footprint not available` / `Extrapolation ... Requested time X but the earliest data is at ...`; RViz repeats `Message Filter dropping message: frame 'odom' at time <same number forever>`; BT logs `tick rate 100.00 was exceeded`.

**Root cause (found Oct 2026):** the stack was overloaded (load average ~24-26 on 10 cores, Gazebo RTF ~0.7, `gzserver` ~440% + `gzclient` ~160% + `rviz2` ~150% CPU, all under Rosetta). Under that load, **the Nav2 local costmap / controller TF buffer silently goes deaf** (typically a few seconds after RViz starts). It keeps its last `odom->base_link` sample forever, never sees `map`, so the local costmap stops following the robot and the controller can never transform the plan. The global costmap, planner, AMCL, and RViz keep working, which is why the graph looks "fine". It is **not** a config problem (`nav2_params.yaml` is fine) and **not** fixable by re-sending goals or Gazebo reset; only a Nav2 restart clears it.

**Fingerprint to confirm:** `/local_costmap/published_footprint` header stamp stays constant while `/clock` advances (that constant is the exact odd time RViz keeps printing). `./scripts/nav2_health.sh` checks this for you.

**Prevention (verified: 3/3 goals OK with RViz up after this change):**

1. **Do not run `gzclient`.** Use the headless launch; RViz is your only GUI:
   ```bash
   ros2 launch /root/ros2_ws/launch/tb3_world_headless.launch.py
   ```
   (Same as `turtlebot3_world.launch.py` minus `gzclient`. If you already have the GUI up, `pkill -9 gzclient` as a stopgap.)
2. Start order: Gazebo -> wait `/clock` ~10 Hz -> Nav2 -> **wait until `Managed nodes are active`** -> 2D Pose Estimate (or publish `/initialpose`) -> **only then RViz** (RViz startup is the usual trigger).
3. One RViz only; no leftover `ros2 lifecycle get` / `ros2 param get` CLIs (they hang and add DDS load): `pkill -9 -f "ros2 (lifecycle|param)"`.
4. Before sending goals: `./scripts/nav2_health.sh` -> `RESULT: OK`. If `FROZEN`: `Ctrl+C` Nav2 and RViz, restart Nav2, re-set the pose, then RViz.

**Run Nav2 as the same user as Gazebo (`ubuntu`).** Mixing `root` and `ubuntu` leaves root-owned Fast-DDS files in `/dev/shm` and root-owned `~/.ros/log`; `collect_session_logs.sh` run as root reads `/root/.ros/log`, **not** the `ubuntu` logs where your Nav2/RViz logs live (they are in `/home/ubuntu/.ros/log` inside the container).

## Session logs (for debugging later)

There is **no automatic project-wide log archive** unless you redirect output. By default:

| Location | What it is | Survives container delete? |
|----------|------------|----------------------------|
| **`~/.ros/log/<timestamp>-<hostname>-<pid>/`** | ROS 2 launch logs per run (`launch.log`, per-node `stdout_stderr.log` under subfolders). Launch prints this path on startup. | **No** — lives in the container filesystem unless copied |
| **`/tmp/gazebo.log`, `/tmp/nav2.log`, `/home/ubuntu/stack.log`** | Ad-hoc files from background / helper runs (not part of the repo). | **No** |
| **`ros2_ws/log/`** | **colcon build** logs only — not Gazebo/Nav2 runtime | **Yes** (bind mount) — but wrong folder for nav sessions |

**Recommended:** write **runtime** logs under the bind mount so they stay on your Mac:

```bash
mkdir -p /root/ros2_ws/session_logs   # or /home/ubuntu/... if your shell uses ubuntu; same mount on host: ros2_ws/session_logs/

SESSION=/root/ros2_ws/session_logs/$(date +%Y%m-%d_%H%M%S)
mkdir -p "$SESSION"

# Tab 1 — Gazebo
ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py 2>&1 | tee "$SESSION/gazebo.log"

# Tab 2 — Nav2
ros2 launch nav2_bringup bringup_launch.py use_sim_time:=true \
  map:=/root/ros2_ws/maps/tb3_world.yaml \
  params_file:=/root/ros2_ws/config/nav2_params.yaml 2>&1 | tee "$SESSION/nav2.log"

# Tab 3 — RViz (optional)
ros2 run rviz2 rviz2 -d $(ros2 pkg prefix nav2_bringup)/share/nav2_bringup/rviz/nav2_default_view.rviz \
  --ros-args -p use_sim_time:=true 2>&1 | tee "$SESSION/rviz.log"
```

**After a bad run (before restart or `docker rm`):** use the repo script (writes to bind-mounted `ros2_ws/session_logs/`):

```bash
cd /root/ros2_ws   # same folder as on host: Robotics-learning/ros2_ws
./scripts/collect_session_logs.sh                  # -> session_logs/<timestamp>_postmortem/
./scripts/collect_session_logs.sh rviz_frozen_1    # optional custom label
```

The script copies `~/.ros/log` Nav2/RViz/gzserver logs, the last three launch log dirs, `/tmp/gazebo.log` and `/tmp/nav2.log` if present, plus `processes_and_graph.txt`, `use_sim_time.txt`, and **`error_summary.txt`** (grep counts for TF / AMCL / RViz errors).

On the **host**, logs appear under `Robotics-learning/ros2_ws/session_logs/`. That folder is gitignored — keep locally for postmortems; don’t commit huge logs.

### Optional CLI-only container (Phase 5+)

```bash
docker run -dit --name ros2_dev \
  -v "$HOME/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws" \
  osrf/ros:humble-desktop bash
```

## Air Mac → Pro Mac (same WiFi)

- **SCP often blocked** on corporate WiFi (SSH to `172.30.x.x`).
- **AirDrop / USB / private Git** are reliable.
- **Minimum to copy:** `ros2_ws/maps/` (and `src/` if you have custom packages).
- **Remote browser to Pro:** run `ros2_gui` on Pro with `-p 6080:80`, open `http://<pro-ip>:6080` from Air — only if firewall allows (often blocked at office).

## Persistence (critical)

Always bind-mount:

`-v .../Robotics-learning/ros2_ws:/root/ros2_ws`

Never rely on files stored only inside the container layer.

## Performance

- M1/M2 **Air vs Pro:** both Apple Silicon; **amd64** ROS/Gazebo images use emulation. Pro is faster; not native like Intel amd64.
- Sluggish Gazebo: increase `--shm-size=1g`, drive slower when mapping, stop containers when not in use: `docker stop ros2_gui`.

## Old container on Air (reference)

- Name: `ros2_learning`, image `osrf/ros:humble-desktop`, **no bind mount** — superseded by `ros2_dev` / `ros2_gui` + mounted `ros2_ws`.
