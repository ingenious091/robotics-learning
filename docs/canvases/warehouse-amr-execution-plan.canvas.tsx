import {
  H1,
  H2,
  H3,
  Text,
  Stack,
  Row,
  Grid,
  Card,
  CardHeader,
  CardBody,
  Table,
  Stat,
  Callout,
  Divider,
  Pill,
  TodoListCard,
  type TodoItem,
} from "cursor/canvas";

const overviewRows = [
  ["0", "Environment + ROS2 fundamentals", "10–15 hrs", "Your own pub/sub nodes talk; TurtleBot3 spawns in Gazebo"],
  ["1", "Manual control + sensing intuition", "6–10 hrs", "Drive via teleop, read scan/tf/odom correctly in RViz"],
  ["2", "Map once + AMCL localization", "8–12 hrs", "Robot localizes accurately on a saved map, fresh run"],
  ["3", "Nav2 autonomous navigation", "15–25 hrs", "Click a goal, robot plans + drives there, repeatably"],
  ["4", "Dynamic obstacles + recovery tuning", "8–12 hrs", "Reroutes around unmapped static + moving obstacles"],
  ["5", "Custom ROS2 application node", "8–12 hrs", "Autonomous patrol + on-demand redirect, zero RViz clicks"],
  ["6 (optional)", "Backend wrapper (FastAPI)", "6–10 hrs", "Trigger + monitor a nav job entirely over HTTP"],
];

function todos(items: string[], prefix: string): TodoItem[] {
  return items.map((content, i) => ({ id: `${prefix}-${i}`, content, status: "pending" as const }));
}

const phase0Skills = [
  ["ROS2 workspace model", "`src/`, `build/`, `install/`, `log/` directories; `colcon build`; sourcing `install/setup.bash` so the shell knows about your packages."],
  ["Nodes, topics, packages", "A node is one running process doing one job. Topics are pub/sub channels between nodes. A package (`ament_python`) bundles one or more nodes plus their config."],
  ["`rclpy` publisher/subscriber pattern", "The Python client library API for creating a node, publishing a message on a timer, and subscribing with a callback — the smallest unit of ROS2 code."],
  ["ROS2 CLI tools", "`ros2 topic list`, `ros2 topic echo <topic>`, `ros2 node list`, `rqt_graph` — how you inspect a running system without reading source code."],
  ["Gazebo + TurtleBot3 bring-up", "Installing `ros-humble-turtlebot3*` packages, setting the `TURTLEBOT3_MODEL` env var, and launching a stock simulated world — confirms your whole toolchain works before you write anything robot-specific."],
];

const phase1Skills = [
  ["`geometry_msgs/Twist`", "The message type behind velocity commands (`/cmd_vel`) — linear + angular velocity. Every controller you'll build eventually outputs this."],
  ["RViz2 displays", "Adding `LaserScan`, `RobotModel`, and `TF` displays, and picking the right \"Fixed Frame\" — the tool you'll live in for the rest of this project."],
  ["tf2 frame tree", "`map` → `odom` → `base_link` (→ sensor frames). Each frame is a coordinate system; tf2 tracks how they relate over time. `ros2 run tf2_tools view_frames` renders the live tree as a diagram."],
  ["`LaserScan` message", "Fields like `ranges`, `angle_min`, `angle_max`, `angle_increment` — how a lidar sweep becomes an array of distances."],
  ["Odometry drift (concept, observed firsthand)", "Wheel-odometry position estimates accumulate error over time — you'll literally watch this happen by driving in a loop and comparing where the robot ends up vs. where /odom says it is."],
];

const phase2Skills = [
  ["Occupancy grid maps", "A map is a 2D grid where each cell is free / occupied / unknown, saved as a `.pgm` image + `.yaml` metadata file (resolution, origin)."],
  ["`slam_toolbox` (online async mode)", "Used once, as a tool, to build the map — you are not studying SLAM internals in this project, just producing a map file to navigate on afterward."],
  ["`nav2_map_server` / `map_saver_cli`", "The command that turns a live SLAM session into a saved map file you can reload in future runs."],
  ["AMCL (Adaptive Monte Carlo Localization)", "A particle filter that maintains many hypotheses of the robot's pose and narrows them down using sensor data against the known map. You'll use it, and understand its inputs/outputs, without deriving the filter math."],
  ["Initial pose ( \"2D Pose Estimate\" in RViz)", "Why AMCL needs a rough starting guess, and what happens to the particle cloud if you skip it (it stays spread out / can converge on the wrong location)."],
  ["ROS2 lifecycle nodes (concept only)", "Nav2's nodes go through states (unconfigured → inactive → active) managed by a lifecycle manager — enough to understand startup order in launch output, not to author lifecycle nodes yourself."],
];

const phase3Skills = [
  ["Nav2 architecture", "`bt_navigator` (orchestrates via a behavior tree) → `planner_server` (global path) → `controller_server` (local trajectory + motor commands) → `costmap_2d` (global + local occupancy-with-cost grids)."],
  ["Global vs. local costmap", "Global costmap = static map + inflation (a permanent \"don't get close to walls\" buffer). Local costmap = a small window around the robot, rebuilt live from current sensor data — this is what lets it react to things not on the map."],
  ["Global planner plugins", "`NavfnPlanner` (Dijkstra-based) or `SmacPlanner` (A*-based, smoother) — this is the part that maps directly onto path-planning algorithms you already know from DSA, just running on a grid."],
  ["Local planner/controller plugins", "`DWB` (Dynamic Window Approach) or `RegulatedPurePursuit` — converts the global path into real-time velocity commands while respecting the robot's actual speed/turning limits. This is the genuinely new algorithmic concept in this phase."],
  ["`nav2_params.yaml`", "The single config file where costmap resolution, robot footprint/radius, inflation radius, and planner/controller tolerances all live — you'll read and tune this file repeatedly."],
  ["`NavigateToPose` action", "A long-running, cancellable, feedback-reporting goal (\"go to this pose\") — sent via RViz's \"Nav2 Goal\" tool or the CLI (`ros2 action send_goal`), and the concrete example of the \"actions\" concept from Phase 0."],
  ["Default behavior tree (read-only)", "Skimming the stock Nav2 BT XML to see how it sequences planning, control, and recovery fallbacks — you're reading it for orientation, not authoring one yet."],
];

const phase4Skills = [
  ["Adding obstacles to a Gazebo world", "Editing the world file or spawning a model at runtime (`ros2 run gazebo_ros spawn_entity.py`) to introduce something your saved map doesn't know about."],
  ["Obstacle layer + inflation tuning", "How live lidar hits mark new cells \"occupied\" in the local costmap, and how `inflation_radius` / `cost_scaling_factor` control how much buffer space the planner keeps around anything it sees."],
  ["Recovery behaviors", "What triggers a `spin`, `backup`, `wait`, or costmap-clear when the robot gets stuck or fails to find a plan — configured in the same behavior tree you skimmed in Phase 3, now actually exercised."],
  ["Robot footprint vs. inflation radius interaction", "Why a footprint that's too small (or an inflation radius that's too aggressive) causes near-misses or an overly timid robot that refuses to pass through tight gaps."],
  ["Dynamic (moving) obstacles", "The difference between a static unmapped obstacle and one that moves while the robot is already mid-plan — this is what actually exercises the local re-planning loop, not just the global one."],
];

const phase5Skills = [
  ["`rclpy` action client pattern", "Calling `NavigateToPose` from your own node instead of RViz — sending a goal, handling feedback callbacks (distance remaining), and handling the final result (succeeded/aborted/canceled)."],
  ["Simple sequencing / state logic", "A hard-coded list of named waypoints (`{\"shelf_a\": (x,y,yaw), ...}`) that your node cycles through — plain Python logic, the part of this project closest to your existing skillset."],
  ["Custom `.srv` definition", "Defining your own service message (e.g. a location name in, success/failure out) so an external caller can redirect the robot on demand instead of just watching it patrol on a fixed loop."],
  ["Python launch files", "Writing a launch file that brings up your custom node alongside the full Nav2 stack in one command, instead of juggling multiple terminals."],
  ["Graceful failure handling", "What your node does when a goal is aborted (e.g. blocked path) — log it and retry, or skip to the next waypoint — the first bit of \"production-shaped\" robustness thinking in the project."],
];

const phase6Skills = [
  ["Bridging a non-ROS process into ROS2", "Running an `rclpy` node inside a background thread of your FastAPI process (simplest, single-machine approach) vs. the alternative of `rosbridge_suite`'s websocket/JSON bridge for cross-language or cross-machine setups."],
  ["Mixing FastAPI's event loop with `rclpy.spin`", "The two run on different loops — you need a background thread executing `rclpy.spin()` and thread-safe hand-off of requests/results into FastAPI's async handlers."],
  ["Minimal job API design", "`POST /jobs {location}` to trigger a navigation goal, `GET /jobs/{id}` to poll status — the smallest possible version of the \"fleet manager\" pattern Botsync/Virya-style roles actually build."],
];

export default function WarehouseAmrExecutionPlan() {
  return (
    <Stack gap={24} style={{ paddingBottom: 40 }}>
      <Stack gap={8}>
        <H1>Warehouse AMR — Execution Plan</H1>
        <Text tone="secondary">
          Detailed, phase-by-phase build plan for the anchor project you chose: a simulated robot that navigates a
          warehouse-like map autonomously, with live obstacle avoidance. Each phase lists exactly what to learn, the
          concrete steps to execute, and a checkpoint that defines "done" — no dates, just dependencies and order.
        </Text>
      </Stack>

      <Grid columns={4} gap={16}>
        <Stat value="55–85 hrs" label="Core project (Phases 0–5)" tone="info" />
        <Stat value="65–95 hrs" label="Including optional Phase 6" />
        <Stat value="6" label="Sequential phases (+1 optional)" />
        <Stat value="4–6 wks" label="At ~15–16 focused hrs/week" />
      </Grid>

      <Stack gap={12}>
        <H2>Phase overview</H2>
        <Table
          headers={["Phase", "Focus", "Est. hours", "Checkpoint (short)"]}
          rows={overviewRows}
          columnAlign={["left", "left", "right", "left"]}
        />
      </Stack>

      <Divider />

      {/* PHASE 0 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 0 — Environment + ROS2 fundamentals</Text>
            <Pill tone="info">10–15 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: isolate the environment/tooling pain in a trivial context before it gets tangled up with robot
              complexity. By the end, ROS2 is installed, you've written your own working nodes, and Gazebo can spawn
              a stock simulated robot.
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase0Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Set up Ubuntu 22.04 (native, dual-boot, VM, or WSL2 — note WSL2 has extra GUI/GPU rendering caveats for Gazebo)",
                  "Install ROS2 Humble via apt; source /opt/ros/humble/setup.bash in your shell profile",
                  "Install colcon; create a ~/ros2_ws/src workspace",
                  "ros2 pkg create --build-type ament_python a minimal package; write a talker node and a listener node with rclpy",
                  "colcon build, source install/setup.bash, run both nodes in separate terminals, confirm messages flow",
                  "Explore the running system with ros2 topic list, ros2 topic echo, and rqt_graph",
                  "Install Gazebo + the turtlebot3 packages (ros-humble-turtlebot3*)",
                  "Export TURTLEBOT3_MODEL (e.g. waffle) and launch the stock empty-world simulation",
                  "Confirm /scan, /odom, and /cmd_vel topics are publishing from the spawned robot",
                ],
                "p0"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              Your own talker/listener nodes exchange messages visibly via `ros2 topic echo`, and TurtleBot3 spawns
              cleanly in an empty Gazebo world with `/scan`, `/odom`, `/cmd_vel` all live.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 1 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 1 — Manual control + sensing intuition</Text>
            <Pill tone="info">6–10 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: build a correct mental model of what the robot "sees" and how it's positioned, before any
              autonomy is involved. No navigation logic yet — this is pure observation and driving.
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase1Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Launch a world with obstacles (e.g. the stock turtlebot3_world) instead of an empty one",
                  "Run teleop_twist_keyboard and drive the robot around manually",
                  "Open RViz2; add LaserScan, RobotModel, and TF displays; set the correct Fixed Frame",
                  "Run tf2_tools view_frames (or tf2_echo base_link odom) and inspect the generated frame-tree diagram",
                  "Drive in a loop back to the starting point; compare simulated ground-truth position vs. what /odom reports",
                  "Write a short note in your own words: what /scan represents, what each visible tf frame means, why odometry alone drifts",
                ],
                "p1"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              You can drive around a world with obstacles using teleop, see a correctly-rendered lidar scan + robot
              model in RViz, and explain out loud what `map`, `odom`, and `base_link` each represent — and why
              odometry alone isn't trustworthy over time.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 2 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 2 — Map once + AMCL localization</Text>
            <Pill tone="info">8–12 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: get a working map and a working localizer, treating both as tools you use rather than things you
              study deeply (that depth is deliberately deferred to a future SLAM-focused project).
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase2Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Launch slam_toolbox in online_async mode while teleop-driving the robot around the whole world",
                  "Save the resulting map with nav2_map_server's map_saver_cli (produces a .pgm + .yaml pair)",
                  "Kill SLAM; restart the simulation fresh so the robot is back at spawn with no map in memory",
                  "Launch the localization stack (nav2_bringup localization_launch.py) pointed at your saved map",
                  "Use RViz's \"2D Pose Estimate\" tool to give AMCL a rough initial pose matching the robot's real start",
                  "Drive around with teleop; watch the AMCL particle cloud converge and the pose estimate stay locked to the true position",
                  "Deliberately skip the initial pose step once, to see how the particle cloud behaves without it, then fix it",
                  "Write a short note: what the particle filter is doing conceptually, and why the initial pose matters",
                ],
                "p2"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              On a fresh simulation run (no live SLAM), AMCL correctly localizes the robot on your saved map — the
              particle cloud converges tightly and the pose estimate stays accurate through a full driving loop.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 3 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 3 — Nav2 autonomous navigation (core phase)</Text>
            <Pill tone="success">15–25 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: the actual center of this project — go from "I know where I am" to "I can autonomously get
              somewhere else." Most of your total learning hours land here.
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase3Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Launch full nav2_bringup with your saved map and use_sim_time:=true",
                  "In RViz, confirm both costmap layers render (global = static map + inflation; local = live-sensor window)",
                  "Use RViz's \"Nav2 Goal\" tool to send a single goal; watch the global plan appear and the robot execute it",
                  "Check the robot footprint/radius param against TurtleBot3's actual size and correct it if it's a stock mismatch",
                  "Swap the global planner plugin (try SmacPlanner vs. the default NavfnPlanner) and compare path smoothness",
                  "Send a goal via the CLI (ros2 action send_goal .../NavigateToPose) and watch the raw action feedback in the terminal",
                  "Skim the default Nav2 behavior-tree XML to see how planning, control, and recovery fallbacks are sequenced",
                  "Repeat successful navigation to at least 3 different goal poses across the map",
                  "Write a short note: costmap layers and why they're separate, and what the global vs. local planner is each responsible for",
                ],
                "p3"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              Clicking a goal pose in RViz (or sending one via CLI) makes the robot autonomously plan and drive
              there, stopping accurately, repeatably, for at least 3 different locations on the map.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 4 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 4 — Dynamic obstacles + recovery tuning</Text>
            <Pill tone="info">8–12 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: make the robot deal with a world that doesn't match its map — the specific skill Tier 2 companies
              spend the most real engineering time on day-to-day (tuning, not new algorithms).
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase4Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Add a static box obstacle to the world at a spot your saved map doesn't know about, blocking part of a corridor",
                  "Send a goal that requires passing near/through that obstacle; observe the local costmap marking it and the local planner deviating from the global plan",
                  "Fully block a corridor with an obstacle and observe Nav2's recovery behaviors trigger (clear costmap, spin, alternate route, or failure)",
                  "Tune inflation_radius and cost_scaling_factor; observe how conservative vs. aggressive the avoidance becomes",
                  "Introduce a moving obstacle (a Gazebo actor, or a second teleoperated model) crossing the robot's path mid-navigation",
                  "Deliberately misconfigure the footprint (too small) once to induce a near-miss, then correct it — learn the failure mode on purpose",
                ],
                "p4"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              The robot reroutes around at least one unmapped static obstacle and one moving obstacle without manual
              intervention — and you can name the specific parameter you changed and why it fixed a given failure.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 5 */}
      <Card size="lg">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 5 — Custom ROS2 application node</Text>
            <Pill tone="info">8–12 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text>
              Goal: stop clicking goals in RViz and write real application code on top of the framework — the first
              phase where you're building, not just configuring, and the closest to your existing skillset.
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase5Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              defaultExpanded
              todos={todos(
                [
                  "Create a new package (e.g. warehouse_patrol) with an action-client node",
                  "Hard-code a dict of named waypoints mapped to (x, y, yaw) matching real locations on your map",
                  "Implement the node to cycle through waypoints, sending NavigateToPose goals sequentially and logging feedback + result",
                  "Launch the full stack (sim + localization + Nav2 + your node) and confirm it patrols end-to-end with zero RViz clicking",
                  "Define a custom .srv (e.g. GoToLocation) so you can call a service to interrupt the patrol and redirect it to a named location",
                  "Handle at least one graceful failure case (goal aborted → log + retry once, or skip to next waypoint)",
                  "Write a Python launch file that brings up your node alongside Nav2 in a single command",
                ],
                "p5"
              )}
            />

            <Callout tone="success" title="Checkpoint">
              One launch command, zero manual RViz interaction: the robot autonomously visits a sequence of named
              locations, and you can interrupt it via a service call to redirect it to a specific location on demand.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      {/* PHASE 6 */}
      <Card size="lg" variant="borderless">
        <CardHeader>
          <Row justify="space-between" align="center">
            <Text weight="semibold">Phase 6 (optional) — Backend wrapper</Text>
            <Pill>6–10 hrs</Pill>
          </Row>
        </CardHeader>
        <CardBody>
          <Stack gap={16}>
            <Text tone="secondary">
              Not required for the core learning goal, but a natural, low-cost extension that plays directly to your
              backend strengths and mirrors the "fleet manager" shape of the Botsync/Virya/Alphadroid-style Tier 1
              roles.
            </Text>

            <H3>Skills &amp; concepts</H3>
            <Table headers={["Concept", "What it means / why it matters"]} rows={phase6Skills} />

            <H3>Execution steps</H3>
            <TodoListCard
              todos={todos(
                [
                  "Decide the bridging approach: embed an rclpy node in a background thread inside your FastAPI process (simplest for a single machine)",
                  "Build a POST endpoint that takes a location name and triggers your Phase 5 node's service/action call",
                  "Add a GET endpoint that polls job status from an in-memory dict updated by the ROS2 callbacks",
                  "Test end-to-end with curl/Postman: hit the endpoint, confirm the robot moves in sim, watch status update as it completes",
                ],
                "p6"
              )}
            />

            <Callout tone="neutral" title="Checkpoint">
              You can trigger and monitor a robot navigation job entirely through HTTP calls — no ROS2 CLI or RViz
              involved.
            </Callout>
          </Stack>
        </CardBody>
      </Card>

      <Divider />
      <Text tone="tertiary" size="small">
        Hours are focused-work estimates, not wall-clock — see the earlier hours discussion for why Phases 0 and 3
        carry the widest uncertainty. Concept explanations here are execution-oriented; for deeper conceptual
        grounding (SLAM math, Kalman filters, why each sensor behaves the way it does) see the earlier{" "}
        <Text as="span" weight="semibold">tier2-mobile-robotics-prerequisites</Text> canvas.
      </Text>
    </Stack>
  );
}
