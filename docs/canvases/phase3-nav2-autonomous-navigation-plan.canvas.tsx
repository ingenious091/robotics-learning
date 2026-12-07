import {
  H1,
  H2,
  Text,
  Stack,
  Grid,
  Card,
  CardHeader,
  CardBody,
  Table,
  Stat,
  Callout,
  Code,
  Divider,
  Pill,
  Row,
  TodoListCard,
  mergeStyle,
  useHostTheme,
  type TodoItem,
} from "cursor/canvas";

function todos(items: string[], prefix: string): TodoItem[] {
  return items.map((content, i) => ({ id: `${prefix}-${i}`, content, status: "pending" as const }));
}

/** Monospace block for multi-line commands / config. Flat, theme-token colours only. */
function Cmd({ children }: { children: string }) {
  const theme = useHostTheme();
  return (
    <pre
      style={mergeStyle({
        margin: 0,
        padding: "10px 12px",
        background: theme.fill.tertiary,
        color: theme.text.primary,
        border: `1px solid ${theme.stroke.tertiary}`,
        borderRadius: 6,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: 12,
        lineHeight: 1.5,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      })}
    >
      {children}
    </pre>
  );
}

const envBlock = `export ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42
export FASTRTPS_DEFAULT_PROFILES_FILE=/root/ros2_ws/config/fastdds_no_shm.xml
source /opt/ros/humble/setup.bash`;

const setupRows = [
  ["Container", "`ros2_arm` (native arm64 image, same noVNC desktop)", "Port 6081 = browser desktop. Port 8766 = optional Foxglove bridge."],
  ["Robot + world", "`ros2_ws/tools/fake_tb3_sim.py`", "A small Python node: integrates a diff-drive pose from `/cmd_vel`, ray-casts a 360° lidar on your saved map, publishes `/odom`, `/scan` and TF."],
  ["Navigation", "Real Nav2 (`nav2_bringup`)", "Same AMCL, costmaps, planner, DWB controller, behavior tree and `nav2_params.yaml` you would run anywhere."],
  ["Time", "Wall clock, `use_sim_time:=false`", "There is no `/clock`. That is expected here, not a fault."],
  ["GUI", "RViz in the 6081 desktop (or Foxglove, optional)", "RViz is only a viewer. Goals can also be sent from a terminal."],
  ["DDS", "UDP only, `ROS_LOCALHOST_ONLY=1`, `ROS_DOMAIN_ID=42`", "UDP-only avoids the idle-time TF freeze; the localhost domain keeps other containers from leaking into this stack."],
];

const simRows = [
  ["World", "Your Phase 2 map image (walls + pillars as 2D occupancy)", "3D `turtlebot3_world` mesh with physics"],
  ["Lidar", "Ray-cast on the map pixels, small Gaussian noise", "Gazebo ray sensor plugin"],
  ["Motion", "Diff-drive equations + circle collision against the map", "Physics engine: friction, inertia, wheel plugin"],
  ["Time", "Real wall clock", "`/clock` sim time"],
  ["CPU on your Mac", "Low (Nav2 ~30%, sim ~15%)", "High, and unusable under x86 emulation"],
  ["Good for", "Everything in Phase 3: AMCL, costmaps, planners, controllers, BT, goals", "The above plus physics, sensor realism, sim-to-real work"],
  ["Why not used", "n/a", "Gazebo Classic + `turtlebot3_gazebo` have no arm64 apt packages, so no native Gazebo on your Mac without a bigger rebuild"],
];

const tabRows = [
  ["Mac terminal (once per session)", "`docker start ros2_arm`  then  `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_native.sh`", "Prints `native stack ready: Nav2 active`. It stops leftovers, then starts the fake sim, Nav2 and the Foxglove bridge. It does not start RViz."],
  ["Open the desktop", "http://localhost:6081, then open a **new** terminal in it", "New terminals inherit the DDS settings from `~/.bashrc`. Old terminals do not."],
  ["Env (if a terminal looks unset)", "Paste the env block below", "Needed for any `ros2` command in a terminal opened before the fix."],
  ["Health check", "`/root/ros2_ws/scripts/nav2_health.sh`", "Prints `RESULT: OK`. It auto-detects wall-clock mode."],
  ["RViz (LAST)", "`ros2 run rviz2 rviz2 -d /root/ros2_ws/config/nav2_light.rviz`", "No `use_sim_time` flag on this stack. Fixed Frame = `map`. Map, scan, costmaps and plan render."],
  ["Goals from the terminal", "`ros2 action send_goal /navigate_to_pose ...` (step 3.4)", "The most reliable way to test. Works with or without RViz."],
];

const skillsRows = [
  ["Nav2 architecture", "`bt_navigator` runs a behavior tree that calls `planner_server` (global path) and `controller_server` (local control), with `behavior_server` for recoveries (spin, backup, wait). Both planner and controller own a `costmap_2d`. Lifecycle nodes are brought up by `lifecycle_manager_navigation`."],
  ["Global vs. local costmap", "Global: whole map in the `map` frame, static layer + obstacle layer + inflation. Local: a small rolling window (3 m x 3 m in your params) in the `odom` frame, rebuilt from live `/scan`. The local costmap is what reacts to things not on the map."],
  ["Global planner plugin", "`NavfnPlanner` (Dijkstra on the grid, your current default) or `SmacPlanner2D` (A*-style, smoother paths). This is the grid path-planning you know from DSA, running on the global costmap."],
  ["Local controller plugin", "`DWB` (samples velocity trajectories and scores them with critics: PathAlign, GoalDist, BaseObstacle...) or `RegulatedPurePursuit` (follows the path with a lookahead point, slows near obstacles/curves). This is the genuinely new algorithm of the phase."],
  ["`nav2_params.yaml`", "One file for AMCL, BT navigator, controller, both costmaps, planner, behaviors, velocity smoother. `config/nav2_params.orig.yaml` is your untouched copy. Differences today: `controller_frequency` 20 → 10, and AMCL `set_initial_pose` at (-2.0, -0.5). Nav2's launch rewrites `use_sim_time` for you from the launch argument."],
  ["`NavigateToPose` action", "Long-running, cancellable goal with feedback (`distance_remaining`, `number_of_recoveries`). RViz's Nav2 Goal tool and `ros2 action send_goal` both call it."],
  ["Velocity chain", "DWB → `cmd_vel_nav` → `velocity_smoother` → `/cmd_vel` → `fake_tb3_sim`. Teleop and `behavior_server` also publish `/cmd_vel`, so stop any teleop before autonomous runs."],
  ["Default BT (read-only)", "`navigate_to_pose_w_replanning_and_recovery.xml`: replans at 1 Hz, follows the path, and on failure rotates through four recoveries one per failure: clear costmaps, spin, wait, backup. You skim it; you do not edit it yet (Phase 4 exercises it)."],
  ["tf during navigation", "`map → odom` (AMCL), `odom → base_footprint` (`fake_tb3_sim`), `base_footprint → base_link → base_scan` (static TF from `fake_tb3_sim`). Every Nav2 failure you will see is a tf, time, or costmap failure in disguise."],
];

const overviewRows = [
  ["3.0", "Start the native stack + health check", "30 min", "`start_native.sh` prints ready; `nav2_health.sh` → `RESULT: OK`"],
  ["3.1", "Deterministic start: initial pose without clicking", "45 min", "Nav2 `Managed nodes are active` every time, no RViz needed first"],
  ["3.2", "Read the Nav2 graph before driving it", "60 min", "Node list, lifecycle states, tf tree, topics explained in your own words"],
  ["3.3", "First goal from RViz", "45 min", "Robot reaches goal; you can point at /plan, /local_plan, /cmd_vel"],
  ["3.4", "Goals from the CLI + cancel", "45 min", "`send_goal --feedback` finishes SUCCEEDED; a cancel works"],
  ["3.5", "Costmaps + footprint check", "60 min", "You can toggle and explain each layer; robot_radius justified"],
  ["3.6", "Swap the global planner (Navfn → Smac2D)", "90 min", "Both planners compared on the same goal; notes written"],
  ["3.7", "Controller compare: DWB vs RegulatedPurePursuit", "90 min", "Same goals under both; pick one and say why"],
  ["3.8", "Skim the behavior tree XML", "45 min", "You can narrate what the BT does on success and on failure"],
  ["3.9", "Repeatability + write-up", "90 min", "3+ goals, 2 full repeats each, soak test, short note"],
];

export default function Phase3Nav2AutonomousNavigationPlan() {
  return (
    <Stack gap={24} style={{ paddingBottom: 40 }}>
      <Stack gap={8}>
        <H1>Phase 3 — Nav2 Autonomous Navigation</H1>
        <Text tone="secondary">
          Goal: send a goal and the robot plans and drives there on your saved map, repeatably. Everything runs in{" "}
          <Text as="span" weight="semibold">ros2_arm</Text> (native arm64) with the Phase 2 map{" "}
          <Code>/root/ros2_ws/maps/tb3_world.yaml</Code> and your <Code>config/nav2_params.yaml</Code>. The robot and
          lidar come from a lightweight simulator instead of Gazebo, but the navigation stack is the real Nav2.
        </Text>
      </Stack>

      <Callout tone="info" title="Why the setup changed (short version)">
        The old container ran Intel (x86) code emulated on your Apple Silicon Mac. Gazebo + Nav2 + RViz overloaded it,
        and Nav2's transform data kept freezing. A native arm64 image fixes the speed, but Gazebo Classic and the
        TurtleBot3 Gazebo packages have no arm64 build, so a small fake simulator feeds Nav2 the same topics instead.
        Your notes should read: <Text as="span" weight="semibold">real Nav2, simplified simulated robot</Text>.
      </Callout>

      <Grid columns={4} gap={16}>
        <Stat value="10" label="Steps in this phase" />
        <Stat value="10–14 hrs" label="Focused time (plan range 15–25 incl. debugging slack)" tone="info" />
        <Stat value="1 cmd" label="To start the whole stack (start_native.sh)" />
        <Stat value="3+" label="Distinct goals to repeat reliably" tone="success" />
      </Grid>

      <Stack gap={12}>
        <H2>The current setup in one table</H2>
        <Table headers={["Part", "What", "Notes"]} rows={setupRows} />
      </Stack>

      <Stack gap={12}>
        <H2>Fake simulator vs. Gazebo — what you give up</H2>
        <Table headers={["", "fake_tb3_sim (now)", "Gazebo (before)"]} rows={simRows} />
        <Text tone="secondary" size="small">
          For Phase 3 Nav2 learning the difference does not matter: Nav2 only sees <Code>/scan</Code>,{" "}
          <Code>/odom</Code>, TF and <Code>/cmd_vel</Code>. Gazebo matters later for physics-heavy work or sim-to-real;
          for that you would need a native Linux amd64 machine, a cloud VM, or a Gazebo Fortress rebuild.
        </Text>
      </Stack>

      <Stack gap={12}>
        <H2>The startup routine for every session</H2>
        <Table headers={["Where", "Command", "Wait for / expect"]} rows={tabRows} />
        <Cmd>{envBlock}</Cmd>
        <Callout tone="info" title="Stop, restart and recovery rules">
          Restart the whole thing by running <Code>start_native.sh</Code> again: it kills the fake sim, Nav2 and the
          bridge first. Close RViz before restarting and open it again afterwards. To stop everything:{" "}
          <Code>docker stop ros2_arm</Code>. After two or more days away, always rerun{" "}
          <Code>start_native.sh</Code> before trusting a goal. Logs: <Code>/tmp/native/nav2.log</Code>,{" "}
          <Code>sim.log</Code>, <Code>fox.log</Code> inside the container.
        </Callout>
      </Stack>

      <Stack gap={12}>
        <H2>Skills &amp; concepts this phase covers</H2>
        <Table headers={["Concept", "What it means / why it matters"]} rows={skillsRows} />
      </Stack>

      <Stack gap={12}>
        <H2>Step overview</H2>
        <Table
          headers={["Step", "What you're doing", "Rough time", "Checkpoint"]}
          rows={overviewRows}
          columnAlign={["left", "left", "right", "left"]}
        />
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.0 — Start the native stack + health check</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "On the Mac: docker start ros2_arm, then docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_native.sh — expect 'native stack ready: Nav2 active'",
              "Open http://localhost:6081 and a NEW terminal. If unsure the env is set, paste the env block above",
              "Run /root/ros2_ws/scripts/nav2_health.sh — expect 'time source: wall clock', footprint lag 0 s, map->odom OK, RESULT: OK",
              "Do not look for /clock: it is not published on this stack. Check ros2 topic hz /scan (about 5 Hz) and ros2 topic hz /odom (about 50 Hz) instead",
              "Confirm the planner/controller packages exist: dpkg -l | grep -E 'nav2-(smac|regulated|navfn|dwb)'; if one is missing, sudo apt install it (arm64 has all of them)",
            ],
            "s30"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.0">
          `start_native.sh` finishes, `nav2_health.sh` says RESULT: OK, and `/scan` and `/odom` are both streaming.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.1 — Deterministic start: initial pose without clicking</H2>
        <Text tone="secondary" size="small">
          Why: Nav2's planner activation blocks until the `map` frame exists, and the `map` frame only exists after AMCL
          has a pose. The fake robot always starts at (-2.0, -0.5, yaw 0), so AMCL can be seeded automatically.
        </Text>
        <Callout tone="info" title="Where the pose goes (not on the launch command)">
          You do <Text as="span" weight="semibold">not</Text> pass `set_initial_pose` on the launch line. The launch
          loads one file: <Text as="span" family="mono">params_file:=/root/ros2_ws/config/nav2_params.yaml</Text>. The
          pose lives in the <Text as="span" family="mono">amcl: → ros__parameters:</Text> block of that file, already
          set for you.
        </Callout>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Open config/nav2_params.yaml on the Mac and find the amcl block: set_initial_pose: true and initial_pose x -2.0, y -0.5, z 0.0, yaw 0.0",
              "Check the start_native.sh log: grep -E 'Setting pose|Managed nodes are active' /tmp/native/nav2.log — expect 'Setting pose ... -2.000 -0.500 0.000' and both managers active",
              "If you ever change the robot's start pose, change start_x / start_y / start_yaw for fake_tb3_sim and the yaml values together, or the scan will not line up with the map",
              "Option A (CLI only): publish /initialpose once after Nav2 starts — command below (only if set_initial_pose is off)",
              "Verify before opening RViz: ros2 run tf2_ros tf2_echo map odom prints a transform",
            ],
            "s31"
          )}
        />
        <Cmd>{`# Option B (already in the repo) - amcl -> ros__parameters in config/nav2_params.yaml:
    set_initial_pose: true
    initial_pose:
      x: -2.0
      y: -0.5
      z: 0.0
      yaw: 0.0

# Option A: one-shot CLI (only if you are NOT using set_initial_pose in yaml)
ros2 topic pub --times 3 --qos-reliability reliable /initialpose \\
  geometry_msgs/msg/PoseWithCovarianceStamped \\
  "{header: {frame_id: map}, pose: {pose: {position: {x: -2.0, y: -0.5, z: 0.0}, \\
    orientation: {x: 0.0, y: 0.0, z: 0.0, w: 1.0}}, \\
    covariance: [0.25,0,0,0,0,0, 0,0.25,0,0,0,0, 0,0,0,0,0,0, 0,0,0,0,0,0, 0,0,0,0,0,0, 0,0,0,0,0,0.0685]}}"`}</Cmd>
        <Callout tone="success" title="Checkpoint 3.1">
          After `start_native.sh`, Nav2 reaches 'Managed nodes are active' and `map → odom` exists, all before RViz is
          opened.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.2 — Read the Nav2 graph before driving it</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "ros2 node list: identify fake_tb3_sim, amcl, map_server, planner_server, controller_server, behavior_server, bt_navigator, velocity_smoother, and the two lifecycle managers. Note global_costmap and local_costmap are nodes inside planner/controller",
              "ros2 lifecycle get /bt_navigator (and /controller_server, /planner_server, /amcl): all should say active [3]",
              "ros2 run tf2_tools view_frames, open the PDF: write the chain map -> odom -> base_footprint -> base_link -> base_scan on paper and name who publishes each link (AMCL, fake_tb3_sim, fake_tb3_sim static)",
              "ros2 topic list | grep -E 'costmap|plan|cmd_vel|goal': find /global_costmap/costmap, /local_costmap/costmap, /plan, /local_plan, /cmd_vel_nav, /cmd_vel",
              "ros2 action list: find /navigate_to_pose; ros2 action info /navigate_to_pose to see the server and clients",
              "Open config/nav2_params.yaml and locate: local_costmap size (3 x 3 m, rolling window), global_costmap plugins, planner_plugins, controller_plugins, controller_frequency, robot_radius",
            ],
            "s32"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.2">
          You can state, without looking, which node owns the global plan, which owns velocity commands, who publishes
          `map → odom`, and why the local costmap lives in the `odom` frame.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.3 — First goal from RViz</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Run nav2_health.sh first and wait for RESULT: OK. Close any teleop (it also publishes /cmd_vel)",
              "In a new 6081 terminal: ros2 run rviz2 rviz2 -d /root/ros2_ws/config/nav2_light.rviz (no use_sim_time flag). Fixed Frame = map",
              "The light config hides TF, particle cloud, markers and bumper to save CPU. Turn displays on one at a time if you want to study them",
              "Pick a goal 1–1.5 m away in clearly free space. Click Nav2 Goal, click-and-drag at the target (drag direction = final heading)",
              "Watch in order: global plan line appears, robot starts, local plan (short line) moves with it, robot stops within tolerance (xy 0.25 m, yaw 0.25 rad in your params)",
              "In /tmp/native/nav2.log confirm the pair: 'Begin navigating from current location (...) to (...)' then 'Reached the goal!' and 'Goal succeeded'",
              "In a spare terminal run ros2 topic echo /cmd_vel_nav during one goal and note linear/angular values and the 0.26 m/s cap",
            ],
            "s33"
          )}
        />
        <Callout tone="warning" title="If RViz freezes or a goal sticks">
          Do not keep clicking. Run `nav2_health.sh`. If it says FROZEN, or the RViz window is unresponsive, close
          RViz, rerun `start_native.sh`, and use the CLI for the next goals (step 3.4). Tell yourself which of
          the two failed: the Nav2 data (`nav2_health.sh`) or just the RViz window.
        </Callout>
        <Callout tone="success" title="Checkpoint 3.3">
          One RViz goal ends in 'Goal succeeded' and you can point at the global plan, local plan, and the cmd_vel
          that produced the motion.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.4 — Goals from the CLI + cancel</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "In a 6081 terminal (env block set), send a goal with feedback (command below). Read distance_remaining, number_of_recoveries and navigation_time as it runs",
              "Send another goal and press Ctrl+C in the CLI mid-way: the action is canceled and the robot should stop. Check the Nav2 log line",
              "Send a goal into a wall or outside the map and observe the failure: planner error, then recoveries, then 'Goal failed'. Write down which log line told you why",
              "Compare the feedback numbers with what you see in RViz so the action interface feels concrete",
              "Use the CLI for all the repeat runs in step 3.9: it is the most reliable way to test and removes the RViz click from the loop",
            ],
            "s34"
          )}
        />
        <Cmd>{`# in a terminal inside ros2_arm (env block above set)
ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose \\
  "{pose: {header: {frame_id: map}, pose: {position: {x: -2.0, y: 0.8, z: 0.0}, orientation: {w: 1.0}}}}" \\
  --feedback

# from the Mac without opening the desktop:
docker exec -it -u ubuntu ros2_arm bash`}</Cmd>
        <Callout tone="success" title="Checkpoint 3.4">
          CLI goal finishes with `SUCCEEDED`, a canceled goal stops the robot, and you can describe what a deliberate
          failure looks like in the logs.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.5 — Costmaps + footprint check</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "In RViz toggle Global Costmap and Local Costmap one at a time. Describe what each layer adds (static walls, inflation halo, live lidar hits)",
              "Place a goal near a wall and see how the planned path keeps away from it because of inflation_radius 0.55 and cost_scaling_factor 3.0",
              "Footprint check: robot_radius is 0.22 in both costmaps. Waffle is about 0.281 m x 0.306 m, half-diagonal ~0.21 m, so 0.22 m is a correct circumscribed radius. The fake robot collides with a 0.18 m circle, so it can get slightly closer to walls than Nav2 plans for",
              "Rule of thumb to write down: inflation_radius must be larger than robot_radius or the robot will graze walls; too large and it refuses narrow gaps (you will test that in Phase 4)",
              "Change nothing yet. Just record the current values of resolution, inflation_radius, cost_scaling_factor, robot_radius for later comparison",
            ],
            "s35"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.5">
          You can explain why global and local costmaps are separate, what inflation does, and why 0.22 m is the right
          radius for the Waffle.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.6 — Swap the global planner (Navfn → Smac2D)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Baseline first: send one fixed goal (pick one with a turn in the route), screenshot the global plan, and note planning time from the log",
              "Back up the file: cp config/nav2_params.yaml config/nav2_params.navfn.yaml",
              "Edit planner_server.GridBased as in the snippet below (Smac2D). Optional: set expected_planner_frequency to 1.0 to stop the 'missed its desired rate of 20 Hz' warning, since the BT only replans at 1 Hz",
              "Restart with start_native.sh — params are read only at startup. Wait for Managed nodes are active, then RViz",
              "Send the same goal and compare: path smoothness, distance from walls, time to plan, any new warnings",
              "Decide which you keep for the rest of the project and write two sentences on why. If unsure, keep Navfn and keep Smac as a documented option",
            ],
            "s36"
          )}
        />
        <Cmd>{`planner_server:
  ros__parameters:
    expected_planner_frequency: 1.0
    use_sim_time: false   # the launch argument rewrites this anyway
    planner_plugins: ["GridBased"]
    GridBased:
      plugin: "nav2_smac_planner/SmacPlanner2D"
      tolerance: 0.25
      downsample_costmap: false
      downsampling_factor: 1
      allow_unknown: true
      max_iterations: 1000000
      max_on_approach_iterations: 1000
      max_planning_time: 2.0
      cost_travel_multiplier: 2.0
      use_final_approach_orientation: false`}</Cmd>
        <Callout tone="neutral" title="If the planner fails to configure">
          The plugin id `nav2_smac_planner/SmacPlanner2D` and these parameter names exist in Humble. If Nav2 still
          fails after the edit, read the first red line in /tmp/native/nav2.log, then check{" "}
          `ros2 param list /planner_server` once it comes up. The stock nav2_bringup params file only ships Navfn, so
          this snippet is the only Smac example. Revert with the `.navfn.yaml` backup.
        </Callout>
        <Callout tone="success" title="Checkpoint 3.6">
          You have run the same goal under both planners and can say what differed in path shape and planning time.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.7 — Controller compare: DWB vs RegulatedPurePursuit</H2>
        <TodoListCard
          todos={todos(
            [
              "Keep DWB as the baseline: run 3 goals and note smoothness, speed, and any oscillation or rotate-in-place near the goal",
              "Back up params again, then switch controller_plugins to RegulatedPurePursuit (plugin: nav2_regulated_pure_pursuit_controller::RegulatedPurePursuitController). Start from the example block in nav2_bringup/params/nav2_params.yaml and set desired_linear_vel 0.26 to match your robot cap",
              "Restart with start_native.sh and run the same 3 goals; compare path tracking, cornering speed, and goal approach",
              "Write down in a table: controller, goal, result, time, behavior. Keep whichever is better for the warehouse use case, with one sentence of reasoning",
              "Optional: tune one DWB critic (e.g. PathAlign.scale) and one RPP parameter (lookahead_dist) and note the visible effect — preparation for Phase 4 tuning",
            ],
            "s37"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.7">
          You have driven the same goals with both controllers, can explain trajectory sampling (DWB) versus
          lookahead-point tracking (RPP) in your own words, and chose one.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.8 — Skim the behavior tree XML</H2>
        <TodoListCard
          todos={todos(
            [
              "Open /opt/ros/humble/share/nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml (this is the default your config uses since no BT path is set)",
              "Find the main loop: a PipelineSequence containing RateController (1 Hz) wrapping ComputePathToPose, then FollowPath; each is a RecoveryNode that clears the relevant costmap and retries once",
              "Find the outer recovery side: a ReactiveFallback with a RoundRobin of four actions in order: ClearingActions (clear local + global costmap), Spin 1.57 rad, Wait 5 s, BackUp 0.30 m. NavigateRecovery allows 6 retries before the goal fails",
              "Tie it to the logs you have seen: 'Passing new path to controller' = replan result; 'Controller patience exceeded' = FollowPath failed; 'Running spin/backup/wait' = recovery branch",
              "Write 4–6 sentences: what happens on success, what happens when the planner fails, what happens when the controller fails",
            ],
            "s38"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.8">
          You can narrate the default BT: replan once per second, follow the path, and on failure rotate through
          clear-costmaps, spin, wait and backup (up to 6 retries) before the goal fails.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 3.9 — Repeatability + write-up</H2>
        <TodoListCard
          todos={todos(
            [
              "Choose 3 goals in different areas of the map (e.g. one near each side of the central obstacles) and give them names",
              "Run each goal twice from the same start in the same session: result, time, final position error (compare /amcl_pose with the goal)",
              "Do one full fresh run: docker stop ros2_arm, docker start ros2_arm, start_native.sh, then all 3 goals again. This proves the routine, not just the config",
              "Soak test: docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/soak_native.sh 5 150, then cat /tmp/native/soak.log inside the container. Every round should say SUCCEEDED and lag=0s, including after the 150 s idle gaps",
              "Update docs/context/PROJECT.md phase status when this checkpoint is met",
              "Without reopening docs, write 6–8 sentences: costmap layers and why they are separate, global vs. local planner roles, what the initial pose and map -> odom do, and what each of tf, time, and costmap failures looked like when something broke",
            ],
            "s39"
          )}
        />
        <Callout tone="success" title="Checkpoint 3.9 — Phase 3 complete">
          Sending a goal makes the robot autonomously plan and drive there, stopping accurately and repeatably for at
          least 3 different locations, including after a fresh start and the soak test. You are ready for Phase 4
          (unmapped obstacles, moving obstacles and recovery tuning), which reuses this exact stack. Note for Phase 4:
          the fake simulator only knows the saved map, so new obstacles must be added to the simulator's map or tested
          another way.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Troubleshooting</H2>
        <Grid columns={2} gap={16}>
          <Card>
            <CardHeader>"/clock does not appear to be published"</CardHeader>
            <CardBody>
              <Text>
                Expected. This stack runs on wall time with no <Code>/clock</Code>. That check belonged to the old
                Gazebo setup. Use <Code>ros2 topic hz /scan</Code> and <Code>nav2_health.sh</Code> instead.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Next goal fails: "Transform data too old (map to odom)"</CardHeader>
            <CardBody>
              <Text>
                The Nav2/RViz transform buffers went deaf while /tf is still live. Seen after idle periods when DDS
                used shared memory. Prevent it: UDP-only profile (already in <Code>start_native.sh</Code> and{" "}
                <Code>~/.bashrc</Code>). Make sure RViz was started from a NEW terminal. Fix once it happens:
                rerun <Code>start_native.sh</Code> and restart RViz.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Goal rejected / action server not available</CardHeader>
            <CardBody>
              <Text>
                Nav2 is not active yet. Check <Code>ros2 lifecycle get /bt_navigator</Code>. If navigation nodes are
                stuck configuring, there is no initial pose: the global costmap logs 'Timed out waiting for transform
                from base_link to map'. Confirm the amcl block in the yaml (step 3.1).
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>"Failed to make progress" / robot spins at the start</CardHeader>
            <CardBody>
              <Text>
                The progress checker wants 0.5 m of movement in 10 s. A goal behind the robot, near a wall, or in
                inflated space can trip it, and then the recovery spin looks like circling. Pick a goal in open space
                first. Not yet root-caused; if it repeats on a clear goal, note the goal and look at /tmp/native/nav2.log.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>"Failed to create plan" / goal fails immediately</CardHeader>
            <CardBody>
              <Text>
                Goal is inside an inflated wall or unknown space, or the robot itself starts inside lethal cost. Pick a
                clearly free goal; check the Global Costmap display; clear costmaps from RViz if a stale obstacle
                remains.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Scan does not line up with the map / robot wanders</CardHeader>
            <CardBody>
              <Text>
                The initial pose is wrong. The fake robot starts at (-2.0, -0.5, yaw 0); the amcl block must match, or
                set the pose again with the CLI (step 3.1, Option A).
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Odd nodes or TF from "somewhere else"</CardHeader>
            <CardBody>
              <Text>
                Two containers on the same Docker network share DDS discovery. This stack uses{" "}
                <Code>ROS_LOCALHOST_ONLY=1 ROS_DOMAIN_ID=42</Code> to stay isolated. Make sure your terminal has the env
                block exported, and keep any other ROS container stopped.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>"New subscription on /particle_cloud (or scan) requesting incompatible QoS"</CardHeader>
            <CardBody>
              <Text>
                Harmless. In RViz open the display, Topic, and set Reliability Policy to Best Effort (or hide the
                display).
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Where are my logs?</CardHeader>
            <CardBody>
              <Text>
                Inside the container: <Code>/tmp/native/nav2.log</Code>, <Code>sim.log</Code>, <Code>fox.log</Code>,
                and <Code>/tmp/native/soak.log</Code> after a soak test. ROS's own logs are in{" "}
                <Code>/home/ubuntu/.ros/log</Code>. Copy anything you want to keep into{" "}
                <Code>/root/ros2_ws/session_logs/</Code> so it lands on your Mac.
              </Text>
            </CardBody>
          </Card>
        </Grid>
      </Stack>

      <Divider />
      <Row gap={8} align="center">
        <Pill>Scripts</Pill>
        <Text tone="tertiary" size="small">
          <Code>scripts/start_native.sh</Code>, <Code>scripts/nav2_health.sh</Code>,{" "}
          <Code>scripts/soak_native.sh</Code>, <Code>tools/fake_tb3_sim.py</Code>,{" "}
          <Code>config/fastdds_no_shm.xml</Code>, <Code>config/nav2_light.rviz</Code> — all under ros2_ws on your Mac,
          bind-mounted into the container. Legacy Gazebo scripts (<Code>start_stack.sh</Code>,{" "}
          <Code>clean_slate.sh</Code>, <Code>launch/tb3_world_headless.launch.py</Code>) remain in the repo for a future
          native-Linux Gazebo setup.
        </Text>
      </Row>
      <Text tone="tertiary" size="small">
        Continues from <Text as="span" weight="semibold">phase2-mapping-localization-plan</Text>. Next: Phase 4 —
        dynamic obstacles + recovery tuning.
      </Text>
    </Stack>
  );
}
