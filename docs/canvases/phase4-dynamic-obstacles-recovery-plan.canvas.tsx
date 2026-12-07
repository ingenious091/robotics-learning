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

const optionRows = [
  [
    "A. Gazebo Classic, x86 image under emulation",
    "Tried first",
    "Failed: gzserver 440-650% CPU, Nav2 TF buffers froze, RViz hung. This is the setup you abandoned.",
  ],
  [
    "B. fake_tb3_sim only (Phase 3 as it stands)",
    "Works, but not enough",
    "Light and stable, but the world is frozen to the saved map. There is nothing to add, so Phase 4 cannot even start.",
  ],
  [
    "C. fake_tb3_sim_dyn: Phase 3 sim + a runtime obstacle layer",
    "CHOSEN",
    "Same topics, same TF, same wall clock. Adds static and moving obstacles the map does not know. Built and smoke-tested for this phase.",
  ],
  [
    "D. Gazebo Fortress (ros-gz) natively on arm64",
    "Not verified, optional spike",
    "The apt package ros-humble-ros-gz-sim has an arm64 candidate in your container. Not installed or run. Its lidar needs a rendering engine, so with no GPU in Docker it would fall back to software GL, which is the cost you are avoiding. Only worth a time-boxed look after Phase 4 is done.",
  ],
  [
    "E. Stage / Flatland (2D simulators)",
    "Not available",
    "ros-humble-stage-ros2 has no apt candidate in your container. Would mean building from source; rejected as a distraction.",
  ],
];

const newPartsRows = [
  ["tools/fake_tb3_sim_dyn.py", "Subclass of the Phase 3 sim (the Phase 3 file is untouched). Merges the saved-map grid with a small obstacle grid for the lidar ray-cast and the collision test. map_server and AMCL still load the original map, so the obstacles are unknown to Nav2 until the lidar sees them."],
  ["tools/sim_ctl.py", "Command line to add, remove and clear obstacles while Nav2 is running, and to print ground-truth stats."],
  ["scenarios/*.yaml (s0 to s6)", "Seven reproducible test cases: obstacles, a goal, an optional timed event (an obstacle that appears mid-route)."],
  ["tools/scenario_runner.py + scripts/run_scenarios.sh", "Runs scenarios against Nav2 and writes one CSV row per run: status, time, recoveries, contacts, minimum clearance, final error. Same idea as your controller_benchmark.py."],
  ["scripts/start_phase4.sh", "start_native.sh plus the dynamic sim. Optional env overrides for PARAMS, SCENARIO, LOG_DIR, ROS_DOMAIN_ID."],
  ["/sim/stats, /sim/obstacles", "Ground-truth pose, contact count and minimum clearance (JSON, 2 Hz). MarkerArray in frame map so Foxglove can draw the obstacles."],
];

const giveUpRows = [
  ["Obstacle shapes", "Circle or axis-aligned box, infinitely tall", "Any mesh, actors, physics bodies"],
  ["Moving obstacles", "Follow a fixed polyline at constant speed. They ignore the robot", "Actors or teleoperated models; can react"],
  ["Contact", "Robot is blocked; counted as a contact if its 0.18 m circle is within 5 cm of an obstacle", "Real collision, push, friction, wheel slip"],
  ["Lidar", "Ideal ray-cast on a 5 cm grid, edges quantised to about 2.5 cm, small Gaussian noise", "Sensor plugin, still ideal"],
  ["Cost on your Mac", "Negligible (about 20 Hz of a few 112x103 masks)", "Unusable under emulation"],
  ["Good for", "Everything Phase 4 asks: costmap marking, replanning, recoveries, inflation and footprint tuning, BT edits", "Plus sim-to-real physics work"],
];

const sessionRows = [
  ["Mac terminal (once per session)", "`docker start ros2_arm`  then  `docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh`", "Prints `phase4 stack ready`. It first kills any running start_native.sh stack, so never run both."],
  ["Open the desktop", "http://localhost:6081, then open a **new** terminal in it", "New terminals inherit the DDS settings from ~/.bashrc."],
  ["Health check", "`/root/ros2_ws/scripts/nav2_health.sh`", "RESULT: OK before any experiment."],
  ["Foxglove (viewer)", "Mac app, connect to `ws://localhost:8766`, add a 3D panel", "Show /sim/obstacles to see where the unmapped obstacles really are. RViz in VNC stays optional."],
  ["Run scenarios", "`/root/ros2_ws/scripts/run_scenarios.sh --tag NAME s1_box_in_gap`", "CSV lands in ros2_ws/logs/phase4/NAME.csv on your Mac."],
  ["After editing nav2_params.yaml", "Rerun start_phase4.sh", "Params are read only at startup."],
];

const skillsRows = [
  ["Marking and clearing", "A lidar hit marks a costmap cell occupied. A ray passing through a cell clears it. A moving obstacle leaves a trail only if clearing is too slow or out of range. The ObstacleLayer params that matter: observation_sources, raytrace_max_range, obstacle_max_range, marking, clearing."],
  ["Who sees what", "Both costmaps have a scan source in your params. The local one is a 3 m window, so it only reacts to things within 1.5 m of the robot even though the lidar reaches 3.5 m. The global one sees up to obstacle_max_range 2.5 m, so a pop-up obstacle triggers a global replan once it is in range."],
  ["Inflation", "Cost decays with distance from an obstacle, roughly exp(-cost_scaling_factor x (distance - inscribed radius)). Raising cost_scaling_factor makes the robot bolder (cost falls faster). Raising inflation_radius widens the zone that is penalised. Too wide and the robot refuses gaps it could pass."],
  ["Footprint vs. reality", "robot_radius is what Nav2 thinks the body is. The sim body is a 0.18 m circle. Smaller than reality means Nav2 attempts gaps the robot cannot fit. You will cause this on purpose in step 4.6 and see a contact count."],
  ["DWB obstacle critic", "BaseObstacle.scale is 0.02 in your params (stock TB3 value). It is low, so the robot lets inflation do most of the avoiding. In the smoke test the robot passed the box with 0.06 m to spare. Raise it and see the gap and the timing change."],
  ["Voxel vs. Obstacle layer", "Your local costmap uses VoxelLayer with publish_voxel_map True. With a 2D lidar that is extra work for no benefit. ObstacleLayer gives the same 2D marking for less CPU, which matters on your budget."],
  ["Recovery behaviors", "From Phase 3: RecoveryNode (6 retries) wraps replan + follow. On failure a RoundRobin runs clear costmaps, spin, wait, backup. Phase 4 is where you read them in live logs and then edit the tree."],
  ["Failure vs. progress", "progress_checker (0.5 m in 10 s) and controller failure_tolerance decide when following counts as failed. Together with BT retries they set how long the robot struggles before it gives up."],
  ["Measure, do not eyeball", "Each experiment changes ONE parameter and reruns the same scenarios with a tag. Compare status, time, recoveries, contacts and min_clearance across tags."],
];

const smokeRows = [
  ["s0_baseline", "Empty arena", "SUCCEEDED", "14.0 s", "0", "0", "n/a"],
  ["s1_box_in_gap", "Unmapped box wedged in a pillar gap", "SUCCEEDED", "26.5 s", "0", "0", "0.06 m"],
  ["s2_popup_box", "Box appears 4 s after the goal", "SUCCEEDED", "25.4 s", "1", "0", "0.07 m"],
  ["s3_wall_block", "Wall across the arena (no path)", "ABORTED", "23.2 s", "16", "0", "0.41 m"],
  ["s4_walker_cross", "Walker crosses the route", "SUCCEEDED", "18.8 s", "0", "0", "0.12 m"],
  ["s5_walker_head_on", "Walker paces along the lane", "SUCCEEDED", "27.3 s", "0", "0", "large"],
  ["s6_tight_gap, radius 0.22", "Narrow gap, correct footprint", "SUCCEEDED", "30.0 s", "4", "0", "0.12 m"],
  ["s6_tight_gap, radius 0.10", "Narrow gap, footprint too small", "TIMEOUT (stuck)", "90 s", "8", "1", "touching"],
];

const overviewRows = [
  ["4.0", "Start the Phase 4 stack, freeze a baseline", "45 min", "start_phase4.sh ready; baseline CSV for s0, s1, s2, s4; params backed up"],
  ["4.1", "Static unmapped obstacle (s1)", "60 min", "You can show where the box is in /sim/obstacles and in each costmap, and explain the replan"],
  ["4.2", "Obstacle that appears mid-route (s2 + live)", "45 min", "Local costmap marks it, plan changes while driving; you know which node reacted first"],
  ["4.3", "Fully blocked path (s3): recoveries and abort", "60 min", "You match each log line to a BT branch and explain the recovery count"],
  ["4.4", "Costmap and obstacle-critic tuning", "120 min", "Table of 4 to 6 one-change experiments with a verdict on each"],
  ["4.5", "Moving obstacles (s4, s5)", "90 min", "Robot passes a walker without contact; you can say what limited it"],
  ["4.6", "Footprint too small, on purpose (s6)", "45 min", "You reproduce the contact, then fix it and explain why"],
  ["4.7", "Edit the behavior tree", "90 min", "One BT change with a measured effect on s2 and s3"],
  ["4.8", "Resource budget and soak", "45 min", "CPU numbers noted; 10 runs with a walker, no freeze, no drift"],
  ["4.9", "Final matrix + write-up", "60 min", "Before/after table, the parameter-to-failure list, PROJECT.md updated"],
];

const costmapSnippet = `# Step 4.4: cheaper, wider local costmap (edit config/nav2_params.yaml)
local_costmap:
  local_costmap:
    ros__parameters:
      width: 4            # was 3: react to things up to 2 m away
      height: 4
      plugins: ["obstacle_layer", "inflation_layer"]   # was voxel_layer
      obstacle_layer:
        plugin: "nav2_costmap_2d::ObstacleLayer"
        enabled: True
        observation_sources: scan
        scan:
          topic: /scan
          data_type: "LaserScan"
          marking: True
          clearing: True
          max_obstacle_height: 2.0
          raytrace_max_range: 3.0
          obstacle_max_range: 2.5
      inflation_layer:
        plugin: "nav2_costmap_2d::InflationLayer"
        cost_scaling_factor: 3.0   # experiment: 2.0 / 5.0 (one at a time)
        inflation_radius: 0.55     # experiment: 0.40 / 0.80 (one at a time)

# DWB obstacle critic, controller_server -> FollowPath (experiment: 0.02 -> 0.1 -> 0.3)
      BaseObstacle.scale: 0.1`;

const btSnippet = `# Step 4.7: copy the default tree into your repo and point Nav2 at it
mkdir -p /root/ros2_ws/config/bt
cp /opt/ros/humble/share/nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml \\
   /root/ros2_ws/config/bt/nav_p4.xml

# In nav_p4.xml change one thing per experiment, for example:
#   <RecoveryNode number_of_retries="6" name="NavigateRecovery">   ->  number_of_retries="2"
#   <Wait wait_duration="5"/>                                       ->  wait_duration="2"

# config/nav2_params.yaml, bt_navigator -> ros__parameters:
    default_nav_to_pose_bt_xml: /root/ros2_ws/config/bt/nav_p4.xml

# Other trees that ship with Humble (read them, then try one):
ls /opt/ros/humble/share/nav2_bt_navigator/behavior_trees/
#   navigate_w_replanning_only_if_path_becomes_invalid.xml
#   navigate_to_pose_w_replanning_goal_patience_and_recovery.xml`;

const cheatSheet = `# Revision: docs/phase4-dynamic-obstacles-simulation-reference.md (two maps, /sim/obstacle_cmd, CSV columns)
# all inside ros2_arm as ubuntu (a new desktop terminal already has the env)
T=/root/ros2_ws/tools

python3 $T/sim_ctl.py box    crate -1.05 -0.5 --w 0.4 --h 0.4      # static unmapped box
python3 $T/sim_ctl.py circle post   0.5  0.5 --r 0.15              # static unmapped cylinder
python3 $T/sim_ctl.py walker ped --path -0.55,-1.5 -0.55,1.5 --speed 0.2   # moving obstacle
python3 $T/sim_ctl.py remove crate
python3 $T/sim_ctl.py clear
python3 $T/sim_ctl.py reset-stats
python3 $T/sim_ctl.py stats        # {"x":..,"y":..,"contacts":0,"min_clearance_m":0.12,"obstacles":1}

# one goal by hand (same as Phase 3)
ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose \\
  "{pose: {header: {frame_id: map}, pose: {position: {x: 1.6, y: -0.5}, orientation: {w: 1.0}}}}" --feedback

# measured runs
/root/ros2_ws/scripts/run_scenarios.sh --tag baseline s0_baseline s1_box_in_gap s2_popup_box s4_walker_cross
/root/ros2_ws/scripts/run_scenarios.sh --tag infl5 --note "cost_scaling 5.0" s1_box_in_gap s4_walker_cross --repeat 3
/root/ros2_ws/scripts/run_scenarios.sh --compare baseline infl5`;

export default function Phase4DynamicObstaclesRecoveryPlan() {
  return (
    <Stack gap={24} style={{ paddingBottom: 40 }}>
      <Stack gap={8}>
        <H1>Phase 4 — Dynamic Obstacles + Recovery Tuning</H1>
        <Text tone="secondary">
          Goal: make the robot cope with a world that does not match its map, and be able to say which parameter you
          changed and why it fixed which failure. This is the tuning work Tier 2 mobile-robotics teams do day to day.
          Everything runs in <Text as="span" weight="semibold">ros2_arm</Text> (native arm64) on the same real Nav2 and
          the same <Code>nav2_params.yaml</Code> as Phase 3. The only new piece is a simulator that can hold obstacles
          the saved map does not contain.
        </Text>
      </Stack>

      <Callout tone="info" title="The constraint, and what it decides">
        Phase 3 worked because the fake simulator is cheap, but it can only show the saved map. Phase 4 needs obstacles
        that appear, block and move, and Gazebo is the thing that overloaded your machine. So the setup keeps the cheap
        simulator and teaches it to hold runtime obstacles. Nothing about Nav2 changes, so your notes should read:{" "}
        <Text as="span" weight="semibold">real Nav2, simplified simulated robot, simulated unmapped obstacles</Text>.
      </Callout>

      <Grid columns={4} gap={16}>
        <Stat value="10" label="Steps in this phase" />
        <Stat value="9–12 hrs" label="Focused time (plan range 8–12 in the execution plan)" tone="info" />
        <Stat value="7" label="Ready-made scenarios (s0 to s6)" />
        <Stat value="1 cmd" label="To start everything (start_phase4.sh)" tone="success" />
      </Grid>

      <Stack gap={12}>
        <H2>Setup options considered</H2>
        <Table headers={["Option", "Verdict", "Why"]} rows={optionRows} />
        <Text tone="secondary" size="small">
          Resource evidence from testing the new setup: two complete stacks (your Phase 3 stack plus a Phase 4 stack on
          a separate DDS domain) ran side by side with a load average of about 1.8 on the container's 10 cores and
          16 GB. That is a spot reading from <Code>uptime</Code>, not a benchmark.
        </Text>
      </Stack>

      <Stack gap={12}>
        <H2>What was added to the repo</H2>
        <Table headers={["Piece", "What it does"]} rows={newPartsRows} />
      </Stack>

      <Stack gap={12}>
        <H2>What you give up compared with Gazebo</H2>
        <Table headers={["", "fake_tb3_sim_dyn (now)", "Gazebo"]} rows={giveUpRows} />
        <Text tone="secondary" size="small">
          Nav2 only sees <Code>/scan</Code>, <Code>/odom</Code>, TF and <Code>/cmd_vel</Code>, so for costmap, planner,
          controller and recovery tuning the missing physics does not matter. It would matter for dynamics (slip,
          pushing an object, real wheel control), which are outside this phase.
        </Text>
      </Stack>

      <Stack gap={12}>
        <H2>Reference: smoke-test results with your default params</H2>
        <Table
          headers={["Scenario", "What it is", "Status", "Time", "Recoveries", "Contacts", "Min gap"]}
          rows={smokeRows}
          columnAlign={["left", "left", "left", "right", "right", "right", "right"]}
        />
        <Text tone="secondary" size="small">
          One run each, Smac2D + DWB, as in your current <Code>nav2_params.yaml</Code>. Timing and gaps will vary
          between runs, so use this only to see roughly what normal looks like. The footprint pair is the clearest
          result: the same scenario succeeds with robot_radius 0.22 and gets stuck touching the box with 0.10.
        </Text>
      </Stack>

      <Stack gap={12}>
        <H2>The startup routine for every session</H2>
        <Table headers={["Where", "Command", "Wait for / expect"]} rows={sessionRows} />
        <Callout tone="warning" title="One stack at a time">
          <Code>start_native.sh</Code> and <Code>start_phase4.sh</Code> kill the same process names, so starting one
          stops the other. Use start_phase4.sh for all of Phase 4. If you ever want both side by side for a test, set{" "}
          <Code>KILL_STALE=0 FOXGLOVE=0 ROS_DOMAIN_ID=43 LOG_DIR=/tmp/p4test</Code> on the second one and use the same
          domain id for every command you run against it.
        </Callout>
      </Stack>

      <Stack gap={12}>
        <H2>Command cheat sheet</H2>
        <Cmd>{cheatSheet}</Cmd>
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
        <H2>Step 4.0 — Start the Phase 4 stack, freeze a baseline</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "On the Mac: cp ros2_ws/config/nav2_params.yaml ros2_ws/config/nav2_params.p3_final.yaml. This is your rollback point for every tuning experiment",
              "docker start ros2_arm, then docker exec -u ubuntu ros2_arm /root/ros2_ws/scripts/start_phase4.sh. Expect 'phase4 stack ready'",
              "In a new 6081 terminal run python3 /root/ros2_ws/tools/sim_ctl.py stats. A JSON line with x, y, contacts, obstacles 0 proves the sim and your env agree",
              "Run /root/ros2_ws/scripts/nav2_health.sh, expect RESULT: OK",
              "Connect Foxglove to ws://localhost:8766 and add a 3D panel. Turn on /sim/obstacles, the costmaps and /plan",
              "Baseline: run_scenarios.sh --tag baseline s0_baseline s1_box_in_gap s2_popup_box s4_walker_cross --repeat 3 (about 10 min). This CSV is what every later change is compared against",
              "Open the CSV in ros2_ws/logs/phase4/baseline.csv on the Mac and read the columns. Note the spread between repeats before you change anything",
            ],
            "s40"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.0">
          sim_ctl stats answers, nav2_health says OK, and baseline.csv exists with three repeats per scenario.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.1 — Static unmapped obstacle (s1)</H2>
        <Text tone="secondary" size="small">
          Why: the saved map says the gap between two pillars is free. The box is not on the map, so only live lidar
          data can tell Nav2.
        </Text>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Read scenarios/s1_box_in_gap.yaml. Note where the box is, why the gap cannot be passed, and the goal",
              "Set the scene by hand: python3 sim_ctl.py box crate -1.05 -0.5 --w 0.4 --h 0.4, wait 3 s, then send the goal (cheat sheet). Watch /plan: it should route around through another gap",
              "Look at the Global Costmap and Local Costmap in Foxglove with the box visible from /sim/obstacles. Write down which layer shows it, and in which frame",
              "Remove the box mid-drive (sim_ctl.py remove crate). Does the plan change back? How long does it take, and which setting governs that (hint: BT replans at 1 Hz, costmap clearing needs rays through the cells)",
              "Run the scenario with --tag s1_manual --repeat 3 and compare min_clearance_m with baseline s0. Note how close the robot passes the box",
            ],
            "s41"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.1">
          You can explain, without notes, how an object that is not in the map ends up in the planner's path cost, and
          what the min_clearance number says about your current tuning.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.2 — Obstacle that appears mid-route (s2)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Run s2_popup_box once and watch the order of events: box appears, local costmap marks it, global costmap marks it, a new /plan appears, the robot bends around it",
              "In /tmp/native/nav2.log find the line for the new path and any recovery that fired (the smoke run had 1 recovery, find out which)",
              "Do it by hand with a closer drop: send the goal, then at about 3 s add a box 1 m ahead on the route. What changes when the object is that close?",
              "Try a drop right in front of the robot (0.4 m). Does it stop, back up or touch it? Record contacts and min_clearance_m",
              "Write 3 sentences: which costmap saw it first, what the controller did, and what the planner did",
            ],
            "s42"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.2">
          You know the order local costmap, controller, planner, BT, and can say what happens when the obstacle arrives
          too close for any of them to react.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.3 — Fully blocked path: recoveries and abort (s3)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Run s3_wall_block with the log open: tail -f /tmp/native/nav2.log in a second terminal",
              "Mark each of these in the log: planner failure, costmap clear, spin, wait, backup, final 'Goal failed'. Tie each to a branch of the BT you read in step 3.8",
              "The smoke run aborted after about 23 s and the feedback reported 16 to 22 recoveries, which is far more than the 6 retries in the XML. Work out why (hint: the inner RecoveryNodes and what number_of_recoveries counts)",
              "Open the Global Costmap during the run. Why is the goal unreachable, and what would change if allow_unknown or tolerance in the planner were different?",
              "Remove the wall during a run (sim_ctl.py remove wall). Does the robot resume and succeed? That shows the recovery loop really retries",
            ],
            "s43"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.3">
          You can explain how Nav2 decides a goal is impossible, in what order it tries to save it, and roughly how long
          it takes with the default tree.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.4 — Costmap and obstacle-critic tuning</H2>
        <Text tone="secondary" size="small">
          Rule: one change per experiment, then rerun the same scenarios with a new tag. Copy the file back from
          nav2_params.p3_final.yaml between experiments so changes do not pile up.
        </Text>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Experiment A, inflation: cost_scaling_factor 3.0 to 5.0 (bolder) and then to 2.0 (more timid). Run s1_box_in_gap and s4_walker_cross, 3 repeats each. Record time and min_clearance_m per tag",
              "Experiment B, inflation radius: 0.55 to 0.40 and to 0.80. Watch whether the robot starts refusing the pillar gaps at 0.80 (look at the global plan and the time)",
              "Experiment C, obstacle critic: BaseObstacle.scale 0.02 to 0.1 to 0.3 in the DWB block. Record min_clearance_m and whether oscillation shows up",
              "Experiment D, local costmap: apply the snippet below (4 x 4 m window and ObstacleLayer instead of VoxelLayer). Compare behavior on s2 and s4, and check CPU of the Nav2 container with top before and after",
              "Keep a table: change, scenarios, success, time, contacts, min_gap, verdict. Keep what helps, revert what does not",
              "Pick one setting and write the reason in terms of a failure it prevents, not a vague 'it felt better'",
            ],
            "s44"
          )}
        />
        <Cmd>{costmapSnippet}</Cmd>
        <Callout tone="neutral" title="If Nav2 fails to start after an edit">
          Read the first red line in /tmp/native/nav2.log. A renamed plugin needs its params block renamed too (for
          example voxel_layer to obstacle_layer). Restore with{" "}
          <Code>cp config/nav2_params.p3_final.yaml config/nav2_params.yaml</Code>.
        </Callout>
        <Callout tone="success" title="Checkpoint 4.4">
          You have at least four logged experiments, can say what each of cost_scaling_factor, inflation_radius and
          BaseObstacle.scale does to behavior, and have picked a setting with a reason.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.5 — Moving obstacles (s4, s5)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Run s4_walker_cross 5 times with your tuned params. Count contacts, note min_clearance_m, and watch one run in Foxglove: does the robot slow, swerve or stop?",
              "Look for a trail of occupied cells behind the walker in the local costmap. If it appears, adjust clearing (raytrace_max_range) or the update_frequency of the costmap and see if the trail shortens",
              "Try the DWB prediction horizon: sim_time 1.7 to 2.5, and controller_frequency 10 to 15. Record the effect on s4. Note any CPU cost in the Nav2 container",
              "Swap in RegulatedPurePursuit (config/followpath_rpp_snippet.yaml) and run s4 and s5 again. Which controller handles a crossing walker better, and why do you think so?",
              "Run s5_walker_head_on 3 times: a good run takes another lane early (large min_gap), a bad one meets the walker in a pillar gap. Note which one you got and what the robot did",
              "Speed up the walker (--speed 0.4) via sim_ctl and find roughly where Nav2 stops coping. That number is a useful limit to know",
            ],
            "s45"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.5">
          The robot reaches the goal past a moving obstacle without contact in most runs, and you can say what limits
          it (sensor range, window size, controller horizon, or speed).
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.6 — Footprint too small, on purpose (s6)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Run s6_tight_gap with robot_radius 0.22 as it is: smoke test succeeded, 4 recoveries, 0 contacts, went around the box",
              "Edit both costmaps to robot_radius: 0.10, restart with start_phase4.sh, run s6 again. In the smoke test this got stuck against the box (contact 1, timeout). Record what you see in the plan and the log",
              "Explain why the planner chose the gap: with radius 0.10 the gap looked wide enough. Compare with the real body: the sim robot is a 0.18 m circle and the waffle half-diagonal is about 0.21 m",
              "Restore 0.22. Then try 0.30 and see what the same scenario does (timid: it may refuse gaps it could pass). Record time and path length",
              "Write the rule: robot_radius must cover the real body, and inflation_radius must be larger than it. What breaks at each extreme?",
            ],
            "s46"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.6">
          You reproduced the near-miss failure deliberately, fixed it, and can state the failure mode in one sentence
          for each extreme of robot_radius.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.7 — Edit the behavior tree</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Apply the snippet below: copy the default tree and point bt_navigator at your copy. Restart and confirm in the log that it still navigates",
              "Experiment 1: number_of_retries 6 to 2. Run s3_wall_block. How much faster does it abort, and what does it cost on s2 (does it give up too soon)?",
              "Experiment 2: wait_duration 5 to 2, or reorder the RoundRobin so backup comes before wait. Run s2 and s3 and compare",
              "Read navigate_w_replanning_only_if_path_becomes_invalid.xml and try it on s1, s2 and s4. What does it change about when replanning happens?",
              "Write what you would pick for a warehouse: giving up fast so a fleet manager can reroute, or hanging on a long time. This is the real engineering trade-off",
            ],
            "s47"
          )}
        />
        <Cmd>{btSnippet}</Cmd>
        <Callout tone="success" title="Checkpoint 4.7">
          You changed the tree, saw a measured difference in abort time and success rate, and can argue for the setting
          you kept.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.8 — Resource budget and soak</H2>
        <TodoListCard
          todos={todos(
            [
              "With the stack idle, then with a walker running, record top -b -n1 in the container: the Nav2 container, fake_tb3_sim_dyn, foxglove_bridge. Write the numbers in your notes",
              "Run s4_walker_cross --repeat 10 and watch nav2_health.sh between runs: lag 0 s, no FROZEN",
              "Check that results do not drift: the last repeats should look like the first. If they slow down, look at the log for growing queues or TF warnings",
              "Keep RViz closed during timing runs. Foxglove costs less, and RViz in VNC still hangs under load",
              "If load climbs, the cheap wins in order: ObstacleLayer instead of VoxelLayer, publish_voxel_map False, lower costmap publish_frequency, fewer AMCL particles",
            ],
            "s48"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.8">
          You know the CPU cost of the Phase 4 stack, and ten consecutive runs finish without a freeze or a slowdown.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 4.9 — Final matrix + write-up</H2>
        <TodoListCard
          todos={todos(
            [
              "Run s1, s2, s4 and s6 with 3 repeats under your final params with --tag final, then run_scenarios.sh --compare baseline final",
              "Make sure the checkpoint is met: at least one unmapped static obstacle and one moving obstacle avoided with no manual help, no contacts",
              "Write 8 to 10 sentences: for each of 3 failures (cut too close, refused a gap, gave up too late) name the parameter, the old and new value, and the evidence from your CSVs",
              "Add the final params as config/nav2_params.p4_final.yaml. Keep config/nav2_params.yaml equal to it for Phase 5",
              "Update docs/context/PROJECT.md: Phase 4 status, and the new files (fake_tb3_sim_dyn.py, scenarios/, scenario_runner.py, start_phase4.sh)",
            ],
            "s49"
          )}
        />
        <Callout tone="success" title="Checkpoint 4.9 — Phase 4 complete">
          The robot reroutes around at least one unmapped static obstacle and one moving obstacle without manual
          intervention, and you can name the specific parameter you changed for each failure and why it fixed it. Phase
          5 reuses this stack: a Python node that sends goals and reacts to aborted results needs exactly these failure
          cases to test against.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Optional stretch (not required for the checkpoint)</H2>
        <Grid columns={2} gap={16}>
          <Card>
            <CardHeader>Collision Monitor as a safety net</CardHeader>
            <CardBody>
              <Text>
                <Code>ros-humble-nav2-collision-monitor</Code> is installed. It sits between the velocity smoother and
                the robot and stops or slows on lidar hits, independent of the planner. In Humble it is not part of
                bringup_launch.py, so it needs its own node, a lifecycle manager, and a cmd_vel remap. Not tried on this
                stack yet, so treat it as an experiment and keep the baseline behavior as your reference.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Gazebo Fortress feasibility spike (1 hour, last)</CardHeader>
            <CardBody>
              <Text>
                Only after Phase 4 is complete. In a separate throwaway container, install ros-humble-ros-gz-sim and see
                whether a headless world with a lidar runs at a usable real-time factor without a GPU. If the load looks
                like the old setup, stop. Do not install it into ros2_arm.
              </Text>
            </CardBody>
          </Card>
        </Grid>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Troubleshooting</H2>
        <Grid columns={2} gap={16}>
          <Card>
            <CardHeader>sim_ctl: "no subscriber on /sim/obstacle_cmd"</CardHeader>
            <CardBody>
              <Text>
                Either the Phase 4 sim is not running (you started start_native.sh by mistake, which uses the plain sim
                with no obstacle layer), or your terminal has a different DDS env. Check{" "}
                <Code>pgrep -af fake_tb3_sim</Code> shows fake_tb3_sim_dyn.py, and use a NEW desktop terminal.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Goal succeeds instantly or the robot is "inside" the obstacle</CardHeader>
            <CardBody>
              <Text>
                The robot rests within 0.25 m of its start pose (goal tolerance), so an obstacle placed close to the start
                can already touch it. Keep obstacles at least 0.4 m from where the robot ends up, and use{" "}
                <Code>--settle</Code> in the runner so the costmaps see pre-existing obstacles before it drives.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Params edit has no effect</CardHeader>
            <CardBody>
              <Text>
                Params are read only at startup. Rerun start_phase4.sh. Confirm which file loaded from the line
                'phase4 stack ready (params: ...)'. If you set PARAMS= for a test, remember the default file is not used.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Runner prints "could not return to start"</CardHeader>
            <CardBody>
              <Text>
                The previous run left the robot somewhere unreachable or in a bad state. Run nav2_health.sh, clear
                obstacles with sim_ctl.py clear, and rerun start_phase4.sh if needed. Results after that warning are
                not comparable, so drop them.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Walker not visible in Foxglove</CardHeader>
            <CardBody>
              <Text>
                /sim/obstacles is in frame map and needs the map frame to exist (AMCL up). Add the topic in the 3D
                panel. The markers have a 1 s lifetime, so a stale picture means the sim stopped publishing.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Everything froze after idle time</CardHeader>
            <CardBody>
              <Text>
                Same known issue as Phase 3: use the UDP-only DDS profile (already set by start_phase4.sh and in
                ~/.bashrc), start any viewer from a new terminal, and rerun start_phase4.sh to recover.
              </Text>
            </CardBody>
          </Card>
        </Grid>
      </Stack>

      <Divider />
      <Row gap={8} align="center">
        <Pill>Scripts</Pill>
        <Text tone="tertiary" size="small">
          <Code>scripts/start_phase4.sh</Code>, <Code>scripts/run_scenarios.sh</Code>,{" "}
          <Code>tools/fake_tb3_sim_dyn.py</Code>, <Code>tools/sim_ctl.py</Code>, <Code>tools/scenario_runner.py</Code>,{" "}
          <Code>scenarios/*.yaml</Code>. All under ros2_ws on your Mac, bind-mounted into the container. Results:{" "}
          <Code>ros2_ws/logs/phase4/*.csv</Code>.
        </Text>
      </Row>
      <Text tone="tertiary" size="small">
        Continues from <Text as="span" weight="semibold">phase3-nav2-autonomous-navigation-plan</Text>. Next: Phase 5 —
        custom ROS2 application node.
      </Text>
    </Stack>
  );
}
