# Phase 5 — Custom ROS2 Application Node

> Markdown copy of [the original canvas](../canvases/phase5-custom-ros2-application-node-plan.canvas.tsx). Content and checklist states are preserved from the plan; these boxes do not assess your current progress.

Goal: stop clicking goals and write the application layer yourself: a node that patrols named locations through Nav2, survives a blocked path, and can be redirected by a service call. This is the first phase where you build rather than configure, and the closest to backend work: a small state machine over an unreliable long-running dependency. Everything runs in **ros2_arm** on the unchanged Phase 4 stack; the setup below is already done and tested.

> **What is ready, and what is deliberately not**
> 
> Ready: the stack start script, a package that builds and runs, validated waypoints, a ground-truth checker, Foxglove markers, a stop script. Not written: the action client, failure policy, service and launch file. Those are the learning. The execution plan sketched a hard-coded dict of waypoints; here the same idea lives in `config/warehouse_waypoints.yaml` so the node, the checker and Foxglove share one source of truth.

- **5** — Steps (5.0 to 5.4), not padded to 10

- **8.5 hrs** — Focused time (plan range 8 to 12)

- **5** — Named waypoints, each driven to once

- **1 cmd** — To start the stack (start_phase5.sh)

## Design options considered

| Option | Verdict | Why |
| --- | --- | --- |
| A. Raw rclpy ActionClient in your own node | CHOSEN | This is the skill the phase exists for: goal, accept/reject, feedback, result, cancel. About 150 to 250 lines, and you see every state change. It is also the shape of the code Tier 2 teams actually own. |
| B. nav2_simple_commander BasicNavigator | Installed, comparison only | goToPose / isTaskComplete / cancelTask in a polling loop. Much shorter, but it hides cancel races and feedback handling, and its loop is blocking. Worth a 30 minute rewrite of the patrol loop after 5.1 to see what it hides. |
| C. Nav2's own /follow_waypoints action | Already running, not used | Hand it a list and it drives them in order. Fine for a fixed patrol, but you get no per-leg policy (retry once, skip, redirect) because the loop lives inside Nav2. A redirect would mean cancelling the whole list. |
| D. C++ node with rclcpp_action | Optional stretch after the Python version works | Tier 2 postings ask for C++. The logic is identical; port it once you know what the logic is. Your container already builds ament_cmake (robot_telemetry). |
| E. Redirect as an action instead of a service | Not chosen | A service answers in milliseconds with accepted / rejected, which is the right call for 'go somewhere else now'. The long-running part is already visible on /patrol/status. Phase 6 turns that into GET /jobs/{id}. |

## What was added to the repo

| Piece | What it does |
| --- | --- |
| scripts/start_phase5.sh | Runs start_phase4.sh (dynamic sim, Nav2, Foxglove), then colcon-builds every src/warehouse_* package with --symlink-install, then starts the waypoint markers. Run it with docker exec -e PATROL=1 to also start your node. Adds the overlay to ~/.bashrc so new desktop terminals see your package. |
| scripts/stop_phase5.sh | Kills sim, Nav2, Foxglove, launch files, your node and the monitors. Needed before the cold-start test in 5.4. A script file on purpose: pkill -f from a one-off bash -c matches its own command line. |
| config/warehouse_waypoints.yaml | dock + shelf_a..d in the map frame with patrol_order. Each point is at least 0.5 m from any wall or pillar edge (computed from the PGM) and was driven to once through Nav2. |
| src/warehouse_patrol/ | ament_python package that builds and runs today. waypoints.py: loader + validator + yaw to quaternion. patrol_node.py: skeleton that loads the YAML and has TODOs for 5.1 to 5.3. test/: 3 pytest checks on the YAML. setup.py already installs anything you drop into launch/ and config/. |
| tools/patrol_monitor.py + scripts/patrol_monitor.sh | Ground-truth checker, independent of your node. Reads /sim/stats (true pose, not AMCL), decides 'arrived' as within 0.45 m and slower than 0.08 m/s, prints each arrival with leg time, writes logs/phase5/TAG.csv, exits 0 only if every patrol_order waypoint was visited. |
| /patrol/waypoints | MarkerArray in frame map (cylinder + name) so Foxglove shows where the named locations are. Published by the monitor in --markers-only mode, started by start_phase5.sh. |
| warehouse_interfaces (created in 5.3) | ament_cmake package with srv/GoToLocation.srv. Not pre-built: writing it is part of the learning. The CMake, package.xml and srv text below were built and imported in the container. |

## Measured on this stack before you start

| Fact | Setup | Result | Why it matters |
| --- | --- | --- | --- |
| Cold start | start_phase5.sh to 'ready' | about 14 s | Sim + Nav2 + build (build is a no-op after the first time) |
| Patrol loop, no obstacles | dock to shelf_a, a to b, b to c, c to d, d to dock | 15.5, 16.9, 9.4, 12.3, 21.0 s | About 75 s per loop; ground-truth arrival error 0.18 to 0.30 m, 0 contacts |
| Goal on an unmapped obstacle | box 0.6 x 0.6 on top of shelf_c, goal to shelf_c | ABORTED after 131.6 s | The planner fails every second, recoveries cycle (6 outer retries, 5 s waits), robot drifted to (1.45, -1.54). Your node cannot wait for Nav2 to give up |
| Node vs. Nav2 readiness | ros2 launch of sim + Nav2 + node | node up about 7 s before Nav2 is active | A launch file starts everything at once. Goals sent too early are rejected or fail, so the node must wait and retry |

One run each with the Phase 4 final params (`nav2_params.yaml`, `nav_p4.xml`), goals sent through a throwaway Python client. Spot readings, not a benchmark: use them to know what normal looks like and to set your deadline.

> **The 131 second abort decides the design of step 5.2**
> 
> Nav2 will not tell you quickly that a goal is hopeless: the behavior tree retries and recovers for about two minutes. A patrol that waits for ABORTED is stuck for two minutes per blocked shelf. Your node needs its own per-goal deadline and a cancel, set from the 10 to 21 s legs above (a deadline of 40 to 60 s). Choosing that number, and defending it, is a real engineering decision.

## The startup routine for every session

| Where | Command | Wait for / expect |
| --- | --- | --- |
| Mac terminal (once per session) | `docker start ros2_arm`  then  `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh` | Prints `phase5 stack ready`. It restarts the Phase 4 stack (same process names), so never run start_native.sh or start_phase4.sh next to it. |
| Open the desktop | http://localhost:6081, then a **new** terminal | New terminals inherit the DDS env and the colcon overlay from ~/.bashrc. After the first build of a NEW package (warehouse_interfaces) open another new terminal. |
| Foxglove (viewer) | Mac app, `ws://localhost:8766`, 3D panel | Add /patrol/waypoints (named locations), /sim/obstacles, /plan, the costmaps. foxglove_nav2_layout.json in ros2_ws/config is a starting layout. |
| Your edit-run loop | edit patrol_node.py, Ctrl-C, `ros2 run warehouse_patrol patrol_node` | --symlink-install makes Python edits live. Rebuild only after setup.py, package.xml or new files change. Keep the stack running: Nav2 takes about 14 s to come back, your node takes 1 s. |
| Check what really happened | `/root/ros2_ws/scripts/patrol_monitor.sh --tag NAME --stop-after-all --timeout 300` | Ground truth from the sim. Your own logs say what the node believes; the monitor says what the robot did. |
| Reset everything | `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/stop_phase5.sh`, then start_phase5.sh | Also puts the robot back on the dock. Do it whenever AMCL and ground truth disagree. |

> **One stack at a time, one patrol node at a time**
> 
> `start_phase5.sh`, `start_phase4.sh` and `start_native.sh` kill the same process names. Two `patrol_node` processes would both send goals to Nav2 and cancel each other without any error. `start_phase5.sh` and `stop_phase5.sh` kill stale ones; check with `ros2 node list | sort | uniq -d` if behavior looks haunted.

## Command cheat sheet

```text
# all inside ros2_arm as ubuntu (a new 6081 desktop terminal already has the env and the overlay)
cd /root/ros2_ws
python3 -m pytest src/warehouse_patrol/test -q                   # 3 passed: waypoint file + helpers
colcon build --symlink-install --packages-select warehouse_patrol   # after setup.py / package.xml / new files only
ros2 run warehouse_patrol patrol_node
ros2 run warehouse_patrol patrol_node --ros-args -p waypoints_file:=/root/ros2_ws/config/warehouse_waypoints.yaml

# what really happened (ground truth from the sim, independent of your node)
/root/ros2_ws/scripts/patrol_monitor.sh --tag p51_first --stop-after-all --timeout 300
/root/ros2_ws/scripts/patrol_monitor.sh --tag soak --timeout 900

# make things go wrong on purpose (same sim_ctl.py as Phase 4)
T=/root/ros2_ws/tools
python3 $T/sim_ctl.py box blocker 1.6 -0.5 --w 0.6 --h 0.6          # on top of shelf_c: unreachable
python3 $T/sim_ctl.py walker ped --path -0.5,-1.4 -0.5,1.4 --speed 0.2
python3 $T/sim_ctl.py remove blocker
python3 $T/sim_ctl.py clear
python3 $T/sim_ctl.py stats

# one raw goal by hand (compare with what your node does); shelf_a from the YAML
ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose \
  "{pose: {header: {frame_id: map}, pose: {position: {x: -0.5, y: 1.9}, orientation: {z: 0.7071, w: 0.7071}}}}" --feedback

# look at your node from outside
ros2 node list | sort | uniq -d                  # duplicate names = two patrol nodes running
ros2 action info /navigate_to_pose -t
ros2 topic echo /patrol/status
ros2 service call /patrol/go_to_location warehouse_interfaces/srv/GoToLocation "{location: shelf_d}"
/root/ros2_ws/scripts/nav2_health.sh               # RESULT: OK before any measured run
```

## Skills & concepts this phase covers

Deep dive on the action contract and patrol flow diagram: **docs/phase5-navigate-to-pose-action-reference.md** (goal / feedback / empty result + status, bt_navigator server, mermaid sequence, rclpy checklist).

| Concept | What it means / why it matters |
| --- | --- |
| Action client lifecycle | send_goal_async returns a future; its result is a goal handle that may be rejected. Then get_result_async returns another future; its result has .status. In Humble the NavigateToPose result message is empty, so the outcome is only in status (4 succeeded, 5 canceled, 6 aborted). Feedback carries distance_remaining, number_of_recoveries, navigation_time. |
| Never block inside a callback | rclpy.spin_until_future_complete or time.sleep inside a subscription, timer or service callback of a node that is being spun by a single-threaded executor deadlocks it. Chain with add_done_callback and keep state in fields, or use MultiThreadedExecutor with a ReentrantCallbackGroup. For a patrol loop the callback chain is simpler and has fewer races. |
| Four outcomes plus one of your own | REJECTED (server not active or goal invalid), ABORTED (Nav2 gave up), CANCELED (someone cancelled), SUCCEEDED, and TIMEOUT, which only your node can produce. Each one needs a deliberate branch. 'Retry' is wrong for REJECTED during startup and wrong for CANCELED you caused yourself. |
| Cancel is a request, not an instant | cancel_goal_async asks; the result still arrives later with CANCELED, and a goal can also finish SUCCEEDED before the cancel lands. If you start the next goal and then a stale result for the old one shows up, you advance twice. Tag every goal with a serial and ignore results that are not for the current one. |
| Readiness: server visible is not Nav2 active | The navigate_to_pose action server exists from configure, but the lifecycle manager activates it later, and goals sent while it is inactive are rejected. Wait for the server with a timer (no blocking), treat REJECTED at startup as 'try again in 2 s', and optionally check the bt_navigator lifecycle state. |
| Parameters and wall time | declare_parameter with defaults, overridden from a YAML at launch (deadline, retries, dwell, waypoints_file). This stack runs on wall time, so use_sim_time stays false for your node; with Gazebo later it would be true. Stamp poses with the node clock and frame_id map. |
| Custom interfaces need ament_cmake | An ament_python package cannot generate messages. Interfaces live in their own ament_cmake package with rosidl_generate_interfaces; the consumer lists it as a dependency. After the first build, terminals must re-source to see the new package. ros2 interface show checks it. |
| Services should answer fast | The service callback validates the name, records the intent, requests the cancel and returns. It must not wait for the robot to arrive. That is exactly the same backend rule as an HTTP handler that enqueues a job instead of doing it inline. |
| Launch files | A Python launch file is a function returning a description: Node, ExecuteProcess, IncludeLaunchDescription, TimerAction, launch arguments, parameter files. Anything a launch file loads must be installed by setup.py data_files, which the skeleton already does for launch/ and config/. |

## Step overview

| Step | What you're doing | Rough time | Checkpoint |
| --- | --- | --- | --- |
| 5.0 | Start the stack, confirm the setup, read the raw goal stream | 30 min | start_phase5.sh ready, tests pass, you can list the action's goal/feedback/result fields |
| 5.1 | Patrol loop with an action client | 150 min | Zero clicks: monitor reports every waypoint, 2 full loops; node survives starting before Nav2 is active |
| 5.2 | Failure policy + /patrol/status | 90 min | A blocked shelf is retried once then skipped within your deadline; next loop picks it up again |
| 5.3 | GoToLocation service with a custom .srv | 120 min | ros2 service call redirects mid-leg; bad name is refused; 5 rapid calls end at the last one |
| 5.4 | One-command launch, soak, write-up | 120 min | Cold start with a single ros2 launch; 15 min soak with a walker, a block and 2 redirects; PROJECT.md updated |

---

## Step 5.0 — Start the stack, confirm the setup, read the raw goal stream

- [ ] docker start ros2_arm, then docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase5.sh. Expect 'phase5 stack ready: Nav2 active, dynamic sim up, packages built: warehouse_patrol ...'
- [ ] Connect Foxglove to ws://localhost:8766, add a 3D panel, turn on /patrol/waypoints and /sim/obstacles. Find all five named locations on the map and match them against config/warehouse_waypoints.yaml
- [ ] In a new 6081 terminal: cd /root/ros2_ws && python3 -m pytest src/warehouse_patrol/test -q (3 passed), then ros2 run warehouse_patrol patrol_node. It should log 'loaded 5 waypoints ... patrol order: shelf_a -> ... -> dock' and sit there. Ctrl-C it
- [ ] Run ros2 interface show nav2_msgs/action/NavigateToPose and ros2 action info /navigate_to_pose -t. Write down the goal, result and feedback fields. Note that the result is empty: the outcome is only the status code
- [ ] Send shelf_a by hand with the CLI line in the cheat sheet (--feedback). Watch distance_remaining fall and note the total time (about 15 s). These are the numbers your node's log must match
- [ ] Skim src/warehouse_patrol/warehouse_patrol/waypoints.py and patrol_node.py so you know what is already provided

> **Checkpoint 5.0**
> 
> The stack is up, the tests pass, the skeleton runs, and you can list what the action sends back while a goal is running.

---

## Step 5.1 — Patrol loop with an action client

Why first: it is the smallest version of the whole application, and every later step is a policy added to this loop. Write the state sketch below as a comment before any code.

- [ ] Copy the sketch below into patrol_node.py as a comment and adjust it to how you want to structure the node. Decide up front: callback chain on a single thread, no blocking calls
- [ ] Add the ActionClient for NavigateToPose ('navigate_to_pose'). Build a PoseStamped from a Waypoint: frame_id from the YAML, node clock stamp, orientation from yaw_to_quaternion
- [ ] Wait for Nav2 without blocking: a 1 Hz timer that checks the server and only then sends the first goal. Log once when it becomes ready
- [ ] On the goal response log accepted or rejected. Rejected means 'try again in 2 s', not 'next waypoint'. On feedback log distance_remaining at most every 2 s (get_logger().info(..., throttle_duration_sec=2.0)). On the result log name, status and elapsed seconds, then advance the index modulo the patrol length
- [ ] In another terminal run patrol_monitor.sh --tag p51 --stop-after-all, then start the node. Watch Foxglove: zero RViz clicks, two full loops. Compare each leg time with the step 5.0 numbers (about 75 s per loop)
- [ ] Startup race: run start_phase5.sh in the Mac terminal and, about 3 s after it begins (it takes about 14 s), start your node in a desktop terminal. It must wait for Nav2, then patrol: no crash, no skipped waypoint
- [ ] Optional 30 minutes: rewrite the loop with BasicNavigator.goToPose and compare the code size and what you can no longer see (rejections, feedback timing, cancel result)

```text
# Step 5.1 / 5.3: write something like this in a comment block BEFORE any code
states:   WAITING_FOR_NAV2 -> GOING -> DWELL -> GOING ...        (+ RETRY_WAIT, FAILED)
fields:   self.order, self.index           # patrol position
          self.goal_serial                 # incremented for every goal you send
          self.goal_handle                 # None when nothing is running
          self.override                    # waypoint name set by the service, or None
events:   timer 1 Hz        -> WAITING_FOR_NAV2: server ready? then send next goal
          goal_response     -> accepted: keep handle, ask for result  | rejected: RETRY_WAIT
          feedback          -> log distance_remaining every 2 s
          result(serial)    -> if serial != self.goal_serial: ignore (stale)
                               SUCCEEDED -> DWELL then advance   ABORTED/TIMEOUT -> failure policy
                               CANCELED  -> if self.override: go there, else: nothing (you asked for it)
          deadline timer    -> cancel_goal_async(), mark the goal TIMEOUT
          service           -> validate name, set self.override, cancel_goal_async(), return at once
rule:     no spin_until_future_complete, no time.sleep, in any of the above
```

> **Checkpoint 5.1**
> 
> The monitor reports RESULT: OK with at least two loops and zero contacts, no clicks anywhere, and the node starts correctly whether Nav2 is ready or not.

---

## Step 5.2 — Failure policy + /patrol/status

The first production-shaped part: a timeout, a retry budget, a skip rule, and a status topic so a person (or Phase 6) can see what the node thinks.

- [ ] Add a per-goal deadline timer. Pick a value from the measured legs (10 to 21 s) and write down why, and what it would be on a slower real robot. On expiry call cancel_goal_async and mark the goal TIMEOUT
- [ ] Policy: ABORTED, TIMEOUT or a second REJECTED retries the same waypoint once after a short wait; a second failure skips it with a WARN that names the waypoint, the status and the attempts. Three skips in a row put the node in FAILED and stop sending goals (log an ERROR)
- [ ] Publish /patrol/status as JSON in a std_msgs/String: state, target, attempt, visited, skipped, at 1 Hz and on every state change. Check with ros2 topic echo
- [ ] Test 1, blocked shelf: sim_ctl.py box blocker 1.6 -0.5 --w 0.6 --h 0.6, then start the patrol. shelf_c fails, is retried once, is skipped, and the loop goes on to shelf_d and dock. Remove the box and confirm the next loop visits shelf_c. The monitor sequence should show exactly that gap
- [ ] Test 2, moving obstacle: a walker across a lane (cheat sheet). Nav2 should handle it with no failure at your layer; if it does not, find out which parameter or deadline caused the abort
- [ ] Write down the time from 'box placed' to 'skipped' and compare it with the 131 s that waiting for Nav2 would have cost

> **Checkpoint 5.2**
> 
> With a shelf blocked the patrol keeps running, skips it within your deadline, logs why, and comes back to it once the block is gone, and /patrol/status shows each of those states.

---

## Step 5.3 — GoToLocation service with a custom .srv

> **Learning checkpoint, 8 December 2026:** the custom interface and redirect service are implemented, and the user confirmed the redirect increments working. The user chose to stop at the current scope: requests during `SENDING_GOAL` are refused; acceptance-window handling and per-goal serial guards are explicitly deferred. The original checklist below remains the full plan, not a claim that every stress criterion passed. See [the current 5.3 revision](../phase5-patrol-node-revision.md#step-53-named-location-redirect-service) for actual behavior, evidence and deferred work.

The hardest step, because of cancel races, not because of ROS. Decide the semantics first and write them in one paragraph: what happens to the interrupted leg, and where the patrol resumes after the redirect target.

- [ ] Create warehouse_interfaces with the snippet below. Build it, open a NEW terminal, and confirm ros2 interface show warehouse_interfaces/srv/GoToLocation prints the fields
- [ ] Add the dependency to warehouse_patrol/package.xml and a service at 'patrol/go_to_location'. The callback validates the name against the waypoints, sets self.override, requests the cancel, and returns success plus a message. It never waits for the robot
- [ ] Default behavior to implement (change it if you prefer, but write down why): unknown name returns success false with the valid names and changes nothing; a valid name cancels the current goal, goes there, dwells 2 s, then the patrol continues from the waypoint after it in patrol_order
- [ ] Stale results: use the goal serial from 5.1. Test by calling the service twice within a second, once during a leg, once during the RETRY wait (no active goal), and once during the dwell. Each must end at the last requested location with no lingering goal
- [ ] Test: ros2 service call /patrol/go_to_location ... {location: shelf_d} while the robot is heading for shelf_b. Watch the robot turn; the monitor sequence should show shelf_d next, then the patrol continuing
- [ ] Spam test: 5 calls in 2 seconds with different valid names. The robot ends at the last one, the node does not crash, nav2_health.sh says RESULT: OK

```text
# Step 5.3: the interface package (all of this was built and imported in the container)
cd /root/ros2_ws/src && mkdir -p warehouse_interfaces/srv && cd warehouse_interfaces

# srv/GoToLocation.srv   (request above the ---, response below)
string location
---
bool success
string message

# CMakeLists.txt
cmake_minimum_required(VERSION 3.8)
project(warehouse_interfaces)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/GoToLocation.srv"
)

ament_export_dependencies(rosidl_default_runtime)
ament_package()

# package.xml  (the parts that matter)
<buildtool_depend>ament_cmake</buildtool_depend>
<buildtool_depend>rosidl_default_generators</buildtool_depend>
<exec_depend>rosidl_default_runtime</exec_depend>
<member_of_group>rosidl_interface_packages</member_of_group>
<export><build_type>ament_cmake</build_type></export>

# then, in src/warehouse_patrol/package.xml add:   <depend>warehouse_interfaces</depend>
# build + check (start_phase5.sh would also build it); open a NEW terminal afterwards
cd /root/ros2_ws && colcon build --symlink-install --packages-select warehouse_interfaces warehouse_patrol
ros2 interface show warehouse_interfaces/srv/GoToLocation
```

> **Checkpoint 5.3**
> 
> One service call redirects the robot mid-leg, a bad name is refused with a useful message, rapid calls cannot confuse the node, and you can explain in two sentences why a stale CANCELED result must be ignored.

---

## Step 5.4 — One-command launch, soak, write-up

> **Core learning checkpoint, 8 December 2026:** parameters and `patrol.launch.py` are implemented, including full-stack/patrol-only modes and a check that refuses overlapping robot processes. A clean full launch completed two loops: ten successful goals, ten ground-truth arrivals in order, zero contacts and final health OK. Phase 5 core learning/implementation is complete at the recorded 5.3 scope. The three-start repetition and combined 15-minute soak below remain unverified; the original checklist is preserved rather than marked fully passed. See the [Phase 5 revision and closing status](../phase5-patrol-node-revision.md#phase-5-learning-checkpoint).

- [ ] Move the magic numbers (deadline, retries, dwell, waypoint file) into config/patrol_params.yaml and declare them as parameters. setup.py installs anything in config/ and launch/ already
- [ ] Write launch/patrol.launch.py following the outline below: sim, Nav2 bringup (use_sim_time false), your node with the params file, and a with_stack argument so the same file can also run against a stack you started yourself
- [ ] Cold-start test: stop_phase5.sh, then ONLY ros2 launch warehouse_patrol patrol.launch.py in a desktop terminal. Run the monitor in a second terminal. Repeat three times; the node starts about 7 s before Nav2 is active and must still behave
- [ ] Soak, 15 minutes: patrol_monitor.sh --tag soak --timeout 900 while a walker crosses a lane, one shelf is blocked for a few minutes, and you call the redirect service twice. Run nav2_health.sh at the end (RESULT: OK) and check the node log did not grow warnings per loop
- [ ] Write 8 to 10 sentences in your own words: the state machine, why the deadline is what it is, what a stale result is and how you ignore it, and what the node would need to run on a real robot (use_sim_time, namespaces, a different goal tolerance)
- [ ] Update docs/context/PROJECT.md: Phase 5 status, the final file list, the chosen deadline and why. Copy the final params file next to the others in config/

```text
# Step 5.4: launch/patrol.launch.py (outline of the pieces; this pattern was proven with a throwaway file)
sim   = ExecuteProcess(cmd=['python3', '/root/ros2_ws/tools/fake_tb3_sim_dyn.py', '--ros-args',
                            '-p', 'map_yaml:=/root/ros2_ws/maps/tb3_world.yaml'], output='screen')
nav2  = TimerAction(period=3.0, actions=[IncludeLaunchDescription(
            PythonLaunchDescriptionSource(<nav2_bringup share>/launch/bringup_launch.py),
            launch_arguments={'map': ..., 'params_file': '/root/ros2_ws/config/nav2_params.yaml',
                              'use_sim_time': 'false'}.items())])
patrol = Node(package='warehouse_patrol', executable='patrol_node', output='screen',
              parameters=[<share>/config/patrol_params.yaml, {'waypoints_file': LaunchConfiguration('waypoints_file')}])
# DeclareLaunchArgument('with_stack', default_value='true') + IfCondition(...) on sim and nav2
#   lets the same file run against a stack you already started with start_phase5.sh.
# foxglove_bridge is optional here; start_phase5.sh remains the 'development' entry point.

# cold-start test: stop everything first, then ONE command
docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/stop_phase5.sh
ros2 launch warehouse_patrol patrol.launch.py        # in a desktop terminal
# env needed in that shell: ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42 FASTRTPS_DEFAULT_PROFILES_FILE=.../fastdds_no_shm.xml
```

> **Checkpoint 5.4 — Phase 5 complete**
> 
> One launch command, zero manual RViz interaction: the robot visits the named locations in order, survives a blocked shelf and a walker, and you can interrupt it with a service call to send it to a specific location on demand. Phase 6 reuses exactly this: the HTTP layer calls the service and polls /patrol/status.

---

## Optional stretch (not required for the checkpoint)

### Port the node to C++ (rclcpp_action)

Same state machine, different client library. Tier 2 postings ask for C++, and once the Python version has a spec in your head the port is mostly syntax. Put it in a new ament_cmake package next to robot_telemetry and compare lines of code and rebuild time.

### Pause / resume and a dock-on-low-battery rule

Add two std_srvs/Trigger services (no custom interface needed) and a fake battery that drains per leg. Below a threshold the node sends the robot to dock and holds. It is a small, realistic extra state with its own races to get right.

---

## Troubleshooting

### "Package 'warehouse_patrol' not found" or ImportError for warehouse_interfaces

The terminal was opened before the build. Open a new desktop terminal, or `source /root/ros2_ws/install/setup.bash`. A brand-new package (warehouse_interfaces) needs a re-source even if the overlay was already sourced.

### Goals are rejected or fail right after startup

Nav2 is not active yet, or the stack is frozen. Check `/root/ros2_ws/scripts/nav2_health.sh`. The node must treat early rejections as a reason to wait, not as a failed waypoint. If health says FROZEN, rerun start_phase5.sh.

### Node stops reacting after you add a wait in a callback

spin_until_future_complete or sleep inside a callback blocks the only executor thread, so the result callback that would complete the future never runs. Replace it with add_done_callback and a state field.

### Robot behaves as if two nodes are fighting

Probably two patrol_node processes. `ros2 node list | sort | uniq -d`, then `stop_phase5.sh` and start again. A launch file you forgot to Ctrl-C counts too.

### Monitor shows no arrivals, or the robot "arrived" somewhere else

Different DDS env in that terminal (the wrapper script sets it; plain python3 does not). If positions disagree with Nav2, AMCL and the sim have drifted apart: run stop_phase5.sh then start_phase5.sh, which also puts the robot back on the dock.

### Python edits have no effect, or a new file is not found

Edits to existing .py files are live only with --symlink-install (start_phase5.sh uses it). New launch or config files, a changed setup.py, or a new entry point need `colcon build --symlink-install --packages-select warehouse_patrol`, then a restart of the node.

---

**Scripts**

`scripts/start_phase5.sh`, `scripts/stop_phase5.sh`, `scripts/patrol_monitor.sh`, `tools/patrol_monitor.py`, `config/warehouse_waypoints.yaml`, `src/warehouse_patrol/`. All under ros2_ws on your Mac, bind-mounted into the container. Results: `ros2_ws/logs/phase5/*.csv`.

Continues from **phase4-dynamic-obstacles-recovery-plan**. Next: Phase 6 — optional FastAPI wrapper over the service and /patrol/status.
