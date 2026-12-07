# Phase 4 — Dynamic obstacle simulation (revision notes)

**Purpose:** Explain how the **native arm64** stack simulates obstacles that are **not** on the saved map, how Nav2 discovers them, how **`run_scenarios.sh`** drives tests, and how to read **`logs/phase4/*.csv`**. Use this when revising Phase 4 or changing `fake_tb3_sim_dyn.py`, scenarios, or costmap tuning.

**Related:**

- Execution plan (steps, checkpoints): [canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx](canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx)
- Phase 3 Nav2 graph (unchanged Nav2 side): [phase3-nav2-autonomous-navigation-reference.md](phase3-nav2-autonomous-navigation-reference.md)
- Environment / container: [context/environment-work-laptop.md](context/environment-work-laptop.md) ( **`ros2_arm`**, `start_phase4.sh` )
- Code: `ros2_ws/tools/fake_tb3_sim.py`, `fake_tb3_sim_dyn.py`, `scenario_runner.py`, `sim_ctl.py`, `ros2_ws/scenarios/*.yaml`

**Stack reminder:** Same **real Nav2** and **`nav2_params.yaml`** as Phase 3. Only the simulator changes: **`fake_tb3_sim_dyn.py`** instead of **`fake_tb3_sim.py`**. Wall time, **`use_sim_time:=false`**, DDS env (`ROS_LOCALHOST_ONLY=1`, `ROS_DOMAIN_ID=42`, `FASTRTPS_DEFAULT_PROFILES_FILE=.../fastdds_no_shm.xml`).

---

## One-sentence mental model

The **saved PGM map** feeds map_server, AMCL, and the global costmap **static layer**; a **separate in-memory obstacle layer** in the sim is merged only into **lidar ray-casts and robot collision**, so Nav2 treats runtime boxes and walkers as **sensor-visible clutter** until `/scan` and costmaps mark them—not as edits to the map file.

---

## Two representations of the world

| Representation | Where it lives | Who reads it |
|----------------|----------------|--------------|
| **Saved map** | `ros2_ws/maps/tb3_world.pgm` → `occ_static` in the sim; map_server loads the same YAML/PGM | **map_server** (static costmap layer), **AMCL**, global planner on static free space |
| **Runtime obstacles** | Dict `obstacles[id → Obstacle]` inside **`fake_tb3_sim_dyn`** | **Only the dynamic sim** (until Nav2 sees them via **`/scan`**) |

Nav2’s map file is **never rewritten**. “Unmapped” means: **not in the PGM**, but **can appear on `/scan`** once the sim ORs them into `self.occ`.

---

## Architecture (data flow)

```mermaid
flowchart TB
  subgraph host["Mac — bind mount"]
    PGM["tb3_world.pgm / .yaml"]
    YAML["scenarios/*.yaml"]
    CSV["logs/phase4/*.csv"]
  end

  subgraph sim["fake_tb3_sim_dyn"]
    STATIC["occ_static from PGM"]
    OBS["obstacles dict"]
    MERGE["self.occ = occ_static OR mask"]
    SCAN["/scan ray-cast"]
    COLL["collision / cmd_vel integrate"]
    STATS["/sim/stats"]
    MARK["/sim/obstacles markers"]
    CMD["sub: /sim/obstacle_cmd"]
  end

  subgraph nav["Nav2 — unchanged from Phase 3"]
    MS[map_server]
    AMCL[amcl]
    LC[local costmap]
    GC[global costmap]
    N2[navigate_to_pose]
  end

  subgraph runner["scenario_runner / sim_ctl"]
    PUB["pub: /sim/obstacle_cmd"]
    ACT["action: navigate_to_pose"]
  end

  PGM --> STATIC
  PGM --> MS
  YAML --> runner
  PUB --> CMD
  CMD --> OBS
  OBS --> MERGE
  STATIC --> MERGE
  MERGE --> SCAN
  MERGE --> COLL
  SCAN --> LC
  MS --> GC
  AMCL --> N2
  LC --> N2
  GC --> N2
  ACT --> N2
  N2 -->|/cmd_vel| COLL
  STATS --> runner
  runner --> CSV
  MARK --> Foxglove["Foxglove / RViz optional"]
```

---

## Topic wiring: who publishes, who consumes

**Short version:** One node (`fake_tb3_sim`, class `DynSim`) owns one grid, **`self.occ`**. Your tools edit it through **`/sim/obstacle_cmd`**; the lidar ray-cast and the collision test both read it. **Nav2 never subscribes to `/sim/*`**. It only notices obstacles because **`/scan`** changes.

```mermaid
flowchart LR
  subgraph tools["Your tools"]
    CTL["sim_ctl.py"]
    RUN["scenario_runner.py"]
  end

  subgraph sim["fake_tb3_sim node (DynSim)"]
    OBS["obstacles dict"]
    OCC["self.occ = map grid OR obstacle mask"]
    PHYS["step 50 Hz: drive + collision"]
    LIDAR["publish_scan 5 Hz: ray-cast"]
    OBS --> OCC
    OCC --> PHYS
    OCC --> LIDAR
  end

  subgraph nav["Nav2"]
    MS["map_server"]
    AMCL["amcl"]
    LC["local costmap"]
    GC["global costmap"]
    CTRL["controller_server"]
  end

  FOX["Foxglove"]
  PGM["tb3_world.pgm"]

  CTL -->|"/sim/obstacle_cmd"| OBS
  RUN -->|"/sim/obstacle_cmd"| OBS
  RUN -->|"navigate_to_pose action"| nav
  sim -->|"/sim/stats"| CTL
  sim -->|"/sim/stats"| RUN
  sim -->|"/sim/obstacles"| FOX

  LIDAR -->|"/scan"| LC
  LIDAR -->|"/scan"| GC
  LIDAR -->|"/scan"| AMCL
  PHYS -->|"/odom + TF"| nav
  CTRL -->|"/cmd_vel"| PHYS

  PGM --> MS
  PGM --> OCC
  MS -->|"/map"| GC
  MS -->|"/map"| AMCL
```

| Direction | Topic | Type | Rate | Other end |
|---|---|---|---|---|
| Subscribes | **`/cmd_vel`** | `Twist` | on demand | Nav2 controller (after velocity smoother) |
| Subscribes | **`/sim/obstacle_cmd`** | `String` (JSON) | on demand | `sim_ctl.py`, `scenario_runner.py` |
| Publishes | **`/odom`**, TF **`odom → base_footprint`** | `Odometry`, TF | 50 Hz | Nav2 (controller, costmaps, AMCL) |
| Publishes | static TF **`base_footprint → base_link → base_scan`** | TF | once | Anything that needs the lidar frame |
| Publishes | **`/scan`** | `LaserScan` (best effort) | 5 Hz | AMCL, local costmap, global costmap |
| Publishes | **`/sim/stats`** | `String` (JSON) | 2 Hz | `sim_ctl.py stats`, `scenario_runner.py` (CSV) |
| Publishes | **`/sim/obstacles`** | `MarkerArray`, frame `map` | 5 Hz | Foxglove / RViz (display only) |

`/map` comes from **map_server** (loads the same PGM), **not** from the sim. The sim reads the PGM itself to build **`occ_static`**.

### Why one grid is enough

In the base sim, **`is_occupied(x, y)`** looks up **`self.occ`**, and both **`publish_scan`** (ray-cast) and **`collides`** (12 points on the 0.18 m robot circle) call it. The dynamic sim leaves both of those functions alone. **`update_dyn`** (20 Hz) just reassigns **`self.occ = occ_static | mask`**, so the next scan sees the obstacle and the next drive step is blocked by it. Same loop: **`min_clearance_m`** and **`contacts`**.

### Walkthrough: `sim_ctl.py box crate -1.05 -0.5`

1. **`sim_ctl.py`** builds `{"op":"add","id":"crate","shape":"box",...}`, waits (≤ 6 s) for a subscriber on **`/sim/obstacle_cmd`**, publishes once, exits.
2. Sim **`on_obstacle_cmd`** parses the JSON and stores **`obstacles["crate"]`**.
3. ≤ 50 ms: **`update_dyn`** rasterizes the box into **`self.occ`**.
4. ≤ 200 ms: **`publish_scan`** sends **`/scan`** with shorter ranges at the box.
5. Local costmap (~5 Hz) and global costmap (~1 Hz) mark the lidar hits and inflate them. DWB steers around the box; the planner reroutes on the next BT replan.
6. AMCL still matches against the original map, so to AMCL the box is unexplained clutter.
7. **`/sim/obstacles`** draws the box in Foxglove; **`/sim/stats`** starts reporting **`min_clearance_m`**.

**Moving obstacles** take the same path. **`Obstacle.position()`** computes the position from elapsed **`time.monotonic()`** along a fixed polyline; walkers ignore the robot.

**`sim_ctl.py stats`** is the read side. It subscribes to **`sim/stats`** (relative name → **`/sim/stats`**), spins up to 6 s for one message, prints it. "No /sim/stats" almost always means the sim isn't running or the terminal has a different DDS env (`ROS_DOMAIN_ID`).

---

## Base sim (`fake_tb3_sim.py`)

Phase 3 simulator (subclassed, not forked):

- Loads map YAML → PGM → boolean grid **`self.occ`** (occupied if pixel &lt; 240).
- **50 Hz:** integrate diff-drive from **`/cmd_vel`**, collision via **`is_occupied()`** on robot circle + samples.
- **5 Hz:** 360-ray lidar **`/scan`** by stepping along rays until **`is_occupied`** hits.
- Publishes **`/odom`**, TF **`odom → base_footprint`**, static TF to **`base_scan`**.
- **Wall clock** only (no **`/clock`**).

Anything that reads **`self.occ`** automatically “sees” runtime obstacles once the dynamic layer updates **`self.occ`**.

---

## Dynamic layer (`fake_tb3_sim_dyn.py`)

### Startup

- Copies map grid to **`occ_static`**; precomputes world-coordinate meshes **`X`, `Y`** for rasterizing shapes.
- Subscribes **`/sim/obstacle_cmd`** (`std_msgs/String` JSON).
- Optional launch param **`scenario:=/path/to.yaml`** preloads **`obstacles:`** from file (same shape as scenario YAML).
- Timers: **20 Hz** `update_dyn`, **2 Hz** `/sim/stats`, **5 Hz** `/sim/obstacles` markers.

### Obstacle model (`Obstacle` class)

- **Shapes:** `circle` (radius `r`), axis-aligned **`box`** (`w` × `h`).
- **Static:** fixed `x`, `y` from spec.
- **Moving:** polyline **`path`**, speed **`speed`**, mode **`pingpong` | `loop` | `once`**, optional **`delay`**. Position from **wall time** since add (`time.monotonic()`), no physics engine.

### `update_dyn` (core mechanism)

Every 50 ms:

1. For each obstacle, compute **`(x, y)`** (static or along path).
2. Rasterize into boolean **`mask`** on the map grid (circle or box test against **`X`, `Y`**).
3. **`self.occ = occ_static | mask`** — walls plus runtime blobs.
4. Track **`min_clearance_m`** (robot circle vs runtime obstacle edges) and **`contacts`** (gap ≤ 5 cm, rising edge counted once). **Only runtime obstacles**—not saved walls.

If **`obstacles`** is empty, **`self.occ = occ_static`** and contact tracking resets for that cycle.

### Control protocol (`/sim/obstacle_cmd`)

JSON in **`String.data`** (see also **`sim_ctl.py`** CLI):

| `op` | Effect |
|------|--------|
| **`add`** | Insert/replace by **`id`**; fields: `shape`, `x`, `y`, `r` or `w`/`h`, optional `path`, `speed`, `mode`, `delay` |
| **`remove`** | Drop **`id`** |
| **`clear`** | Remove all runtime obstacles |
| **`load`** | **`file`**: YAML with **`obstacles:`** list |
| **`reset_stats`** | Zero contacts and min clearance (used at start of each scored run) |

Bad JSON is logged; it does **not** crash the sim.

### Debug / metrics topics (Nav2 does not use these for planning)

| Topic | Message | Role |
|-------|---------|------|
| **`/sim/stats`** | JSON string | Ground-truth **`x`, `y`, `yaw`**, **`contacts`**, **`min_clearance_m`**, obstacle count |
| **`/sim/obstacles`** | `MarkerArray`, frame **`map`** | Foxglove/RViz view of runtime geometry (orange static, amber moving) |

---

## How Nav2 “learns” about an unmapped box

1. **Global plan (first tick):** Static layer still shows the pillar gap as **free** (box not in PGM).
2. **Lidar:** Rays use merged **`self.occ`** → **`/scan`** ranges shorten when the box is in view.
3. **Costmaps:** Obstacle / voxel / inflation layers mark hits from **`/scan`** (and rolling window on local map).
4. **Behavior:** Replanner + controller react; recoveries increment if the BT runs spin/backup/clear etc.

AMCL continues to localize against the **original** map; it does not get synthetic walls from **`obstacle_cmd`**.

**`--settle` (default 2.5 s)** in **`scenario_runner`:** wait after **`add`** so static obstacles are on the grid and scans can populate costmaps **before** the measured navigation goal.

**Mid-route adds (s2):** Scenario **`events:`** list **`{at: seconds, op: add, ...}`**; runner sends extra **`add`** commands while the action is in flight—exercises local marking + replan after the first plan assumed a clear corridor.

---

## Step 4.2 — Mid-route popup flow (s2): costmaps, controller, planner

**Checkpoint question:** Which costmap saw the obstacle first? What did the controller do? What did the planner do?

**Scenario:** `scenarios/s2_popup_box.yaml` — drive from `(-2, -0.5)` to `(1.6, -0.5)`; at **t = 4 s** after goal accept, a box appears at `(0.0, -0.5)` on the lane. The PGM still says that cell is free; only **`/scan`** + costmaps learn about it.

### End-to-end sequence

```mermaid
sequenceDiagram
  participant Sim as fake_tb3_sim_dyn
  participant Scan as /scan
  participant LC as local costmap
  participant GC as global costmap
  participant DWB as controller FollowPath
  participant BT as bt_navigator
  participant Plan as planner SmacPlanner2D

  Note over BT,Plan: t=0: goal sent, plan assumes clear corridor through (0,-0.5)
  BT->>Plan: compute path
  Plan->>GC: read static + (no box yet)
  Plan-->>BT: path on /plan
  BT->>DWB: follow path (10 Hz)

  Note over Sim: t=4s: pallet add via events
  Sim->>Scan: shorter ranges on box
  Scan->>LC: mark + clear (5 Hz updates)
  Scan->>GC: same scan (1 Hz updates)
  LC->>DWB: inflated costs in 3m window
  DWB->>Sim: cmd_vel steer / slow (local avoid)

  GC->>Plan: box on global grid
  BT->>Plan: replan (path invalid / timer)
  Plan-->>BT: new /plan around box
  DWB->>Sim: track new path
```

**First in the chain:** sim ORs the box into **`self.occ`** → next **`/scan`** (~5 Hz in the fake sim). **First effect on motion:** **local costmap**, because the controller reads it every cycle; **global** marks the same hits but updates slower in our params.

### Local vs global (this repo’s `config/nav2_params.yaml`)

| | **Local costmap** | **Global costmap** |
|---|-------------------|---------------------|
| **Frame** | `odom`, rolling window (**3×3 m** in `p3_final`; **4×4 m** after Step 4.4D) | `map`, full warehouse |
| **Update / publish** | **5 Hz / 2 Hz** | **1 Hz / 1 Hz** |
| **Layers** | **VoxelLayer** + inflation in `p3_final`; **ObstacleLayer** + inflation after 4.4D (no static layer on local) | static + ObstacleLayer + inflation |
| **Sensor** | Same **`/scan`**, `obstacle_max_range: 2.5` m | Same **`/scan`** |

Both maps receive the **same** laser message. For step 4.2, say: *local marks first in the control loop (faster updates + feeds DWB); global marks for replanning, often within ~1 s.*

### Two loops (mental model)

| Loop | Rate | Input | Output |
|------|------|--------|--------|
| **Control** | 10 Hz (`controller_frequency`) | **local** costmap + current **`/plan`** | **`/cmd_vel`** |
| **Planning** | ~1 Hz (BT + `expected_planner_frequency`) | **global** costmap + goal | new **`/plan`** |

The popup **invalidates** the straight-line global plan. **Local** gives immediate “avoid this blob”; **global + planner** publish the new route. **BT** (`navigate_to_pose_w_replanning_and_recovery.xml`) runs **FollowPath** and re-invokes the planner when the path is invalid or on replan ticks.

### What the controller does (DWB `FollowPath`)

- Does **not** replan; short horizon (`sim_time: 1.7` s), **10 Hz**.
- Scores trajectories with critics; **`BaseObstacle.scale: 0.02`** is low — inflation on the **local** map does most avoidance.
- After the box appears: typically **slow + lateral nudge** on the **old** path until a new plan arrives; **`min_clearance_m`** in CSV (~0.07–0.08 m on s2) is ground truth vs runtime obstacles.
- If no valid trajectory or **progress_checker** fails (0.5 m in 10 s), **FollowPath** fails → BT **recoveries** (spin, backup, clear costmaps). High **`recoveries`** with **SUCCEEDED** still means the recovery loop fired while sorting out the block.

### What the planner does (SmacPlanner2D)

- Runs when BT calls **`compute_path_to_pose`**, using **global** costmap (static walls + obstacle layer from **`/scan`** + inflation).
- **Before t = 4 s:** static layer shows aisle free → first plan goes through `(0, -0.5)`.
- **After** global obstacle layer marks the box: BT replans → new **`/plan`** detours around inflated costs; controller then tracks that path.

### Three-sentence template (checkpoint 4.2)

1. **Costmap:** Popup shows on **`/scan`** first; **local** costmap marks it before driving changes; **global** marks the same obstacle for the planner (slower update rate).
2. **Controller:** **DWB** uses **local** inflated costs to **steer and slow**; may pass very close (**`min_clearance_m`**) without **`contacts`**; repeated **FollowPath** failures drive **recoveries** in the log.
3. **Planner:** Once the **global** obstacle layer includes the box, **SmacPlanner2D** **replans** and **`/plan`** switches from a straight line to a **detour**.

### What to watch on a study run

**Foxglove** (`ws://localhost:8766`): time-align **`/sim/obstacles`** (box at 4 s) → **Local Costmap** → **Global Costmap** → **`/plan`** jump → **`/cmd_vel`**.

**Logs:**

```bash
tail -f /tmp/native/nav2.log
```

Look for **`compute_path`**, **`FollowPath`**, **`recovery`**, **`ClearEntireCostmap`**.

**Run s2 (script is not on PATH):**

```bash
/root/ros2_ws/scripts/run_scenarios.sh --tag s2_study s2_popup_box
# CSV: ros2_ws/logs/phase4/s2_study.csv on the Mac bind mount
```

**Manual drills (canvas step 4.2):** goal + `sim_ctl.py box` at ~3 s (~1 m ahead); then ~0.4 m in front — note stop / backup / **`contacts`**.

---

## Step 4.3 — Fully blocked path (s3): recoveries and abort

**Canvas step:** 4.3 in [phase4-dynamic-obstacles-recovery-plan.canvas.tsx](canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx).

**Scenario:** `scenarios/s3_wall_block.yaml` — static runtime wall at **x = -1.3** spanning the arena in **y**, robot at **(-2, -0.5)**, goal **(1.6, -0.5)**. No feasible path in free space once the wall is on **`/scan`** and the global costmap.

**Expected CSV (healthy stack):** **`status = ABORTED`**, **`time_s` ~20–30**, **`recoveries` often 10–20**, **`contacts = 0`**, **`min_clearance_m` ~0.3–0.45** (robot may spin/backup near the wall without sim contact). Example from this repo: `logs/phase4/s3_study.csv` → **ABORTED**, **23.9 s**, **16** recoveries.

**Contrast s2 vs s3:** s2 still has a detour after replan; s3 has **no** global path → planner keeps failing → BT spends the whole run in **recoveries**, then **aborts** (does not hang until **timeout** unless BT or action is misconfigured).

### Prerequisites

- Stack up (`start_phase4.sh`), **`nav2_health.sh` → OK**.
- You can narrate the default BT from [Phase 3 Step 3.8](phase3-nav2-autonomous-navigation-reference.md#step-38--skim-the-behavior-tree-xml) (same tree; read-only until step 4.7).

### Lab commands

```bash
# Terminal A — inside ros2_arm desktop terminal (ubuntu)
tail -f /tmp/native/nav2.log

# Terminal B
/root/ros2_ws/scripts/run_scenarios.sh --tag s3_study s3_wall_block

# Optional: prove recoveries are retries, not fatal
# Start a goal (scenario or manual send_goal), then while recoveries run:
python3 /root/ros2_ws/tools/sim_ctl.py remove wall
# Next successful plan → SUCCEEDED (see s3_study.csv: a wall-remove run can show SUCCEEDED with low recoveries)
```

Foxglove: **Global Costmap** + **`/sim/obstacles`** — static layer still shows an open aisle; obstacle layer shows the wall; goal cell is free but **disconnected** from the robot.

---

## Recovery flow — simple mental model

Think of **three layers** (who decides what):

| Layer | Component | Job |
|-------|-----------|-----|
| **World truth** | `fake_tb3_sim_dyn` | Wall on merged **`occ`** → shorter **`/scan`**, optional **contacts** / **min_clearance_m** |
| **Algorithms** | **planner_server** (Smac2D), **controller_server** (DWB) | “Is there a path?” / “Can I track it safely?” — return **success** or **failure** to the BT |
| **Policy** | **bt_navigator** behavior tree | On failure: **clear costmaps**, **spin / wait / backup**, **retry**, then **abort** the action |

Nav2 does **not** call **`ABORTED`** the instant the planner fails once. The **BT** runs a **policy** first.

### One sentence per “who triggers what”

1. **`/navigate_to_pose` goal accepted** → **`bt_navigator`** ticks **`NavigateRecovery`** (outer wrapper).
2. **`PipelineSequence`** runs **replan (1 Hz)** and **follow (10 Hz)** **at the same time** — follow does not pause every second for replan.
3. **`ComputePathToPose` fails** when **SmacPlanner2D** finds no path on the **global** costmap (s3: wall + inflation disconnects start from goal).
4. **Inner** planner recovery → **`ClearEntireCostmap`** on **global** once (`RecoveryNode` retries=1), then planner tries again.
5. **`FollowPath` fails** when the controller reports failure — commonly **`SimpleProgressChecker`** (this repo: **0.5 m** movement in **10 s**), DWB no valid cmd, or patience / cancel from BT.
6. **Inner** follow recovery → **`ClearEntireCostmap`** on **local** once, then follow tries again.
7. If the **pipeline** still fails → **outer** **`ReactiveFallback`** → **`RoundRobin`** runs **one** recovery motion (clear both maps → spin → wait → backup, then next failure gets the **next** slot).
8. Outer **`NavigateRecovery`** **`number_of_retries="6"`** → after **six** failed **outer** cycles, **`NavigateToPose`** ends **`ABORTED`** (log: goal failed).

### End-to-end diagram (s3)

```mermaid
flowchart TB
  subgraph client["Your code / scenario_runner"]
    G["NavigateToPose goal"]
  end

  subgraph bt["bt_navigator — NavigateRecovery (6 outer retries)"]
    PS["PipelineSequence"]
    RF["ReactiveFallback → RoundRobin"]
    G --> PS
    PS -->|pipeline fails| RF
    RF -->|one action| PS
  end

  subgraph pipeline["PipelineSequence (parallel-ish)"]
    RC["RateController 1 Hz"]
    CPT["ComputePathToPose"]
    CG["Clear global costmap — inner fallback"]
    FP["FollowPath"]
    CL["Clear local costmap — inner fallback"]
    RC --> CPT
    CPT -->|fail| CG --> CPT
    PS --> FP
    FP -->|fail| CL --> FP
  end

  subgraph servers["Nav2 servers"]
    PL["planner_server / Smac2D"]
    CS["controller_server / DWB"]
    BS["behavior_server spin wait backup"]
  end

  CPT --> PL
  FP --> CS
  RF --> BS

  subgraph sim["Sim + costmaps"]
    SCAN["/scan"]
    GC["global costmap"]
    LC["local costmap"]
    WALL["runtime wall"]
  end

  WALL --> SCAN
  SCAN --> GC
  SCAN --> LC
  PL --> GC
  CS --> LC
```

### Sequence view (typical s3 cycle)

```mermaid
sequenceDiagram
  participant BT as bt_navigator
  participant Plan as planner_server
  participant Ctrl as controller_server
  participant Beh as behavior_server
  participant GC as global costmap

  Note over BT: t=0 settle done, wall already in scan
  BT->>Plan: ComputePathToPose
  Plan->>GC: search path to goal
  Plan-->>BT: FAILED no path
  BT->>GC: clear global (inner recovery)
  BT->>Plan: retry once
  Plan-->>BT: FAILED
  BT->>Ctrl: FollowPath on stale/empty path
  Ctrl-->>BT: FAILED progress or invalid traj
  BT->>Beh: RoundRobin e.g. Spin
  Beh-->>BT: done
  BT->>Plan: outer retry pipeline
  Note over BT: Repeat until 6 outer retries → ABORTED
```

---

## Trigger cheat sheet (symptom → cause → BT branch)

Use this while **`tail -f /tmp/native/nav2.log`**.

| Symptom / log hint | Underlying cause (s3) | BT / action |
|--------------------|------------------------|-------------|
| Planner error / no path found | Global grid: no free corridor past wall | **`ComputePathToPose`** fails |
| `clear_entirely_global_costmap` | Planner failed once; inner recovery | Inner **`ComputePathToPose`** fallback |
| Robot barely moves, then follow stops | Blocked ahead; **progress_checker** (0.5 m / 10 s) | **`FollowPath`** fails |
| `clear_entirely_local_costmap` | Follow failed once; inner recovery | Inner **`FollowPath`** fallback |
| `Controller patience exceeded` | Follow action cancelled / failed repeatedly | Contributes to pipeline failure → outer recovery |
| Spin / Wait / BackUp | Pipeline failed after inner recoveries | **`RoundRobin`** → **behavior_server** |
| Clear local **then** clear global in one beat | First slot of **`RoundRobin`** (`ClearingActions`) | Outer recovery |
| **`number_of_recoveries`** rises in action feedback | A recovery fallback ran (inner and/or outer) | See below |
| **`Goal failed`** / action **ABORTED** | **`NavigateRecovery`** exhausted **`number_of_retries="6"`** | Client sees **ABORTED**; CSV **`time_s`** ~20–30 s |

### Params that shape “how long it struggles” (this repo)

From **`config/nav2_params.yaml`**:

| Param | Value | Effect on s3 |
|-------|-------|----------------|
| **`progress_checker.required_movement_radius`** | **0.5** m | If the robot cannot move half a meter in **`movement_time_allowance`**, follow **fails** → recoveries |
| **`progress_checker.movement_time_allowance`** | **10.0** s | How long DWB gets before “no progress” |
| **`controller_server.failure_tolerance`** | **0.3** | Softens transient controller failures before hard fail |
| **`GridBased.allow_unknown`** | **true** | Planner may use unknown cells; s3 wall still blocks **known** free space — goal stays unreachable |
| **`GridBased.tolerance`** | **0.25** m | Goal pose tolerance; irrelevant if no path reaches the neighborhood |
| BT **`RateController` hz** | **1.0** | Planner re-invoked ~every second while navigating |
| Outer **`NavigateRecovery` retries** | **6** | Caps **outer** retry cycles before **ABORTED** |

---

## `recoveries` in CSV vs `number_of_retries="6"` in XML

| | **`number_of_retries="6"`** (outer XML) | **CSV `recoveries`** |
|---|----------------------------------------|----------------------|
| **What it limits** | How many times the **whole** navigate pipeline is re-tried after an **outer** recovery | **Maximum** of action feedback **`number_of_recoveries`** during the run |
| **Typical s3** | Policy gives up after **6 outer cycles** → **ABORTED** | Often **10–20** on s3 (e.g. **16**) |
| **Why they differ** | One “outer retry” is not one log line | Nav2 increments feedback when **recovery fallbacks run** — **inner** costmap clears **and** **RoundRobin** behaviors (spin, wait, backup), not only six spin cycles |

**Rule for interviews:** **`6`** = **give-up budget** on the outer **`RecoveryNode`**; **`recoveries` in CSV** = **how many recovery actions fired** (useful to compare tuning, not equal to six).

**Do not confuse:**

| Metric | Meaning |
|--------|---------|
| **`recoveries`** | BT / Nav2 recovery policy activity |
| **`contacts`** | Sim ground truth: robot within **5 cm** of a **runtime** obstacle |
| **`min_clearance_m`** | Closest approach to **runtime** obstacles since **`reset_stats`** |

s3 should show **high recoveries**, **zero contacts** — stuck policy, not collision.

---

## s3 scenario geometry (why replan never wins)

```yaml
# scenarios/s3_wall_block.yaml (abridged)
start: {x: -2.0, y: -0.5}
goal:  {x: 1.6,  y: -0.5}
obstacles:
  - {id: wall, shape: box, x: -1.3, y: 0.0, w: 0.2, h: 5.4}
```

- **PGM map** never contained the wall → first plan might still assume a clear aisle until **`/scan`** and costmaps mark it ( **`--settle` 2.5 s** helps before the timed run).
- Wall **height 5.4 m** in **y** at **x ≈ -1.3** seals crossing; detours inside the warehouse map are cut off.
- **Removing** the wall (`sim_ctl.py remove wall`) removes it from **`occ`** → next **`ComputePathToPose`** can succeed → **SUCCEEDED** (valid proof that recoveries **retry**).

---

## Step 4.3 checkpoint (write-up prompts)

1. Annotate one s3 log with labels: planner fail, global clear, follow fail, local clear, spin/wait/backup, **Goal failed**.
2. Explain why **global costmap** shows goal in free space but navigation still fails (**connectivity**, not “goal occupied”).
3. Explain **ABORTED** vs scenario **`timeout: 120`** (policy aborts earlier).
4. Run **wall remove** mid-flight once; record **SUCCEEDED** vs **ABORTED** row in **`s3_study.csv`**.

**Three-sentence template (like s2):**

1. **Costmap:** Static layer still shows an open aisle; **obstacle + inflation** from **`/scan`** add a lethal band at the wall so **Smac2D** finds **no path** from start to goal.
2. **Controller:** With no valid path, **FollowPath** often cannot make **0.5 m progress in 10 s** → follow fails → inner **local clear** and outer **spin/wait/backup** cycle without **contacts** if inflation keeps the body clear.
3. **Policy:** **bt_navigator** rotates recoveries until outer **`NavigateRecovery`** hits **6** retries → **`NavigateToPose` ABORTED**; CSV **`recoveries`** counts recovery actions (~**16**), not “6”.

---

## Step 4.4 — Costmap + DWB tuning (lab notes)

**Goal (from canvas):** Change **one parameter at a time**, rerun the same scenarios with a new CSV **`--tag`**, compare to **`baseline`**, and keep a verdict tied to a **specific failure** (not “felt better in RViz”).

**Rollback file:** `ros2_ws/config/nav2_params.p3_final.yaml` — copy over `nav2_params.yaml` between experiments so changes do not pile up.

**Params load only at Nav2 startup** — after any edit, rerun `start_phase4.sh` (or set `PARAMS=...` on that script).

### Experiments (A–D)

| Exp | Knob | Try values | Scenarios | What to read in CSV |
|-----|------|------------|-----------|---------------------|
| **A** | `inflation_layer.cost_scaling_factor` (local **and** global) | `2.0`, `3.0`, `5.0` | s1, s4 ×3 | time, min_clearance_m, recoveries |
| **B** | `inflation_layer.inflation_radius` (both maps) | `0.40`, `0.55`, `0.80` | s1, s4; watch global **plan** in Foxglove | gap refusal at **0.80** (pillars look “closed” in cost space) |
| **C** | `FollowPath.BaseObstacle.scale` (DWB) | `0.02`, `0.1`, `0.3` | s1, s2, s4 | min_clearance_m, recoveries, TIMEOUT vs baseline |
| **D** | Local window + layer type | `width/height` **3→4** m; **`voxel_layer`→`obstacle_layer`** | s2, s4 | earlier popup reaction; optional CPU (`top`) |

**Inflation (plain language):**

- **`inflation_radius`** — how far from a hit cell costs stay elevated (wider → more clearance, may **refuse narrow gaps**).
- **`cost_scaling_factor`** — how fast cost drops with distance (higher → **bolder**, often closer passes and faster motion).

**DWB vs costmap:** Inflation paints the grid; **`BaseObstacle.scale`** weights how much DWB **penalizes trajectories** that end in costly cells **relative to** path-tracking critics. Stock TB3 value **`0.02`** — inflation does most avoidance; raising scale makes the **controller** shy away even when a gap is technically passable.

### VoxelLayer vs ObstacleLayer (local costmap)

Both consume **`/scan`** and produce the same **2D** “occupied / free” grid for the planner.

| | **VoxelLayer** (Phase 3 default) | **ObstacleLayer** (Experiment D) |
|---|----------------------------------|----------------------------------|
| **Idea** | 3D voxel column per cell, then 2D | Mark/clear **(x, y)** directly |
| **Your stack** | 2D lidar only → 3D grid is extra work | Matches **global** costmap style |
| **Behavior** | Usually **similar** in Phase 4 | Usually **similar**; main win is **CPU** + consistency |
| **When voxels matter** | Multiple heights (3D lidar, depth camera) | N/A for fake **`/scan`** |

Experiment D’s **4×4 m** local window often matters **more** than the layer swap: robot “reacts” to obstacles up to ~**2 m** ahead (was ~1.5 m with 3×3 m).

### Verify loaded params (Ubuntu terminal)

Use the **same DDS env** as the stack (`ROS_LOCALHOST_ONLY=1`, `ROS_DOMAIN_ID=42`, `FASTRTPS_DEFAULT_PROFILES_FILE=.../fastdds_no_shm.xml`), then **`ros2 node list`** — not YAML paths.

**Wrong:** `/controller_server/ros__parameters/FollowPath` — that is **file structure**, not a node name.

**Right:**

```bash
source /opt/ros/humble/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml

ros2 param get /local_costmap/local_costmap inflation_layer.inflation_radius
ros2 param get /global_costmap/global_costmap inflation_layer.inflation_radius
ros2 param get /local_costmap/local_costmap inflation_layer.cost_scaling_factor
ros2 param get /controller_server FollowPath.BaseObstacle.scale

grep inflation_radius /root/ros2_ws/config/nav2_params.yaml   # on-disk only
```

If **grep** and **`ros2 param get`** disagree → restart Nav2. `start_phase4.sh` prints `params: .../nav2_params.yaml` when ready.

Discover names: `ros2 param list /controller_server | grep BaseObstacle`.

### Recorded runs (`logs/phase4/param_tuning.csv`, Oct 2026)

Illustrative outcomes from this workspace (your repeats will vary):

| Change | s1 | s2 | s4 | Takeaway |
|--------|----|----|-----|----------|
| **`cost_scaling_factor` 2.0** | OK | OK | OK | Timider inflation; compare min_gap vs baseline |
| **`inflation_radius` 0.8** | OK ~19 s | **TIMEOUT** 90 s | **ABORTED**, 22 recoveries | Too wide — planner/controller struggle in clutter |
| **`inflation_radius` 0.3** | OK | **TIMEOUT** | OK | Too tight on s2 — different failure mode than 0.8 |
| **`BaseObstacle.scale` 0.1** (inflation at 0.55) | **TIMEOUT**, 8 recoveries | **TIMEOUT**, 7 recoveries | — | Critic too strong for pillar gaps; **not** a sign other yaml keys were corrupted |
| **`BaseObstacle.scale` 0.01** | OK (slower) | OK | OK ~50 s | Softer controller avoidance; s4 still succeeds |

**Stuck in RViz** (many recoveries, distance remaining, robot in purple inflation between pillars) with **`BaseObstacle.scale = 0.1`**: DWB rejects forward trajectories through high local cost while path critics still pull toward the plan → spin/wait/backup. Manual goals through the **pillar grid** are harder than scored scenarios (e.g. **s1** is one chosen gap).

**Sanity after a bad tune:**

```bash
cp /root/ros2_ws/config/nav2_params.p3_final.yaml /root/ros2_ws/config/nav2_params.yaml
/root/ros2_ws/scripts/start_phase4.sh
/root/ros2_ws/scripts/run_scenarios.sh --tag sanity s0_baseline s1_box_in_gap
```

Expect s0 ~13–14 s, s1 ~24–28 s, **0 recoveries** on s1 at stock **`0.02`** critic.

### Experiment D yaml sketch (local costmap only)

After swap, plugin param blocks must match plugin names (`obstacle_layer`, not `voxel_layer`). If Nav2 fails to start, read `/tmp/native/nav2.log` and restore from **`nav2_params.p3_final.yaml`**.

See also Step 4.4 snippet in [canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx](canvases/phase4-dynamic-obstacles-recovery-plan.canvas.tsx).

### Checkpoint 4.4

- Table of **4–6** one-knob runs with verdict.
- Can explain **`cost_scaling_factor`**, **`inflation_radius`**, **`BaseObstacle.scale`** in one sentence each.
- One chosen setting with **failure it prevents** (e.g. “keep inflation_radius 0.55 because 0.8 timed out s2”).

**What “tuned params” means for Step 4.5:** Not “every 4.4 experiment succeeded.” It is the **one** `nav2_params.yaml` you run scored tests on—either **`nav2_params.p3_final.yaml` copied to `nav2_params.yaml`** (valid if **baseline s4** already succeeds) **or** a **single** 4.4 choice you kept (e.g. `cost_scaling_factor: 2.0`) with a one-line reason. **ABORTED/TIMEOUT on extreme knobs (inflation 0.8, 0.3, BaseObstacle 0.1) is expected**—those runs document trade-offs, not a broken stack. For 4.5, **do not** block on re-tuning inflation; run **s4 ×5** on the known-good file first, then try **4.5-only** knobs (`sim_time`, clearing, RPP) one at a time.

**Safe ranges (this workspace):** keep **`inflation_radius` 0.55**, **`BaseObstacle.scale` 0.02** unless documenting failure; avoid **0.8 / 0.3 / 0.1** for routine 4.5 runs.

---

## Local avoidance vs global replan (and fleet)

**Fleet / WMS (above Nav2):** Assigns goals and lanes. When Nav2 **ABORTs**, **TIMEOUTs**, or spins through **recoveries** without progress, fleet software typically **cancels the mission** and sends a **new goal** (another aisle, wait, detour). Nav2 does not call the fleet; the fleet reacts to failed or stuck navigation.

**DWB does not reroute globally.** It only publishes **`/cmd_vel`** each control cycle (~`controller_frequency`, e.g. 10 Hz): stay near the **current global path** while penalizing trajectories that hit the **local costmap**. That is **local avoidance** (slow, sidestep, stop)—not a new route on the map.

**New routes** come from the **global planner** when the **behavior tree** triggers a **replan** (path invalid, periodic replan, after recovery, etc.). The planner is **not** recomputing on every global costmap update.

| Layer | Typical rate (this yaml) | Who consumes it |
|-------|--------------------------|-----------------|
| **Local costmap** | ~5 Hz `update_frequency` | **DWB** (immediate reactions) |
| **Global costmap** | ~1 Hz | **Global planner** when a replan runs |

Both mark runtime obstacles from **`/scan`**, but **cadence and job differ**: a nearby obstacle can appear on the **local** map within a few hundred ms while the **global path polyline** in Foxglove may **look unchanged** until replanning fires.

**Mostly local (global plan unchanged):** brief crosser (**s4**), obstacle beside the path but corridor still feasible, yield/swerve without blocking all routes.

**Needs global replan (or fleet):** fully blocked aisle (**s3**), popup blocks the committed lane (**s2**, **s1** once the gap is closed in cost space), local stack stuck after many recoveries → BT may replan; if that fails, **fleet reroute**.

**Mental model:** **Local costmap + DWB = react now.** **Global costmap + planner = rethink the route, only when the BT asks.**

---

## Step 4.5 — Moving obstacles (s4, s5)

**Goal (~90 min):** Exercise **moving** runtime obstacles; correlate Foxglove behavior with CSV; optional controller/clearing experiments. **Checkpoint:** robot reaches the goal past a walker **without contact in most runs**, and you can name **what limits** success (sensor range, local window, DWB horizon, walker speed, clearing trails).

**Prerequisites:** `start_phase4.sh`; **known-good params** (see “tuned params” under 4.4 above); baseline familiarity with **s4** variance across repeats.

### Scenarios

| File | Geometry | What it tests |
|------|----------|----------------|
| **`s4_walker_cross.yaml`** | Circle **r=0.2**, ping-pong on **x=-0.5** at **0.2 m/s**; robot drives **y=-0.5** east | Crossing obstacle; timing-sensitive; often **local** yield/swerve |
| **`s5_walker_head_on.yaml`** | Walker paces **along y=-0.5** at **0.15 m/s** | Head-on in lane; **good** run changes lane early (large `min_clearance_m`); **bad** run meets walker in pillar gap |

```bash
/root/ros2_ws/scripts/run_scenarios.sh --tag s45_baseline --note "p3_final" s4_walker_cross --repeat 5
/root/ros2_ws/scripts/run_scenarios.sh --tag s45 s5_walker_head_on --repeat 3
```

Foxglove: **`ws://localhost:8766`**, 3D + **`/sim/obstacles`** (amber = moving).

### Lab tasks (from canvas)

1. **s4 ×5** on chosen params — count **contacts**, note **`min_clearance_m` spread**; watch one run: slow / swerve / stop?
2. **Ghost trails** behind walker on **local costmap** → try **`raytrace_max_range`** and/or **`update_frequency`** (one knob at a time).
3. **DWB horizon:** `FollowPath.sim_time` **1.7 → 2.5**; **`controller_frequency` 10 → 15**; re-run **s4**, note CPU (`top` in container).
4. **Controller A/B:** paste **`config/followpath_rpp_snippet.yaml`** over DWB `FollowPath`; verify `ros2 param get /controller_server FollowPath.plugin`; run **s4** and **s5**.
5. **s5 ×3** — compare “early lane change” vs “meet in gap” via CSV.
6. **Stress:** faster walker via **`sim_ctl.py walker ... --speed 0.4`**; find approximate speed where Nav2 stops coping.

### 4.5 knobs vs 4.4 knobs

| Do in 4.5 | Defer / already done in 4.4 |
|-----------|------------------------------|
| `sim_time`, `controller_frequency`, clearing, RPP | inflation sweeps **0.3 / 0.8**, **BaseObstacle 0.1** (failure-mode labs) |
| Moving-obstacle **trails** and **timing** spread | Footprint abuse → **Step 4.6 (s6)** |
| | BT retry policy → **Step 4.7** |

### Learning outcomes (4.5)

- **Dynamic ≠ static:** time, phase, costmap latency, control rate matter—not just inflation.
- **Local vs global roles:** **s4** often local; **s5** may need early lateral commitment (lane change).
- **Costmap artifacts:** stale cells after a mover passes → unnecessary stops until clearing/rate fixed.
- **Controller as short-horizon predictor:** DWB **`sim_time`** vs RPP lookahead / collision time checks.
- **Repeat runs + CSV:** same YAML, different meet times → need **`--repeat`**, not one Foxglove session.

---

## Scenario files (`ros2_ws/scenarios/*.yaml`)

Common fields:

- **`name`**, **`description`**
- **`start`**, **`goal`**: `{x, y, yaw}` in **`map`**
- **`timeout`**: seconds (default 90)
- **`obstacles`**: list of specs (same as **`add`** without `op`)
- **`events`**: timed **`add`** (and potentially other ops) during the goal

Examples in baseline batch:

| File | Intent |
|------|--------|
| **s0_baseline** | No runtime obstacles; reference time |
| **s1_box_in_gap** | Static box in pillar gap; global replan |
| **s2_popup_box** | Empty start; box **`add`** at **t = 4 s** |
| **s3_wall_block** | Wall blocks entire aisle; expect **ABORTED**, many **recoveries** |
| **s4_walker_cross** | Moving circle on ping-pong path across route |
| **s5_walker_head_on** | Walker paces along the robot’s lane (stretch / lane-change) |

---

## Scenario runner (`run_scenarios.sh` → `scenario_runner.py`)

**Prerequisites:** Stack from **`start_phase4.sh`** (dynamic sim + Nav2). Same DDS env as the wrapper exports.

**Per scenario, per repeat (`--repeat N`):**

1. **`clear`** — all runtime obstacles off.
2. If sim pose &gt; **0.4 m** from **`start`**, send Nav2 goal to **`start`** (log line **`reset to start:`** on the *next* run’s setup).
3. **`add`** each entry in **`obstacles:`**.
4. Sleep **`--settle`** (default **2.5 s**).
5. **`reset_stats`** — zero sim contact / clearance counters for this trial.
6. Send **`goal`** via **`navigate_to_pose`**; apply **`events`** at wall times after goal accept.
7. Append one row to **`/root/ros2_ws/logs/phase4/<tag>.csv`** (visible on Mac under **`ros2_ws/logs/phase4/`**).

**Compare batches (Step 4.4 tuning):**

```bash
/root/ros2_ws/scripts/run_scenarios.sh --tag infl5 --note "cost_scaling 5.0" s1_box_in_gap s4_walker_cross --repeat 3
/root/ros2_ws/scripts/run_scenarios.sh --compare baseline infl5
```

---

## CSV columns (`logs/phase4/<tag>.csv`)

| Column | Source | Notes |
|--------|--------|--------|
| **tag** | `--tag` | File name stem |
| **scenario** | YAML **`name`** | |
| **run** | 1…**`--repeat`** | |
| **status** | Nav2 action result | `SUCCEEDED`, `ABORTED`, `TIMEOUT`, `REJECTED`, … |
| **time_s** | Runner wall timer | Goal accept → result |
| **recoveries** | Action feedback **`number_of_recoveries`** (max seen) | BT recovery count |
| **contacts** | **`/sim/stats`** | Runtime obstacle touches only |
| **min_clearance_m** | **`/sim/stats`** | Closest approach to **runtime** obstacles since **`reset_stats`**; empty when no runtime obstacles (e.g. **s0**) |
| **final_err_m** | Sim truth vs goal **`x,y`** | Not AMCL pose; ~0.18–0.25 m typical on success |
| **note** | `--note` | Free text for experiments |

**Baseline interpretation (example):** All **SUCCEEDED**, **contacts = 0** → stack healthy. **s1** ~2× **s0** time with **min_clearance_m** ~0.10–0.14 m → passes static box with margin. **s2** often tighter (~0.07 m) and occasional **recoveries ≥ 1**. **s3** should be **ABORTED** with **recoveries ≫ 6** and **contacts = 0** — policy failure, not collision. **s4** larger **min_clearance_m** when the robot times the walker crossing differently across repeats—use **3 repeats** to see spread before tuning.

---

## Commands (inside `ros2_arm` as `ubuntu`)

Full paths ( **`run_scenarios.sh` is not on PATH** ):

```bash
# Stack
docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh

# Sanity
python3 /root/ros2_ws/tools/sim_ctl.py stats
/root/ros2_ws/scripts/nav2_health.sh

# Baseline batch (Step 4.0)
/root/ros2_ws/scripts/run_scenarios.sh --tag baseline \
  s0_baseline s1_box_in_gap s2_popup_box s4_walker_cross --repeat 3

# Manual obstacle
python3 /root/ros2_ws/tools/sim_ctl.py box crate -1.05 -0.5 --w 0.4 --h 0.4
python3 /root/ros2_ws/tools/sim_ctl.py clear

# RViz (optional, heavy in VNC)
ros2 run rviz2 rviz2 -d /root/ros2_ws/config/nav2_light.rviz
```

Foxglove on Mac: **`ws://localhost:8766`**, add 3D + **`/sim/obstacles`**.

---

## What to change when revising

| Goal | Touch |
|------|--------|
| New obstacle shape / motion | **`Obstacle`** + **`mask`** / **`edge_distance`** in **`fake_tb3_sim_dyn.py`** |
| New scenario behavior | **`scenarios/*.yaml`**, optionally **`events`** in **`scenario_runner.run_goal`** |
| Nav2 sees obstacles sooner/later | **`nav2_params.yaml`** costmap / inflation / observation sources—not the PGM |
| Stricter “success” metrics | **`scenario_runner.py`** fields or sim **`CONTACT_MARGIN`** |
| Pre-load obstacles at sim start | **`start_phase4.sh`** **`SCENARIO=`** env or **`-p scenario:=...`** on sim launch |

**Do not** run **`start_native.sh`** (plain sim) and **`start_phase4.sh`** together—they kill the same process names; only one sim type at a time.

---

## Revision checklist (quick)

1. Can you explain **two maps** (PGM vs runtime **`occ` OR**)?
2. What message adds a box, and what updates **`/scan`**?
3. Why is **s0** **`min_clearance_m`** empty in CSV?
4. What is the difference between **`contacts`** and **`recoveries`**?
5. Why does **s2** need **`events`** instead of only **`obstacles:`**?
6. For **s2**, which costmap reacts first for **driving**, and which one does the **planner** read?
7. For **s3**, why is the goal **ABORTED** while the goal cell is still **free** on the global map?
8. What is the difference between outer **`NavigateRecovery` retries (6)** and CSV **`recoveries` (~16 on s3)**?
9. What triggers **`FollowPath`** failure when the robot is blocked in front of a wall?
10. How do you **`ros2 param get`** live **`inflation_radius`** and **`BaseObstacle.scale`** (node names vs yaml paths)?
11. **`cost_scaling_factor`** vs **`inflation_radius`** — which makes the robot bolder vs wider soft zone?
12. Why can **`BaseObstacle.scale = 0.1`** TIMEOUT **s1/s2** while inflation stays at **0.55**?
13. **VoxelLayer** vs **ObstacleLayer** on local costmap — same 2D job for a flat **`/scan`**; why switch?
14. Does **DWB** compute a new global path, or only **`/cmd_vel`** from the local costmap?
15. Why can **s4** succeed while the **global plan line** in Foxglove barely changes?
16. When does **fleet** reroute vs when does Nav2 **replan** vs **local avoidance** only?
17. What does **“tuned params”** mean for Step **4.5** if some **4.4** experiments **TIMEOUT** or **ABORT**?
18. Which **`/sim/*`** topics does Nav2 subscribe to? (None. How does it learn about a box, and why does one **`self.occ`** grid change both **`/scan`** and collision?)

---

*Last aligned with codebase: Oct 2026 (`fake_tb3_sim_dyn.py`, `scenario_runner.py`, Phase 4 canvas Steps 4.2–4.5; tuning notes from param_tuning.csv; local vs global / fleet notes).*
