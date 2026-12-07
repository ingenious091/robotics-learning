# Phase 5 patrol node revision

**Scope:** Steps 5.1–5.4, including the chosen 5.3 stopping point and the verified launch recovery.  
**Last reviewed:** 8 December 2026.  
**Status:** Phase 5 core learning and implementation complete; remaining validation and deferred hardening are listed explicitly below.  
**Environment:** ROS 2 Humble in `ros2_arm`, native dynamic simulator, wall time.

Use this guide to resume work without rereading the chat. Start with the quick revision, trace the callbacks in the implementation, then use the commands and test evidence when running the robot.

## Phase 5 learning checkpoint

The core application is built and exercised: it patrols named map-frame locations through Nav2, handles deadlines and failed destinations, accepts redirects in the supported states, publishes status, and starts with a reusable configuration and launch file.

| Step | Learning outcome reached |
| --- | --- |
| 5.1 | Asynchronous action client: goal acceptance, feedback, terminal result and repeated waypoint traversal |
| 5.2 | Application state, accepted-goal deadline, cancellation, retry/skip policy and independent monitoring |
| 5.3 | Custom service interface, name validation and cancel-then-redirect with latest accepted intent in supported states |
| 5.4 | YAML parameters, full-stack/patrol-only launch, startup readiness handling and prevention of overlapping robot sessions |

The closing clean baseline completed two loops: ten successful action results, ten physical arrivals in the expected order, zero contacts, and a final health check reporting one Nav2 container, no duplicate node names, fresh TF and `RESULT: OK`. Evidence is linked in the 5.4 section and test table.

This closes the **core learning/implementation checkpoint**. It does not mark every item in the original plan as passed: three repeated cold starts, the 15-minute combined obstacle/redirect soak and the walker-contact follow-up remain unverified. Acceptance-window redirects and goal serials remain explicitly deferred by user choice. The original five-call stress checkpoint has no reported passing result.

## Quick revision

1. The patrol node chooses **which destination comes next**. Nav2 chooses the route and motion.
2. `main()` initializes ROS, constructs `PatrolNode`, then calls `rclpy.spin(node)` to process callbacks.
3. A timer checks `server_is_ready()` without blocking. Discovery alone does not establish lifecycle activation or stack health.
4. `NavigateToPose.Goal()` contains the target pose: frame, timestamp, position and quaternion orientation.
5. `send_goal_async()` returns a future for the **acceptance response**, not arrival.
6. An accepted goal handle provides `get_result_async()` and `cancel_goal_async()`.
7. Feedback reports progress. In Humble, the terminal outcome comes from the result response's **`.status`**; its result payload is empty.
8. A 45-second deadline starts after acceptance. Expiry requests cancellation; the application waits for the terminal result before retrying or advancing.
9. Each waypoint gets two attempts. A second failure skips it; three consecutive skips stop the patrol. A successful goal resets the skip streak.
10. `/patrol/status` reports the application's view. The independent monitor checks simulator position. Those are different measurements.
11. `/patrol/go_to_location` accepts a named destination quickly; `success=True` acknowledges intent, not physical arrival.
12. A redirect during navigation remembers the new destination, requests cancellation, and waits for the old goal's terminal result before scheduling it. The latest accepted destination replaces any earlier pending redirect.
13. Redirects during `SENDING_GOAL` are currently refused. Acceptance-window handling and goal serials were discussed and **explicitly deferred**; they are not implemented.
14. YAML supplies startup policy settings. Full launch starts simulator/Nav2/patrol; `with_stack:=false` starts only the patrol. Both modes refuse an existing patrol process, and full mode also refuses an existing simulator/Nav2 stack.

## Current progress

| Capability | Evidence or status |
| --- | --- |
| Timer, waypoint loading and action-server discovery | Implemented and exercised |
| One goal with acceptance, feedback and result | Implemented and exercised |
| Two normal patrol passes | Ten successful goals and ten monitor arrivals, zero contacts |
| Status publishing | Implemented; observed transitions and periodic messages |
| Deadline and cancellation | Exercised with deliberately short deadlines |
| Retry once, skip, stop after three consecutive skips | Exercised with the 0.5-second policy test |
| Blocked `shelf_c`, then recovery on the next pass | Application log and ground-truth CSV reviewed; zero contacts |
| Start patrol before Nav2 is ready | Original standalone test deferred; waiting, startup rejection/retry and later navigation observed during the clean 5.4 launch |
| Moving walker validation | Two physical passes recorded; one contact-margin event. Action-result review and final health check pending |
| 5.3 custom interface and redirect service | Implemented; user confirmed service discovery and redirect increments working in the chat |
| Redirect during navigation, cancellation, dwell, retry wait and server wait | Implemented; latest accepted request takes priority in supported states. Expanded behavior reported working by the user; no detailed per-state test log supplied |
| Redirect during acceptance and per-goal serial guards | **Deferred by user choice on 8 December 2026; not implemented** |
| Original five-calls-in-two-seconds stress checkpoint | Not evidenced; the final burst-test instructions were not carried out in the chat |
| 5.4 parameters and application launch | Implemented; clean launch and duplicate-process refusal exercised after recovery from overlapping stacks |
| Phase 5 core learning/implementation checkpoint | Complete at the recorded scope; clean two-loop baseline and final health verified |
| 5.4 repeat-start and final soak checkpoints | Three clean-start repetitions and the 15-minute obstacle/redirect soak remain pending |

The default two-pass stop is an exercise limit, now configured through `max_loops` (`0` means unlimited). The counter increments when normal advancement wraps from the last index to the first. Skips and redirect jumps mean `COMPLETED` does not assert that every destination succeeded or that two complete tours were covered.

**Chosen 5.3 checkpoint:** the current service, validation, cancel-then-redirect flow and replacement of pending destinations are enough for this learning step. Continue from this implementation when ready. The original plan's acceptance-window/serial work remains optional follow-up for now; do not treat it as completed or as a prerequisite the user must finish before moving on.

## Files to open

All links below are relative to this document. Host workspace files are mounted inside the container at `/root/ros2_ws`.

| File | What to read there |
| --- | --- |
| [patrol_node.py](../ros2_ws/src/warehouse_patrol/warehouse_patrol/patrol_node.py) | Node, callbacks, timers, state and failure policy |
| [waypoints.py](../ros2_ws/src/warehouse_patrol/warehouse_patrol/waypoints.py) | YAML validation, `Waypoint` dataclass and yaw conversion |
| [warehouse_waypoints.yaml](../ros2_ws/config/warehouse_waypoints.yaml) | Named locations and patrol order |
| [setup.py](../ros2_ws/src/warehouse_patrol/setup.py) | Registers `patrol_node = warehouse_patrol.patrol_node:main` |
| [package.xml](../ros2_ws/src/warehouse_patrol/package.xml) | Runtime dependencies, including `rclpy`, `nav2_msgs` and `std_msgs` |
| [GoToLocation.srv](../ros2_ws/src/warehouse_interfaces/srv/GoToLocation.srv) | Custom redirect request and response fields |
| [interface CMakeLists.txt](../ros2_ws/src/warehouse_interfaces/CMakeLists.txt) | Generates ROS interface code from the `.srv` file |
| [interface package.xml](../ros2_ws/src/warehouse_interfaces/package.xml) | Interface-generation/runtime dependencies and package type |
| [patrol_monitor.py](../ros2_ws/tools/patrol_monitor.py) | Independent physical-arrival criteria and CSV output |
| [start_phase5.sh](../ros2_ws/scripts/start_phase5.sh) | Builds packages, restarts the stack and starts waypoint markers |
| [patrol_params.yaml](../ros2_ws/src/warehouse_patrol/config/patrol_params.yaml) | Startup configuration for the patrol policy and dispatch timer |
| [patrol.launch.py](../ros2_ws/src/warehouse_patrol/launch/patrol.launch.py) | Starts patrol alone or simulator/Nav2/patrol, with a process-conflict check before starting children |

The implementation has grown beyond its original skeleton docstring. Read the methods for current behavior. For the full roadmap, use the [readable phase 5 plan](phases/phase5-custom-ros2-application-node-plan.md); for action message fields, use the [NavigateToPose reference](phase5-navigate-to-pose-action-reference.md).

## The application boundary

| Decision | Owner |
| --- | --- |
| Visit shelf A, then B, or skip C | `patrol_node` |
| Calculate a route to the requested pose | Nav2 planner |
| Select immediate velocity commands | Nav2 controller |
| Run navigation recoveries | Nav2 behavior tree and servers |
| Retry a failed destination or continue the patrol | `patrol_node` |
| Validate a named redirect and interrupt the current leg | `patrol_node` service and result callbacks |

The patrol uses `/navigate_to_pose`, whose server is `bt_navigator`. It does not calculate paths or publish normal driving commands itself. RViz is another possible action client; use it as a viewer while the patrol owns the goals.

## How the code starts

```python
rclpy.init(args=args)
node = PatrolNode()
rclpy.spin(node)
```

`PatrolNode()` executes `__init__()`. The constructor initializes ROS interfaces, loads configuration and registers callbacks. `spin()` lets the executor invoke those callbacks as events become ready. With the current single-threaded execution, callbacks should return promptly so other callbacks can run.

A callback is a function registered for a later event:

```python
self.create_timer(2.0, self.check_nav2)
future.add_done_callback(self.on_goal_response)
```

Pass `self.check_nav2`, not `self.check_nav2()`: the first passes the function; the second calls it immediately.

Do not wait for a future synchronously inside these callbacks. Sleeping blocks the executor thread; waiting for completion that needs that same executor can deadlock it. Use the callback chain and timers instead.

## Waypoints and goal construction

`load_waypoints()` returns:

```python
self.frame_id   # 'map'
self.order     # ['shelf_a', 'shelf_b', 'shelf_c', 'shelf_d', 'dock']
self.waypoints # Dictionary: location name -> Waypoint(name, x, y, yaw)
```

`self._index` selects a name from the order. The selected `Waypoint` supplies its coordinates. The loader checks required fields and rejects patrol names missing from the dictionary.

The request is built from that selected waypoint:

```python
goal = NavigateToPose.Goal()
goal.pose.header.frame_id = self.frame_id
goal.pose.header.stamp = self.get_clock().now().to_msg()
goal.pose.pose.position.x = waypoint.x
goal.pose.pose.position.y = waypoint.y

_, _, z, w = yaw_to_quaternion(waypoint.yaw)
goal.pose.pose.orientation.z = z
goal.pose.pose.orientation.w = w
```

`goal.pose` is already a `PoseStamped`. The frame says how to interpret the coordinates; the timestamp uses the node clock. The helper converts planar yaw into quaternion components. Orientation x and y remain zero for this planar rotation. Leaving `behavior_tree` empty selects Nav2's configured default tree.

## The callback chain

```text
check_nav2                 Timer polls for the action server
  -> send_current_goal    Build and asynchronously send one request
      -> on_goal_response Read acceptance/rejection
          -> on_feedback  Receive progress while navigation runs
          -> on_result    Read terminal status and apply policy
              -> schedule_pending_redirect, advance_waypoint or handle_failure
                  -> reset scheduling timer, or stop issuing goals
```

Feedback callbacks can run around the acceptance/result callbacks; this outline expresses responsibilities rather than a strict ordering of every message.

| Method | Responsibility |
| --- | --- |
| `check_nav2()` | Dispatch only in waiting/dwell/retry states; poll availability and cancel the scheduling timer before sending |
| `send_current_goal()` | Reset per-goal deadline tracking, construct the request and attach callbacks |
| `on_goal_response()` | Handle rejection or retain the accepted handle, start the deadline and request the result |
| `on_feedback()` | Log remaining distance, throttled to about once every two seconds |
| `on_result()` | Clear the completed goal's tracking, honor a pending redirect before normal retry/advance logic, otherwise apply the ordinary outcome policy |
| `on_go_to_location()` | Validate a service request, then request cancellation, replace pending intent or schedule a redirect according to state |
| `schedule_pending_redirect()` | Consume pending intent, select its index, reset the attempt and schedule dispatch after two seconds; call only when no goal/acceptance response is outstanding |
| `advance_waypoint()` | Advance the index, reset attempt to 1, count passes and schedule the next destination |
| `handle_failure()` | Retry, skip, or stop according to the attempt budget and skip streak |
| `check_deadline()` | Request cancellation once when an accepted goal exceeds its budget |
| `publish_status()` | Publish the current application snapshot |
| `set_state()` | Publish and log state changes immediately |

### Two different futures

```python
acceptance_future = self._client.send_goal_async(
    goal, feedback_callback=self.on_feedback
)
acceptance_future.add_done_callback(self.on_goal_response)

# Inside the accepted branch of on_goal_response:
result_future = self._goal_handle.get_result_async()
result_future.add_done_callback(self.on_result)
```

The first future produces a goal handle; inspect `.accepted`. The second produces the result response; inspect `.status`. A rejected request does not mean the robot tried to drive and failed.

The first feedback sample can contain zero or an earlier distance value before the new calculation settles. It is progress telemetry, not an arrival signal. The normal patrol advances on a terminal `SUCCEEDED` result; an accepted redirect changes the selected destination through its separate handoff logic.

## State and timers

| State | Meaning |
| --- | --- |
| `WAITING_FOR_NAV2` | Waiting for server availability or retrying an initial startup rejection |
| `SENDING_GOAL` | Waiting for the goal acceptance response |
| `NAVIGATING` | Goal accepted; execution deadline is active |
| `CANCELLING` | Cancellation requested because of a deadline or redirect; terminal result still pending |
| `RETRY_WAIT` | Same waypoint selected, next attempt scheduled |
| `SKIPPED` | Both attempts exhausted; skip recorded before advancing or stopping |
| `DWELL` | Two-second pause before sending the next selected destination |
| `COMPLETED` | Advancement reached the positive configured loop limit; no further goals scheduled, including when redirects shortened route coverage |
| `FAILED` | Application stopped issuing new goals after failure or an error |

`SKIPPED` may be brief: the same callback can publish it and then publish `DWELL` for the next target. The status publisher reports every state change as well as periodic snapshots.

| Timer | Interval | Role |
| --- | --- | --- |
| `_timer` | `dispatch_interval_sec`, default 2.0 s | Poll readiness and schedule a retry or the next destination |
| `_status_timer` | 1.0 s | Publish status, even while moving or after the patrol stops |
| `_deadline_timer` | 0.2 s | Check whether the accepted goal exceeded its deadline |

The scheduling timer is cancelled before a goal is sent. It is reset after an initial startup rejection, a retry decision, advancement or scheduling a redirect with no outstanding goal. It is not reset merely because cancellation is requested. `check_nav2()` also refuses to dispatch outside `WAITING_FOR_NAV2`, `DWELL` and `RETRY_WAIT`.

## Deadline and cancellation

The default `goal_timeout_sec` is **45.0**. Clear-route legs in the recorded normal run were roughly 10–21 seconds, so 45 seconds was chosen as an initial allowance with margin, rather than a universal robot setting.

On acceptance:

```python
self._deadline_at = monotonic() + self._goal_timeout_sec
```

`monotonic()` measures elapsed time independently of system date adjustments. Goal timestamps still use the node clock. Both fit the current wall-time simulator; this deadline behavior would need review if switching to a pausable simulation clock.

On expiry, the watchdog sets `_timed_out`, clears the deadline, changes state to `CANCELLING`, then calls `cancel_goal_async()`. It keeps waiting on the result future already registered for that goal.

```text
NAVIGATING -> deadline expires -> CANCELLING
           -> terminal result -> classify outcome -> apply failure policy
```

The 0.2-second polling interval and scheduling mean expiry is detected shortly after the configured duration, not at an exact instant.

**Cancellation is a request, not completion.** The current code stores the cancel future but does not inspect its response or impose a cancellation-response deadline. If Nav2 never returns a terminal result, it can remain in `CANCELLING`. The execution budget starts only after acceptance, so it also does not bound time waiting in `SENDING_GOAL`.

### Nav2 status versus application outcome

| Observed result | Application interpretation |
| --- | --- |
| `SUCCEEDED` | Success, including when success races with a cancel request |
| `CANCELED` after our deadline expired | `TIMEOUT` |
| Other unsuccessful terminal result after our deadline expired | `TIMEOUT` in the current implementation |
| `ABORTED` before our deadline | Nav2 failed; apply retry policy |
| Unsuccessful terminal result with a pending redirect | Classify as `REDIRECTED` and schedule the requested destination instead of retrying/skipping the old one |
| `CANCELED` without our timeout flag or a pending redirect | Unexpected cancellation; stop issuing goals |

`on_result()` clears deadline tracking and the active handle before applying the next decision. `TIMEOUT` and `REDIRECTED` are application classifications, not Nav2 action statuses. The pending-redirect branch runs before ordinary failure handling; it takes priority even if cancellation originally began because of a timeout. If the old goal succeeds before cancellation lands, its successful visit is retained and the redirect still proceeds.

## Retry and skip policy

| Situation | Decision |
| --- | --- |
| Server not discovered | Keep waiting; do not consume attempts |
| Request rejected before any goal has been accepted this session | Retry startup after the scheduling interval |
| Later `REJECTED`, `ABORTED` or `TIMEOUT`, attempt 1 | Increment attempt to 2 and retry the same index |
| Same failure types on attempt 2 | Record the skip and increment the consecutive-skip count |
| Fewer than three consecutive skips | Advance to the next destination with attempt 1 |
| Third consecutive skip | Enter `FAILED`; stop issuing goals |
| `SUCCEEDED` | Record a successful visit, reset consecutive skips to zero, advance |
| Pending redirect when a terminal result arrives | Preserve any old-goal success, then schedule the new destination without retrying/skipping the interrupted leg |
| Unexpected cancellation/unknown outcome with no pending redirect, or callback error | Stop issuing goals; inspect the logs |

`_has_accepted_goal` means **ever accepted in this process**, not “Nav2 is healthy now.” It distinguishes initial startup rejections from later rejections.

The counters have different scopes:

- `_attempt` belongs to the selected waypoint. Do not reset it inside `send_current_goal()`.
- `_consecutive_skips` counts failed destinations, not individual failed attempts. Only success resets it.
- `_visited` stores names with successful action outcomes; repeated passes can repeat names.
- `_skipped` stores skip events. A skipped location remains in `self.order` and is tried on the next pass.
- `_completed_loops` counts wraps during advancement, including routes shortened by skips or redirects. It is not a complete-tour coverage check.

The wrap operation is `(self._index + 1) % len(self.order)`. With five waypoints, index 4 wraps to 0.

## Status topic

The message type is `std_msgs/String`; its `data` contains JSON. For example, after a first timeout while waiting for the second attempt:

```json
{
  "state": "RETRY_WAIT",
  "target": "shelf_c",
  "completed_loops": 0,
  "last_outcome": "TIMEOUT",
  "attempt": 2,
  "visited": ["shelf_a", "shelf_b"],
  "skipped": [],
  "consecutive_skips": 0,
  "pending_redirect": null
}
```

`target` is the currently selected destination; during dwell it is the next destination. At `COMPLETED`, target is null. `last_outcome` remains the most recently classified attempt outcome until another is recorded. At `FAILED`, the target remains available for diagnosis.

These messages describe application decisions. They do not independently verify physical arrival or guarantee that a server-side goal stopped after a communication error.

## Step 5.3: named-location redirect service

### What this step achieves

An external caller can ask the application to change destination by name, rather than clicking an RViz goal. The application translates that name using the existing YAML and continues to use Nav2's `NavigateToPose` action for the long-running motion.

Think of the service as a short API handler accepting work. `/patrol/status` and the action result describe what happens afterward; the service response does not wait for arrival.

### Interface and package wiring

The separate `warehouse_interfaces` package uses `ament_cmake` to generate code from:

```text
# srv/GoToLocation.srv
string location
---
bool success
string message
```

Above `---` is the request; below it is the response. The package's `rosidl_generate_interfaces(...)` instruction generates the Python type. `warehouse_patrol/package.xml` declares `<depend>warehouse_interfaces</depend>` so the dependency is visible to the build system. The node remains Python and imports:

```python
from warehouse_interfaces.srv import GoToLocation
```

The constructor registers the endpoint and callback:

```python
self._go_to_service = self.create_service(
    GoToLocation,
    'patrol/go_to_location',
    self.on_go_to_location,
)
```

The service name resolves to `/patrol/go_to_location` in the current root namespace. The node name `patrol_node` does not automatically prefix it. During this exercise the CLI initially waited because the code registered `go_to_location` while the caller requested `patrol/go_to_location`; correcting the name and restarting the node resolved that mismatch.

### Implemented request policy

The callback strips surrounding whitespace and checks the name before changing state. A target must exist in both `self.waypoints` and `self.order`. All five current locations satisfy both checks.

| Condition/state | Current behavior |
| --- | --- |
| Unknown location or known location outside the patrol order | Return `success=False`; leave the existing mission and pending destination unchanged |
| `NAVIGATING` | Request cancellation; on a successful request submission, remember the destination, clear the old deadline and timeout flag, then enter `CANCELLING` |
| `CANCELLING` | Replace `_pending_redirect`; do not submit another cancellation |
| `DWELL`, `RETRY_WAIT`, `WAITING_FOR_NAV2` | Select the requested destination immediately and restart the two-second scheduling timer |
| `SENDING_GOAL` | Return `success=False`; acceptance-window redirect handling is deliberately deferred |
| `COMPLETED`, `FAILED`, or another unsupported state | Return `success=False`; do not restart the stopped patrol |
| Missing active handle or exception while submitting cancellation | Return `success=False`; inspect the message |

“Latest request wins” means **latest accepted valid request in supported states**. A refused request does not replace the previous destination. `success=True` means intent was accepted, not that Nav2 accepted the future goal, cancellation finished or the robot arrived.

### Follow one redirect through the code

Example: while driving to B, request D:

```text
on_go_to_location("shelf_d")
  remember D; request cancellation; return the service response
  target stays B; pending_redirect is D; state is CANCELLING
                         |
                         v
on_result(old B goal)
  clear old handle/deadline
  if B succeeded before cancellation: retain its successful visit
  otherwise: last_outcome = REDIRECTED
  pending redirect takes priority over retry/skip logic
                         |
                         v
schedule_pending_redirect()
  consume D; select its index; reset attempt to 1
  enter DWELL; restart scheduling timer
                         |
                         v
check_nav2() -> send D -> process D normally
  after D succeeds, normal advancement selects dock
```

The service keeps `_index` pointing at B until B's result is processed, so the old result is attributed to the correct target. It does not clear the old handle or send D immediately after requesting cancellation. The `return` after scheduling the redirect prevents B's result from also executing the ordinary advancement/failure branch.

`schedule_pending_redirect()` changes the selection and resets attempts without itself recording an arrival, incrementing the skip streak or counting a loop. It does not reset the skip streak; an actual success does that. A later successful arrival or exhausted retry budget uses the ordinary patrol policy.

If C is pending during cancellation and a valid request for D arrives, D replaces C. If no goal is outstanding during dwell/retry/server wait, the helper can select D directly. The dispatch callback's state guard prevents it from sending during navigation or cancellation.

During the handoff, status can show:

```json
{
  "state": "CANCELLING",
  "target": "shelf_b",
  "pending_redirect": "shelf_d"
}
```

This is an excerpt of the status message. After scheduling, `target` becomes D and `pending_redirect` becomes null. After D succeeds, the patrol resumes; the redirect is not a command to hold permanently at D.

### Commands for revision

After creating/changing the interface package, build in a configured Ubuntu terminal:

```bash
cd /root/ros2_ws
colcon build --symlink-install --packages-select warehouse_interfaces warehouse_patrol
source install/setup.bash
ros2 interface show warehouse_interfaces/srv/GoToLocation
python3 -c "from warehouse_interfaces.srv import GoToLocation; print(GoToLocation.Request(location='shelf_d'))"
```

With the updated patrol node running, use another configured terminal with the same overlay and DDS environment:

```bash
ros2 service list | grep go_to_location

ros2 service call /patrol/go_to_location \
  warehouse_interfaces/srv/GoToLocation \
  "{location: shelf_d}"

ros2 topic echo /patrol/status
```

Replace the requested name with `kitchen` to exercise unknown-name rejection. Python module edits in the existing symlink installation require a node restart; interface/build metadata changes require rebuilding and sourcing the overlay too. Wait for the old patrol session to finish before starting another client process; stopping a client does not automatically cancel its Nav2 goal.

### Where we deliberately stopped

The user confirmed the service and successive redirect increments working, then chose to stop at this scope for step 5.3. This is a learning checkpoint, not evidence that every original stress-test criterion passed. No detailed redirect-run CSV/log or five-call burst/final-health output was supplied in the chat.

Two proposed changes were **skipped for now**:

- **Redirects while awaiting acceptance:** remember a newer destination during `SENDING_GOAL`, then cancel an accepted old goal or directly schedule the newer destination after rejection. Current behavior is to refuse the service request during that state.
- **Goal serials:** attach an identity to each sent goal and check it in callbacks so old feedback/results cannot mutate newer tracking. No `_goal_serial`, `_active_goal_serial` or serial-based callback guards exist in the current implementation. The code currently relies on its state restrictions and waiting for the old terminal result before scheduling another goal.

The proposed final code and burst-test instructions were discussed but not applied. The current code also retains the earlier cancellation limitation: it stores the cancel future without inspecting the acknowledgement and can wait indefinitely if no terminal result arrives. These are recorded follow-ups, not requirements to resume immediately.

## Step 5.4: configuration, launch and overlapping-stack recovery

The package now installs `config/patrol_params.yaml` and `launch/patrol.launch.py`. Parameters are read during node construction; change startup configuration and restart to apply new application settings.

| Setting | Current YAML value | Meaning |
| --- | --- | --- |
| `goal_timeout_sec` | 45.0 | Accepted-goal execution budget |
| `max_attempts` | 2 | Initial attempt plus one retry |
| `dispatch_interval_sec` | 2.0 | Shared readiness-poll, retry-wait and dwell interval |
| `max_consecutive_skips` | 3 | Consecutive failed destinations before stopping |
| `max_loops` | 2 | Advancement wraps before completion; 0 disables this stop |
| `waypoints_file` | `/root/ros2_ws/config/warehouse_waypoints.yaml` | Named locations and order |
| `use_sim_time` | false | Native simulator uses wall time |

The loop-stop condition must check both `_max_loops > 0` and whether the counter reached the limit. Without the positive-limit check, a configured zero would still stop the patrol after its first wrap.

### Two launch modes

In a configured Ubuntu terminal with the overlay sourced:

```bash
# Full start, when the previous robot stack has stopped:
ros2 launch warehouse_patrol patrol.launch.py

# Patrol only, when simulator/Nav2 already run and no patrol node runs:
ros2 launch warehouse_patrol patrol.launch.py with_stack:=false
```

Choose one mode for a session. Default `with_stack` is true. `params_file` selects patrol settings; `nav2_params_file` selects Nav2 settings; `map` selects the saved map. Full mode starts the simulator and patrol immediately, then includes Nav2 bringup after three seconds. That timer provides spacing, not a readiness guarantee. The node still waits and retries initial goal rejection until Nav2 can accept it. Nav2's included launch settings are scoped inside a `GroupAction`.

`COMPLETED` and `FAILED` stop goal dispatch but leave the patrol process spinning. Stop the previous patrol before starting another, including before a patrol-only launch. Ctrl+C in a standalone patrol session leaves a separately started stack running; Ctrl+C in the full-stack launch stops the processes that launch owns. After stopping a full-stack launch, use full mode again unless you have separately restarted simulator/Nav2.

If the patrol was started as a child of the full launch and has already reached `COMPLETED`, the following Ubuntu commands stop only that installed patrol process and start a new patrol against the surviving stack:

```bash
# After confirming the old patrol is COMPLETED:
pkill -INT -f '/lib/warehouse_patrol/[p]atrol_node'
ros2 launch warehouse_patrol patrol.launch.py with_stack:=false
```

`with_stack:=false` starts a **new patrol**; it does not attach to or replace an existing patrol process. During the recovery session, completed PID 12736 initially blocked this command. Its `COMPLETED` status was verified, only that process was interrupted, and the installed patrol-only preflight then passed while the original simulator and Nav2 remained running. The launch error now distinguishes an existing patrol from an existing simulator/Nav2 stack instead of suggesting the same flag again.

`check_existing_processes()` runs through an `OpaqueFunction` before any child process starts. In this single-robot Linux container it checks `/proc` command lines: full mode refuses an existing simulator/Nav2 or patrol process; patrol-only mode permits the existing stack but refuses another patrol. It reports conflicts instead of killing the existing session. This is a startup check, not an atomic lock against simultaneous independent launchers.

For a fresh full start, first run on the Mac:

```bash
docker exec ros2_arm /root/ros2_ws/scripts/stop_phase5.sh
```

Then launch from the configured Ubuntu terminal. Do not start `start_phase4.sh`/`start_phase5.sh` alongside full launch mode. Those development scripts already start a simulator and Nav2. RViz and Foxglove are viewers; a patrol-only launch does not start the simulator/Nav2, and this launch file does not start those viewers.

### Incident: two stacks produced misleading RViz geometry

On 8 December 2026, inspection found two actual dynamic-simulator processes (PIDs 10984 and 12352) and two actual Nav2 component containers (11079 and 12425), not merely duplicate cached graph names. The older stack came from the development script; the newer stack came from full `patrol.launch.py`. RViz showed inconsistent scan/costmap alignment, the old Nav2 log repeatedly reported sensor origins outside the local costmap, and the new patrol aborted/skipped A/B/C before stopping. Competing robot-state publishers are consistent with those symptoms; the process overlap itself was directly observed.

The original launch allowed this overlap. The fix added the preflight process check, rebuilt the package, stopped both sessions and started one clean full launch. Failure logs and the observed process list were preserved under [p54_duplicate_stack_20261208](../ros2_ws/session_logs/p54_duplicate_stack_20261208/).

Validation included six focused preflight cases (clean start, simulator/Nav2 conflicts, existing-stack patrol-only mode and duplicate patrol rejection in both modes), plus a real second full-launch attempt that was refused before spawning robot processes. The clean baseline then completed two loops: ten `SUCCEEDED` results, ten monitor arrivals in the expected order, errors 0.15–0.32 m and zero contacts. The monitor was stopped after completion and its summary recorded two visits per location. The final saved health check reported one Nav2 container, no duplicate node names, footprint lag 1 s, `map->odom OK` and `RESULT: OK`. Evidence: [recovery CSV](../ros2_ws/logs/phase5/p54_launch_recovery_20261208.csv), [monitor summary](../ros2_ws/logs/phase5/p54_launch_recovery_20261208_monitor.log), [completed launch log](../ros2_ws/session_logs/p54_duplicate_stack_20261208/recovery_launch.log) and [final health snapshot](../ros2_ws/session_logs/p54_duplicate_stack_20261208/recovery_health.log). This was one clean baseline launch, not three cold starts or the final obstacle/redirect soak.

## Session commands

### Mac terminal

If Docker cannot connect to its socket, open Rancher Desktop and wait for its engine. Then:

```bash
docker start ros2_arm
docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh
```

The start script restarts the stack and kills existing patrol/monitor processes. It builds the `warehouse_*` packages, loads the overlay and starts named-waypoint markers. By default, run the patrol separately. A restart also resets simulator position and statistics.

Open the Ubuntu desktop at <http://localhost:6081>, or Foxglove at `ws://localhost:8766`.

### Ubuntu terminal environment

Use the same environment in each terminal participating in the run:

```bash
source /opt/ros/humble/setup.bash
source /root/ros2_ws/install/setup.bash
export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
```

The native stack uses `use_sim_time:=false`. The older Gazebo commands use a different clock setup.

### Build and run

```bash
cd /root/ros2_ws
colcon build --symlink-install --packages-select warehouse_patrol
source install/setup.bash

/root/ros2_ws/scripts/nav2_health.sh
# Continue when RESULT: OK.

ros2 run warehouse_patrol patrol_node \
  --ros-args -p goal_timeout_sec:=45.0
```

Edits to an existing Python module take effect on node restart with the symlink installation. Rebuild for packaging/dependency changes or new installed files. The exact names are `--packages-select` and `patrol_node`.

In another configured Ubuntu terminal:

```bash
ros2 topic echo /patrol/status
```

The process continues spinning after `COMPLETED` or `FAILED`; the current “Exiting” log does not actually exit `main()`. Ctrl+C stops the client process. During active navigation, stopping the client alone does not cancel the accepted server-side goal.

### Independent monitor

Start this before the patrol to capture the whole run:

```bash
/root/ros2_ws/scripts/patrol_monitor.sh \
  --tag p51_two_loops_20261207 \
  --timeout 300
```

Choose a fresh tag for each new batch; existing files are appended to. For a two-pass measurement, do not use `--stop-after-all`: that option ends once every waypoint has been seen at least once. After the node finishes, Ctrl+C prints the monitor summary; otherwise it waits until the timeout.

### RViz

```bash
ros2 run rviz2 rviz2 \
  -d /root/ros2_ws/config/nav2_light.rviz \
  --ros-args -p use_sim_time:=false
```

Keep Fixed Frame set to `map`. Add or configure MarkerArray topic `/sim/obstacles` for red static boxes and orange walkers. Named waypoints use a separate MarkerArray topic, `/patrol/waypoints`. Save the layout with Ctrl+S if changed.

If health reports a frozen footprint or navigation claims instant success far from the goal, preserve logs and restart the stack and RViz before measuring again. The UDP-only profile was already present in the observed freeze; it is not proof that freezing cannot recur.

## Tests and recorded evidence

These are reviewed runs, not benchmarks. Console outcomes and ground-truth arrivals answer different questions.

| Test | Evidence reviewed | Conclusion |
| --- | --- | --- |
| Normal two-pass patrol | [p51 CSV](../ros2_ws/logs/phase5/p51_two_loops_20261207.csv) and console log | Ten successful action results; each location physically recorded twice in order; zero contacts; arrival error 0.12–0.28 m |
| Short single-goal deadline | User-provided console and status messages | `NAVIGATING -> CANCELLING -> FAILED`, application `TIMEOUT`, Nav2 `CANCELED` |
| 0.5-second policy test | User-provided console log | Two cancelled attempts each for A, B and C; skips then `FAILED` on the third consecutive skip |
| Blocked `shelf_c` | [blocked CSV](../ros2_ws/logs/phase5/p52_blocked_20261207.csv) and console log | Two 45-second timeouts, skip after about 92 seconds, continued patrol and success at C on the next pass; zero contacts |
| Moving walker | [walker CSV](../ros2_ws/logs/phase5/p52_walker_20261207.csv) | Ten arrivals, each location twice in order; error 0.12–0.29 m. Contact counter rises to 1 by the second dock arrival; minimum clearance 0.01 m. Action-result review and final health check pending |
| 5.3 service discovery and redirect increments | Current source plus user confirmations in the chat | Interface/service present; name mismatch resolved; single redirect and expanded state handling reported working. Detailed per-state/stress evidence not supplied |
| Acceptance-window handling, serial guards and final burst test | Explicit user deferral on 8 December 2026 | Proposed final increment not implemented or validated; do not count it as passed |
| 5.4 clean launch after removing overlapping stacks | [recovery CSV](../ros2_ws/logs/phase5/p54_launch_recovery_20261208.csv), [monitor summary](../ros2_ws/logs/phase5/p54_launch_recovery_20261208_monitor.log) and captured launch log | Ten successful goals and ten arrivals in order over two loops; zero contacts; health OK. Real duplicate full launch refused. Three-start/soak checkpoints remain pending |

The walker run demonstrates physical route coverage, but does **not** pass a zero-contact criterion. The counter was 0 at the second `shelf_d` arrival (163.2 s) and 1 at the second dock arrival (183.7 s). The CSV narrows the event to that interval; it does not identify the exact instant or cause. Review the node log and final health before closing this validation.

### Why the monitor can count a skipped location

The monitor counts an arrival when simulator truth is within **0.45 m** of a waypoint and its estimated translational speed is below **0.08 m/s**. Its initial parked location is ignored until the robot has left a waypoint region. It does not read the patrol node's accepted target or success status.

The blocked-run CSV records C twice: once at 0.35 m error during the first pass, and later at 0.26 m on the second pass. The application correctly classified the first C goal as timed out and skipped it. A nearby slow/turning interval after obstacle removal can satisfy the monitor independently of goal completion; the CSV alone does not establish the exact cause of that first arrival.

Therefore, “C must appear exactly once in the monitor” was too strict. Verify **policy decisions using node logs/status**, and **position, order and contacts using the monitor**. Its `RESULT: OK` checks that every configured waypoint was visited at least once; it does not by itself prove two passes, correct ordering or zero contacts. Inspect the sequence and counters too.

Contact and clearance values come from simulator statistics about runtime obstacles. A contact is entry within the configured 5 cm margin, not necessarily physical penetration. These statistics do not cover saved-map walls and remain cumulative until reset; a fresh stack resets them.

### Reproduce the policy test

From a freshly restarted stack at the dock, with health OK:

```bash
ros2 run warehouse_patrol patrol_node \
  --ros-args -p goal_timeout_sec:=0.5
```

Expect A attempt 1, A attempt 2, skip A; the same for B and C; then `FAILED`. Restore 45.0 for ordinary navigation. The 0.5-second value tests policy, not navigation performance.

### Reproduce the blocked-shelf test

After a fresh stack and health check, place the blocker in a configured Ubuntu terminal:

```bash
python3 /root/ros2_ws/tools/sim_ctl.py box blocker \
  1.6 -0.5 --w 0.6 --h 0.6
```

Start the monitor with a fresh tag and `--timeout 420`; run the patrol at 45.0 seconds in another terminal. After the node logs `Skipping shelf_c`, remove only that blocker from another configured terminal:

```bash
python3 /root/ros2_ws/tools/sim_ctl.py remove blocker
```

Expect first-pass policy A, B, skip C, D, dock; second-pass success at C. Confirm the skip streak resets after a later success. Two 45-second attempts can take about 92 seconds before skip when cancellation responds promptly; Nav2 can also abort earlier.

### Reproduce the walker test

After a fresh stack and health check:

```bash
python3 /root/ros2_ws/tools/sim_ctl.py load \
  /root/ros2_ws/scenarios/s4_walker_cross.yaml
```

This loads the obstacle specification, not the scenario's navigation goal. Run the patrol at 45.0 seconds and the monitor with a fresh tag and `--timeout 300`. Review two passes, contacts, any retry/skip decisions, and a final health check. To remove runtime obstacles afterward:

```bash
python3 /root/ros2_ws/tools/sim_ctl.py clear
```

### Deferred startup test

This original standalone test remains deferred. Equivalent waiting/startup-rejection/retry behavior was subsequently observed during the clean 5.4 full launch. Use the following only if revisiting the standalone variant and ready to stop the current session.

1. Mac: stop all existing stack processes, including root-owned leftovers:

   ```bash
   docker exec ros2_arm /root/ros2_ws/scripts/stop_phase5.sh
   ```

2. In a configured Ubuntu terminal, start `ros2 run warehouse_patrol patrol_node`. Observe it waiting.
3. Mac: start only the simulator/Nav2 stack while preserving the waiting patrol:

   ```bash
   docker exec -u ubuntu -e KILL_STALE=0 ros2_arm \
     /root/ros2_ws/scripts/start_phase4.sh
   ```

4. Observe waiting, discovery, any startup rejection/retry, then navigation without skipping a destination.

Do not use `start_phase5.sh` for step 3: it deliberately kills existing patrol nodes. `KILL_STALE=0` is appropriate here because step 1 has already removed the old stack.

## Follow-ups after the core learning checkpoint

Core implementation is complete at the recorded scope. Keep these open items visible when revisiting validation or extending the project:

- **Original validation still unverified:** three clean-start repetitions and a 15-minute run combining a walker, a blocked shelf and two redirects. The original five-call stress checkpoint also lacks a reported passing result. These have not been marked passed or explicitly waived.
- **Walker result to investigate:** the earlier walker CSV recorded one contact-margin event. Review its action outcomes, repeat the zero-contact check and collect final health for that run. The clean 5.4 baseline had no runtime obstacles and does not resolve this earlier result.
- **Explicitly deferred by the user:** acceptance-window redirect handling and per-goal serial guards. Supported-state redirects remain the chosen 5.3 scope. The original standalone startup test also remains deferred; equivalent readiness behavior was exercised in the clean full launch.
- **Further robustness work:** inspect cancellation acknowledgements, recover from missing results/server loss, and consider an application-level physical-arrival guard. Current success handling trusts Nav2's estimated pose; simulator truth is checked externally.

The revision and final-file links above provide the durable Phase 5 write-up. The original plan's personal 8–10 sentence explanation can still be used as a recall exercise.

## Recall questions

1. Why do acceptance and completion require different futures?
2. Why is the scheduling timer cancelled before sending a goal?
3. Why does deadline expiry enter `CANCELLING` rather than immediately sending another goal?
4. Why must `_attempt` reset on advancement rather than on every send?
5. When does a `CANCELED` result stop the application, and when does a redirect override normal failure handling?
6. What resets the consecutive-skip streak?
7. Can a location appear in both `visited` and `skipped` over two passes?
8. Why can a physical monitor arrival disagree with the action outcome?
9. What does `success=True` from GoToLocation actually acknowledge?
10. Why does the service keep the old `_index` until its result arrives?
11. What happens to a second valid request during cancellation? What if it arrives during `SENDING_GOAL`?
12. Which proposed 5.3 features were deliberately deferred?
13. When should you use `with_stack:=false`, and why can it refuse to launch even after `COMPLETED`?
14. What does `max_loops: 0` mean, and why is the final baseline distinct from the planned soak?

**Answer key:** (1) Acceptance acknowledges the request; completion describes its terminal outcome. (2) To avoid repeated overlapping requests. (3) The current goal may still be active until a terminal result arrives. (4) Otherwise retries never exhaust their budget. (5) Unexpected cancellation with neither a timeout nor pending redirect stops the patrol; a pending redirect is handled before retry/skip logic. (6) A successful goal. (7) Yes; a skip does not remove the location from the route. (8) The monitor uses simulator proximity and speed, while the action uses Nav2's task result and estimated pose. (9) The application accepted the intent, not arrival or confirmed cancellation. (10) So the old result is still attributed to the old target. (11) During cancellation it replaces pending intent; during `SENDING_GOAL` it is currently refused. (12) Acceptance-window redirect handling and per-goal serial guards; the associated final burst test is not validated. (13) When simulator/Nav2 already run and no patrol process exists; a completed patrol still spins, so it must be stopped before another starts. (14) It disables the loop-limit stop; the baseline verified two ordinary loops, while the planned soak combines runtime obstacles and redirects for 15 minutes.
