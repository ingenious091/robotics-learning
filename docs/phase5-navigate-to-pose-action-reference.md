
# Phase 5 — `NavigateToPose` action reference (revision notes)

**Purpose:** Explain what **`nav2_msgs/action/NavigateToPose`** is, who owns **`/navigate_to_pose`** on a running stack, and how **`patrol_node`** fits in as an action **client**. Use this when implementing step **5.1** or debugging goals that hang, abort, or get rejected.

**Related:**

- Core learning checkpoint and implemented code (5.1–5.4), including redirects, configuration/launch, final baseline evidence and deferred/unverified work: [patrol node revision](phase5-patrol-node-revision.md).
- Execution plan (steps, checkpoints, cheat sheet): [canvases/phase5-custom-ros2-application-node-plan.canvas.tsx](canvases/phase5-custom-ros2-application-node-plan.canvas.tsx)
- Nav2 graph (planner, controller, BT): [phase3-nav2-autonomous-navigation-reference.md](phase3-nav2-autonomous-navigation-reference.md)
- Phase 4 abort / recovery timing (why you need a patrol deadline): [phase4-dynamic-obstacles-simulation-reference.md](phase4-dynamic-obstacles-simulation-reference.md)
- Code: `ros2_ws/src/warehouse_patrol/warehouse_patrol/patrol_node.py`, `waypoints.py`, `config/warehouse_waypoints.yaml`

**Stack reminder (this repo):** Real Nav2 on **`ros2_arm`**; wall time (`use_sim_time:=false` for patrol). Goals are poses in the **`map`** frame from the saved warehouse map.

---

## One-sentence mental model

You send a **long-running goal** (“go to this pose in `map`”); **`bt_navigator`** runs the behavior tree until the robot arrives, gives up, or someone **cancels**; while it runs you get **feedback** (distance left, recoveries); when it stops the **result message is empty** — you only learn **SUCCEEDED / CANCELED / ABORTED** from the action **status**.

---

## Service vs action (why patrol uses an action)

| Pattern | ROS 2 primitive | Fits when |
|---------|-----------------|-----------|
| One-shot request/response | **Service** | Validate input, enqueue work, return in milliseconds (e.g. **`GoToLocation`** in step 5.3). |
| Long task + progress + cancel | **Action** | Driving across the warehouse for 10–130+ seconds with periodic updates. |

Patrol **navigates** with **`NavigateToPose`**; **redirect** is a **service** that sets intent and **cancels** the current navigation goal.

---

## Inspect the interface (CLI)

```bash
ros2 interface show nav2_msgs/action/NavigateToPose
ros2 action info /navigate_to_pose -t
```

Sections in `interface show` are separated by `---`: **goal**, **result**, **feedback**.

### Goal (what the client sends)

| Field | Type | Meaning |
|-------|------|---------|
| **`pose`** | `geometry_msgs/PoseStamped` | Target in a named frame. **`header.frame_id`**: usually **`map`**. **`pose.position`**: x, y, z (z often 0). **`pose.orientation`**: quaternion heading — build from YAML yaw via `waypoints.yaw_to_quaternion`. |
| **`behavior_tree`** | `string` | Optional BT XML path for this goal only. **Empty string** → Nav2 default from params (this repo: **`nav_p4.xml`**). |

### Result (when the server finishes)

| Field | Type | Meaning |
|-------|------|---------|
| **`result`** | `std_msgs/Empty` | **No payload.** Outcome is **only** the action status on the goal handle (Humble: **4** SUCCEEDED, **5** CANCELED, **6** ABORTED). |

### Feedback (while navigating)

| Field | Meaning |
|-------|---------|
| **`current_pose`** | Best estimate of robot pose (typically **`map`**). |
| **`navigation_time`** | Elapsed time on this goal. |
| **`estimated_time_remaining`** | ETA (often rough). |
| **`number_of_recoveries`** | How many recovery behaviors Nav2 ran (spin, backup, clear costmaps, …). |
| **`distance_remaining`** | Approximate path distance left — good for throttled logging in `patrol_node`. |

Default quaternion hints in `interface show` (`z=0`, `w=1`) are documentation defaults, not values you must send.

---

## Who is on `/navigate_to_pose`? (`action info -t`)

Typical Phase 5 stack:

| Role | Node | Notes |
|------|------|--------|
| **Server (1)** | **`/bt_navigator`** | Only node that **implements** `NavigateToPose`. Accepts goals, ticks BT, publishes feedback + result. |
| **Clients** | **`/waypoint_follower`** | Nav2’s built-in “follow a list of poses” client — same action API; patrol uses **your own loop** for retry/skip/redirect policy. |
| | **`/rviz`**, **`/rviz_navigation_dialog_action_client`** | Manual “Nav2 Goal” testing. |
| | **`/patrol_node`** (after 5.1) | Your application — expect **one more client** when the patrol node runs. |

**Important:** Many clients can **send** goals; Nav2 effectively handles **one active navigation** at a time. A new goal or **cancel** affects the current leg (relevant for **5.3** redirect).

The action **server** may appear in `action info` **before** lifecycle activation; goals sent while Nav2 is inactive are often **REJECTED**. The patrol node should wait with a **timer** (no blocking spin), then retry — see the Phase 5 canvas “Readiness” row.

---

## End-to-end flow (patrol as client)

```mermaid
sequenceDiagram
  participant Patrol as patrol_node
  participant RViz as rviz
  participant BT as bt_navigator
  participant Nav2 as planner / controller / recovery

  Patrol->>BT: send_goal(NavigateToPose)
  Note over RViz,BT: RViz may also send_goal if you click a goal
  BT->>Nav2: behavior tree ticks
  loop while navigating
    BT-->>Patrol: feedback (distance_remaining, recoveries, …)
  end
  BT-->>Patrol: result (empty) + status SUCCEEDED / ABORTED / CANCELED
  Patrol->>Patrol: next waypoint, retry, skip, or redirect
```

Inside **`bt_navigator`**, the BT calls **`planner_server`**, **`controller_server`**, and **`behavior_server`** (Phase 3 reference). Your node does **not** talk to those directly — only to **`/navigate_to_pose`**.

---

## rclpy mapping (step 5.1)

| Idea | Python (Humble) |
|------|------------------|
| Action type + name | `ActionClient(self, NavigateToPose, 'navigate_to_pose')` |
| Build goal | `goal = NavigateToPose.Goal(); goal.pose = pose_stamped; goal.behavior_tree = ''` |
| Non-blocking send | `send_goal_async(goal, feedback_callback=...)` → future → goal handle |
| Accept/reject | Goal response callback: inspect the returned goal handle's **`.accepted`** flag; rejection is **`False`** |
| Result | `get_result_async()` on handle → check **`.status`** (result body is empty) |
| Cancel (5.3) | `cancel_goal_async()` on current handle; result may still be **SUCCEEDED** if cancel loses the race — use a **goal serial** to ignore stale results |

Do **not** call `spin_until_future_complete` or `time.sleep` inside timers/subscriptions on a single-threaded executor — chain with **`add_done_callback`** (see design sketch in the Phase 5 canvas).

---

## Hand goal vs your node (sanity check)

Manual goal to **`shelf_a`** (from cheat sheet in canvas):

```bash
ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose \
  "{pose: {header: {frame_id: map}, pose: {position: {x: -0.5, y: 1.9}, orientation: {z: 0.7071, w: 0.7071}}}}" --feedback
```

Compare leg time (~15 s) and **`distance_remaining`** with what **`patrol_node`** logs after 5.1. Ground truth: **`patrol_monitor.sh`** (sim pose, not AMCL).

---

## Design choices (same action, different owners)

| Approach | Uses `/navigate_to_pose`? | Patrol policy |
|----------|---------------------------|---------------|
| **A. Your `patrol_node` (chosen)** | Yes, raw **ActionClient** | Per-leg retry, skip, deadline, redirect — you own the state machine. |
| **C. `/follow_waypoints`** | Nav2’s waypoint follower | Nav2 owns the loop; hard to retry one shelf and skip on deadline. |
| **B. `nav2_simple_commander`** | Hidden wrapper around same action | Shorter code; less visible cancel/feedback races — compare after 5.1 works. |

---

## Checkpoint (step 5.0)

- [ ] Can list **goal / result / feedback** fields from `ros2 interface show`.
- [ ] Can name the **single server** (`bt_navigator`) and explain why **empty result** ⇒ read **status**.
- [ ] Sent one CLI goal with **`--feedback`** and saw **`distance_remaining`** decrease.
- [ ] Know that **ABORTED** on a bad goal can take **~130 s** on this stack — patrol needs its **own deadline** (5.2).
