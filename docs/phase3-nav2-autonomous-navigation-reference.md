# Phase 3 — Nav2 stack reference (revision notes)

**Purpose:** Interview and pre-session revision for autonomous navigation with Nav2. Grows over time as you complete Phase 3 steps.

**Related:**

- Execution plan (steps, checkpoints, commands): [canvases/phase3-nav2-autonomous-navigation-plan.canvas.tsx](canvases/phase3-nav2-autonomous-navigation-plan.canvas.tsx)
- Params on disk: `ros2_ws/config/nav2_params.yaml` (backup: `nav2_params.orig.yaml`)
- Project status: [context/PROJECT.md](context/PROJECT.md)

**Stack reminder (this repo):** Real Nav2 (`nav2_bringup`); robot motion and `/scan` from **`fake_tb3_sim`** on native arm64 (not Gazebo). Nav2 only cares that topics, TF, and lifecycle are correct.

---

## Step 3.2 — Read the Nav2 graph before driving it

Goal: map the **running system** before sending goals — nodes, lifecycle, TF, topics, actions, and how `nav2_params.yaml` ties in.

**Checkpoint 3.2 (from memory):**

1. Which node owns the **global plan**?
2. Which node owns **velocity commands** for normal driving?
3. Who publishes **`map → odom`**?
4. Why does the **local costmap** use the **`odom`** frame?

---

## One-sentence mental model

You give a pose in **`map`**; localization says where the robot is in **`map`**; planners and costmaps decide where it is safe to go; the controller turns that into twists; the smoother and base (sim or hardware) move the robot; a **behavior tree** orchestrates plan → follow → recover on failure.

---

## Data flow (high level)

```mermaid
flowchart LR
  subgraph perception_world["World and state"]
    MS[map_server]
    AMCL[amcl]
    SIM[fake_tb3_sim]
  end

  subgraph nav["Nav2 navigation"]
    BT[bt_navigator]
    PS[planner_server]
    CS[controller_server]
    BS[behavior_server]
    VS[velocity_smoother]
  end

  Goal["/navigate_to_pose goal"] --> BT
  BT --> PS
  BT --> CS
  BT --> BS
  PS --> GC[(global costmap)]
  CS --> LC[(local costmap)]
  SIM -->|/scan| LC
  PS -->|/plan| CS
  CS -->|cmd_vel_nav| VS
  VS -->|/cmd_vel| SIM
  MS -->|static map| GC
  AMCL -->|map to odom| TF[TF tree]
  SIM -->|odom to base| TF
```

---

## Nodes (`ros2 node list`)

### Robot / simulation (required, not “inside” Nav2 logic)

| Node | Role |
|------|------|
| **`fake_tb3_sim`** | Lightweight sim: **`/scan`**, **`/odom`**, integrates **`/cmd_vel`**, publishes **`odom → base_footprint`** and static **`base_footprint → base_link → base_scan`**. |
| **`map_server`** | Loads saved occupancy grid (`ros2_ws/maps/*.yaml` + `.pgm`); feeds the **global costmap** static layer. |
| **`amcl`** | **Localization** (particle filter): **`/scan`** + map + motion → pose in **`map`**, publishes **`map → odom`**. Planner activation needs the **`map`** frame to exist. |

### Nav2 core

| Node | Role |
|------|------|
| **`bt_navigator`** | **Orchestrator**; **`NavigateToPose`** action server; runs behavior tree (replan, follow, recoveries). Calls planner, controller, behavior servers — does not compute paths/velocities itself. |
| **`planner_server`** | **Global planning**; **global costmap** (whole map, **`map`** frame); plugin (e.g. Navfn, Smac2D) → **`/plan`**. |
| **`controller_server`** | **Local control**; **local costmap** (rolling window, typically **`odom`**); plugin (e.g. DWB) → **`/local_plan`**, **`/cmd_vel_nav`**. |
| **`behavior_server`** | Recovery primitives: spin, backup, wait, clear costmaps, etc.; BT invokes these; may publish **`/cmd_vel`** during recovery. |
| **`velocity_smoother`** | Filters **`/cmd_vel_nav` → `/cmd_vel`** (accel/jerk limits from params). |

**Note:** **`global_costmap`** and **`local_costmap`** often appear as separate names in the graph; they are **components inside** `planner_server` and `controller_server`.

### Lifecycle managers

| Node | Role |
|------|------|
| **`lifecycle_manager_navigation`** | Configures and activates Nav2 nodes in order; success → “Managed nodes are active”. |
| **`lifecycle_manager_localization`** (when used) | Same for **map_server + amcl**. |

**Lifecycle:** `active [3]` = fully running. Check e.g. `ros2 lifecycle get /bt_navigator`, `/controller_server`, `/planner_server`, `/amcl`.

---

## TF chain (who publishes what)

| Transform | Publisher | Meaning |
|-----------|-----------|---------|
| **`map → odom`** | **AMCL** | Fixes drift: where odometry sits in the fixed map. |
| **`odom → base_footprint`** | **fake_tb3_sim** | Wheel integration (smooth, drifts). |
| **`base_footprint → base_link → base_scan`** | **fake_tb3_sim** (static) | Body and lidar geometry. |

**Why local costmap is in `odom`:** Rolling window (e.g. 3×3 m) moves with the robot; **`odom`** updates smoothly. **`map`** is for global consistency; AMCL can nudge **`map → odom`**. Local control wants a fast, smooth frame; global planning wants **`map`**.

---

## Topics (typical names from Step 3.2 grep)

| Topic | Producer → consumer | Role |
|-------|------------------------|------|
| **`/global_costmap/costmap`** | global costmap → RViz, planner | Full-map grid: static + obstacles + **inflation**. |
| **`/local_costmap/costmap`** | local costmap → RViz, controller | Nearby grid from live **`/scan`**; reacts to unmapped obstacles. |
| **`/plan`** | planner_server → RViz, controller | Global path in **`map`**. |
| **`/local_plan`** | controller_server → RViz | Short-horizon / sampled motion. |
| **`/cmd_vel_nav`** | controller_server → velocity_smoother | Nav command before smoothing. |
| **`/cmd_vel`** | smoother (and teleop/recovery) → fake_tb3_sim | Drives the robot — **one writer** during autonomous nav (stop teleop). |

---

## Actions

| Action | Role |
|--------|------|
| **`/navigate_to_pose`** | Long-running **NavigateToPose**: goal in **`map`**, feedback (`distance_remaining`, `number_of_recoveries`, navigation time), cancelable. **Server:** `bt_navigator`. **Clients:** RViz Nav2 Goal, `ros2 action send_goal`. |

---

## Velocity chain

**DWB (controller)** → **`/cmd_vel_nav`** → **velocity_smoother** → **`/cmd_vel`** → **fake_tb3_sim**.

Teleop and **behavior_server** can also publish **`/cmd_vel`** — stop teleop before autonomous runs.

---

## Nav2 architecture (one paragraph)

**`bt_navigator`** runs a behavior tree that calls **`planner_server`** (global path) and **`controller_server`** (local control), with **`behavior_server`** for recoveries. Both planner and controller own a **`costmap_2d`**. Lifecycle nodes are brought up by **`lifecycle_manager_navigation`**.

Default BT (Humble, read-only for now): replans periodically, follows path, on failure cycles recoveries (e.g. clear costmaps, spin, wait, backup) — see Phase 3 canvas step 3.8.

---

## Global vs local costmap (params mental model)

| | Global | Local |
|---|--------|--------|
| **Frame** | **`map`** | **`odom`** (rolling window) |
| **Extent** | Whole saved map | Small window (e.g. **3 m × 3 m** in your params) |
| **Layers** | Static map + obstacle + inflation | Live **`/scan`** + inflation |
| **Used by** | Global planner (Navfn / Smac2D) | Local controller (DWB / RPP) |

Global planner ≈ grid search on weighted grid (DSA-friendly). Local controller ≈ sample/score trajectories (DWB critics: path align, goal dist, obstacles, etc.).

---

## `nav2_params.yaml` — what one file configures

Single file for: **AMCL**, **bt_navigator**, **controller_server**, **both costmaps**, **planner_server**, **behavior_server**, **velocity_smoother**. Nav2 launch typically overrides **`use_sim_time`** from launch args.

Things to know in your tree (see file for exact values):

- Local costmap **rolling window** size and **`robot_radius`**
- **Global costmap** plugins (static, obstacle, inflation)
- **`planner_plugins`**, **`controller_plugins`**
- **`controller_frequency`**, goal tolerances, max speed
- AMCL **`set_initial_pose`** (deterministic start without RViz click — Step 3.1)

---

## Phase 2 → Phase 3 bridge

| Phase 2 | Phase 3 adds |
|---------|----------------|
| Map once, save; AMCL localizes | **Navigate** with costmaps, planner, controller, BT |
| **`map → odom`** from AMCL only (no SLAM at same time) | Same TF chain; Nav2 **consumes** it |
| Initial pose for AMCL | Can seed via params or **`/initialpose`** |

Most Nav2 failures in practice: **TF**, **time / sim clock**, or **costmap** issues — not “mystery nav magic.”

---

## Step 3.2 lab commands (quick copy)

```bash
ros2 node list
ros2 lifecycle get /bt_navigator
ros2 lifecycle get /controller_server
ros2 lifecycle get /planner_server
ros2 lifecycle get /amcl

ros2 run tf2_tools view_frames   # open frames.pdf, label publishers

ros2 topic list | grep -E 'costmap|plan|cmd_vel|goal'
ros2 action list
ros2 action info /navigate_to_pose
```

---

## Checkpoint answers (Step 3.2)

1. **Global plan:** **`planner_server`** → **`/plan`**
2. **Velocity (normal nav):** **`controller_server`** → **`/cmd_vel_nav`** → **`velocity_smoother`** → **`/cmd_vel`**
3. **`map → odom`:** **`amcl`**
4. **Local costmap in `odom`:** rolling window tied to smooth robot motion; global planning stays in **`map`**

---

## Step 3.8 — Skim the behavior tree XML

**Goal:** Connect the Nav2 graph (Step 3.2) to the **orchestration policy** that runs when you call **`/navigate_to_pose`**. Read-only in Phase 3 — no copying or editing the XML until Phase 4.

**Time:** ~45 min — open XML, annotate structure, tie to one nav run, write 4–6 sentences.

**Checkpoint 3.8 (from memory):** You can narrate the default BT: **replan at 1 Hz**, **follow the path**, and on failure **rotate through clear costmaps → spin → wait → backup** (up to **6** outer retries) before the goal fails.

### Why this step exists

Planners and controllers are **plugins**; the behavior tree is **when** they run and **what happens on failure**. **`bt_navigator`** is not a planner or controller — it ticks a tree that calls **`planner_server`**, **`controller_server`**, and **`behavior_server`** via actions and services.

### Prerequisites

| Prerequisite | Why |
|--------------|-----|
| Steps **3.2–3.4** (or refreshed) | You know `bt_navigator`, `/navigate_to_pose`, `/plan`, recovery logs |
| Humble Nav2 in container (`ros2_arm`, etc.) | BT file lives in the image, not in `ros2_ws/` |
| Optional: stack running during read | Tie XML lines to live logs |

**Which BT file?** Your `nav2_params.yaml` does **not** set `default_nav_to_pose_bt_xml`, so Nav2 uses the package default:

`/opt/ros/humble/share/nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml`

The long **`plugin_lib_names`** list under **`bt_navigator`** is the **library of BT node types** Nav2 can load — not the tree wiring. The **XML** is the wiring diagram.

### Lab commands

```bash
# Inside ros2_arm (or native Humble host)
less /opt/ros/humble/share/nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml

# Optional: list sibling trees (e.g. navigate_through_poses_*)
ls /opt/ros/humble/share/nav2_bt_navigator/behavior_trees/

# Optional reinforcement while nav runs
ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose \
  "{pose: {header: {frame_id: map}, pose: {position: {x: 1.0, y: 1.0}, orientation: {w: 1.0}}}}" --feedback
```

Watch action feedback **`number_of_recoveries`** while reading the outer **`NavigateRecovery`** node.

### Default XML (Humble) — structure

```xml
<RecoveryNode number_of_retries="6" name="NavigateRecovery">
  <PipelineSequence name="NavigateWithReplanning">
    <RateController hz="1.0">
      <RecoveryNode number_of_retries="1" name="ComputePathToPose">
        <ComputePathToPose goal="{goal}" path="{path}" planner_id="GridBased"/>
        <ClearEntireCostmap ... global_costmap/clear_entirely_global_costmap"/>
      </RecoveryNode>
    </RateController>
    <RecoveryNode number_of_retries="1" name="FollowPath">
      <FollowPath path="{path}" controller_id="FollowPath"/>
      <ClearEntireCostmap ... local_costmap/clear_entirely_local_costmap"/>
    </RecoveryNode>
  </PipelineSequence>
  <ReactiveFallback name="RecoveryFallback">
    <GoalUpdated/>
    <RoundRobin name="RecoveryActions">
      <Sequence name="ClearingActions">  <!-- clear local, then global -->
      <Spin spin_dist="1.57"/>
      <Wait wait_duration="5"/>
      <BackUp backup_dist="0.30" backup_speed="0.05"/>
    </RoundRobin>
  </ReactiveFallback>
</RecoveryNode>
```

In your params, **`planner_id="GridBased"`** and **`controller_id="FollowPath"`** match **`planner_plugins`** / **`controller_plugins`** names — not arbitrary strings.

### XML tag → ROS mapping

| XML node | Calls |
|----------|--------|
| **`ComputePathToPose`** | **planner_server** action → updates blackboard **`{path}`** → **`/plan`** |
| **`FollowPath`** | **controller_server** action → **`/cmd_vel_nav`** → smoother → **`/cmd_vel`** |
| **`ClearEntireCostmap`** | Costmap **service** (global or local) |
| **`Spin` / `Wait` / `BackUp`** | **behavior_server** actions (may publish **`/cmd_vel`** during recovery) |
| **`GoalUpdated`** | Condition: new goal while recovering — reactive fallback branch |

### Control-flow primitives (how to read the tree)

| Primitive | Intuition |
|-----------|-----------|
| **`PipelineSequence`** | Children run in order, but earlier stages **keep ticking** while later ones run → replan **while** following. |
| **`RateController`** `hz="1.0"` | Tick child **once per second** → periodic global replan. |
| **`RecoveryNode`** `retries=1` (inner) | Try main child; on failure run **fallback child once** (clear the relevant costmap), then fail upward. |
| **`RecoveryNode`** `retries=6` (`NavigateRecovery`) | Whole navigate block gets **6** recovery cycles before **`NavigateToPose`** aborts. |
| **`ReactiveFallback`** | Try children until one succeeds; **`GoalUpdated`** avoids treating a new goal as “stuck.” |
| **`RoundRobin`** | Each outer failure runs the **next** recovery (clear both maps → spin → wait → backup), not the same one every time. |

Blackboard keys **`{goal}`** and **`{path}`** are shared memory between BT nodes.

### Flow diagram

```mermaid
flowchart TB
  NR[NavigateRecovery retries=6]
  PS[PipelineSequence]
  RC[RateController 1Hz]
  CPT[ComputePathToPose + clear global on fail]
  FP[FollowPath + clear local on fail]
  RF[ReactiveFallback]
  RR[RoundRobin recoveries]

  NR --> PS
  NR --> RF
  PS --> RC --> CPT
  PS --> FP
  RF --> GoalUpdated[GoalUpdated]
  RF --> RR
```

### Narration: success vs failure

**Success path**

1. Client sends **`NavigateToPose`** → **`bt_navigator`** ticks **MainTree**.
2. **`PipelineSequence`**: at **1 Hz**, **`ComputePathToPose`** fills **`{path}`**; **`FollowPath`** runs continuously on the latest path.
3. Goal checker succeeds → action **SUCCEEDED** (log: `Goal succeeded`).

Replanning does **not** mean stop every second — **`FollowPath`** keeps running while **`/plan`** updates.

**Planner failure (`ComputePathToPose`)**

1. Inner **`RecoveryNode`**: **`ClearEntireCostmap`** (global), retry plan **once**.
2. Still fails → outer **`NavigateRecovery`** → **`RoundRobin`** (clear both maps, spin, wait, backup) → retry pipeline.

**Controller failure (`FollowPath`)**

1. Inner recovery: clear **local** costmap, retry follow **once**.
2. Still fails → same outer **`RoundRobin`**.

**Two layers:** cheap “clear the costmap that lied” **inside** plan/follow; **behavior_server** motions **outside**.

**Give up:** after **6** outer recoveries, the navigation goal **aborts**.

### Tie XML to logs

| Log / symptom | BT interpretation |
|---------------|-------------------|
| New **`/plan`** / “Passing new path to controller” | **`RateController`** + **`ComputePathToPose`** |
| “Controller patience exceeded” / follow abort | **`FollowPath`** failed → inner clear or outer recovery |
| Spin / backup / wait messages | **`RoundRobin`** via **behavior_server** |
| Feedback **`number_of_recoveries`** | Increments when recovery fallbacks run (inner costmap clears + outer **`RoundRobin`**); often **> 6** on hard blocks — see [Phase 4 Step 4.3](phase4-dynamic-obstacles-simulation-reference.md#recoveries-in-csv-vs-number_of_retries6-in-xml) |
| Action **ABORTED** after several recoveries | **6** outer retries exhausted |

### Deliverable: 4–6 sentences (template)

Cover: (1) success = 1 Hz replan + follow until goal; (2) planner fail = clear global once then outer recoveries; (3) controller fail = clear local once then outer recoveries; (4) outer order = clear both costmaps → spin **1.57 rad** → wait **5 s** → backup **0.30 m**, round-robin; (5) give up after **6** navigate recoveries; (6) new goal → **`GoalUpdated`** can short-circuit recovery.

### Learning points (interview)

1. **Policy vs algorithm:** DWB/RPP/Navfn are plugins; the BT is **orchestration and failure policy**.
2. **`PipelineSequence` + `RateController`** = global replan while local control runs.
3. **`RecoveryNode`** = structured retry with a defined fallback (clear costmap).
4. **`RoundRobin`** = diverse recoveries; **`6`** caps total retries before abort.
5. Phase 4 will **edit or swap** BT XML / `default_nav_to_pose_bt_xml` — separate from footprint or DWB tuning.

### What not to do in 3.8

- Do **not** copy XML into **`ros2_ws`** or change **`nav2_params.yaml`** yet.
- Do **not** memorize every entry in **`plugin_lib_names`** — only nodes **used in this XML**.

### Self-test (checkpoint)

1. How often does the default tree replan globally?
2. What runs first in **`RoundRobin`** the first time vs the second outer failure?
3. Difference between clearing costmap **inside** **`FollowPath`**’s **`RecoveryNode`** vs **`ClearingActions`** in **`RoundRobin`**?
4. Which server executes **`Spin`**?

**Answers:** (1) **1 Hz**; (2) first failure → **clear local + global**; second → **spin** (then wait, backup, then cycle); (3) inner = **one** map layer tied to plan vs control failure; outer = **both** maps as a deliberate recovery behavior; (4) **`behavior_server`**.

---

## Future sections (to fill as you progress)

<!-- Add subsections below with dates as you complete steps -->

- [ ] **3.3** — First RViz goal: `/plan`, `/local_plan`, `/cmd_vel` observation notes
- [ ] **3.4** — CLI `NavigateToPose`, cancel, failure modes
- [ ] **3.5** — Costmap layers + footprint / `robot_radius`
- [ ] **3.6** — Navfn vs Smac2D comparison
- [ ] **3.7** — DWB vs RegulatedPurePursuit comparison
- [x] **3.8** — Behavior tree XML narration (see [Step 3.8](#step-38--skim-the-behavior-tree-xml) above)
- [ ] **3.9+** — Tuning, health script, interview one-liners

---

## Changelog

| Date | Added |
|------|--------|
| 2026-10-14 | Step 3.2 Nav2 graph reference (nodes, TF, topics, actions, params, checkpoints) |
| 2026-10-15 | Step 3.8 behavior tree XML reference (structure, primitives, logs, checkpoint) |
