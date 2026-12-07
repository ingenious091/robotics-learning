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

function todos(items: string[], prefix: string): TodoItem[] {
  return items.map((content, i) => ({ id: `${prefix}-${i}`, content, status: "pending" as const }));
}

const skillsRows = [
  ["`geometry_msgs/Twist`", "The message type behind `/cmd_vel` — linear + angular velocity. Every keystroke you send via teleop becomes one of these messages."],
  ["RViz2 displays", "Adding `RobotModel`, `LaserScan`, and `TF` displays, and choosing the right \"Fixed Frame\" — the tool you'll live in for the rest of this project."],
  ["tf2 frame tree (as it exists right now)", "At this stage — before any mapping/localization — the tree is only `odom → base_footprint → base_link → base_scan`. There is no `map` frame yet; that only appears in Phase 2 once a localization node is running. Don't expect it here."],
  ["`LaserScan` message", "Fields like `ranges`, `angle_min`, `angle_max`, `angle_increment` — how a lidar sweep becomes an array of distances you can see rendered as points in RViz."],
  ["Odometry drift (observed firsthand, not just read about)", "Wheel-odometry position estimates accumulate small errors over time. You'll watch this happen directly by driving a loop and comparing where `/odom` says the robot is vs. where it actually is in Gazebo."],
];

const overviewRows = [
  ["1.0", "Confirm environment is up", "5 min", "ros2_gui desktop loads, Gazebo/TurtleBot3 from Phase 0 still work"],
  ["1.1", "Launch a world with obstacles", "15 min", "Robot spawns among walls, not in an empty world"],
  ["1.2", "Drive manually via teleop", "45–60 min", "Robot moves on command; /cmd_vel echoes matching messages"],
  ["1.3", "RViz2: see what the robot sees", "60–90 min", "Live lidar scan + robot model render correctly, match Gazebo"],
  ["1.4", "Inspect the tf frame tree", "45–60 min", "You can name every frame currently in the tree and what it means"],
  ["1.5", "Observe odometry drift firsthand", "45–60 min", "You can state how far off /odom was after one driving loop"],
  ["1.6", "Write it down", "15–20 min", "A short note in your own words, no peeking at docs while writing"],
];

export default function Phase1ManualControlSensingPlan() {
  return (
    <Stack gap={24} style={{ paddingBottom: 40 }}>
      <Stack gap={8}>
        <H1>Phase 1 — Manual Control + Sensing Intuition</H1>
        <Text tone="secondary">
          Goal: build a correct mental model of what the robot "sees" and how it's positioned, before any autonomy
          is involved. No navigation logic yet — this phase is pure driving and observation. Everything below runs
          inside your <Text as="span" weight="semibold">ros2_gui</Text> container (the noVNC browser desktop from
          Phase 0) — see the callout below for why.
        </Text>
      </Stack>

      <Callout tone="info" title="Do everything in ros2_gui for this phase, not ros2_dev">
        `ros2_dev` and `ros2_gui` are separate containers with separate network namespaces — ROS2's discovery
        mechanism won't see nodes running in one from the other unless you deliberately set up cross-container
        networking, which you haven't yet and don't need to. For Phases 1–4 (anything involving Gazebo/RViz), open
        multiple terminal tabs inside the `ros2_gui` browser desktop instead of switching containers. `ros2_dev`
        comes back into play in Phase 5, when you write your own node and don't need the GUI anymore.
      </Callout>

      <Grid columns={4} gap={16}>
        <Stat value="6" label="Steps in this phase" />
        <Stat value="4–6 hrs" label="Estimated focused time" tone="info" />
        <Stat value="0" label="New installs required beyond Phase 0" tone="success" />
        <Stat value="1" label="Concept you'll observe, not just read about" />
      </Grid>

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
        <H2>Step 1.0 — Confirm the environment still works</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "docker start ros2_gui (if it's stopped) and open http://localhost:6080 (or whichever port you mapped) in your browser",
              "Open a terminal inside the desktop and run printenv ROS_DISTRO — should print humble",
              "Run printenv TURTLEBOT3_MODEL — should print waffle (or whatever you set in Phase 0); if empty, re-add it to ~/.bashrc and open a fresh tab",
              "Quick re-check: ros2 launch turtlebot3_gazebo empty_world.launch.py and confirm Gazebo still renders and the robot spawns, then close it",
            ],
            "s10"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.0">
          Gazebo still renders correctly inside the browser desktop and `TURTLEBOT3_MODEL` is set automatically in
          new terminals — Phase 0's work is intact.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.1 — Launch a world with obstacles</H2>
        <Text tone="secondary" size="small">
          You need walls to drive around and obstacles to bounce lidar off — an empty world teaches you nothing
          about sensing.
        </Text>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "In a terminal tab, run: ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py",
              "Confirm the Gazebo window shows the robot spawned inside a world with walls/furniture-like obstacles, not an empty plane",
              "Leave this terminal/simulation running for the rest of this phase — you'll open new tabs for everything else",
            ],
            "s11"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.1">
          The simulated robot is sitting inside a bounded world with visible obstacles around it.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.2 — Drive it manually via teleop</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Open a new terminal tab. If needed: sudo apt install ros-humble-teleop-twist-keyboard -y",
              "Run: ros2 run teleop_twist_keyboard teleop_twist_keyboard",
              "Click directly inside that terminal window first — noVNC only sends keystrokes to whichever window has focus, and it's easy to type into the wrong pane without noticing",
              "Use the on-screen key legend (i/,/j/l/k etc.) to drive the robot forward, turn, and stop; watch it move in the Gazebo window",
              "Open a third terminal tab and run: ros2 topic echo /cmd_vel while driving — confirm the linear/angular values change in step with your key presses",
              "Deliberately drive the robot gently into a wall once, just to see what happens in simulation (nothing breaks — this is exactly why you test in sim first)",
            ],
            "s12"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.2">
          The robot visibly moves in Gazebo in direct response to your key presses, and `/cmd_vel` echoes
          `geometry_msgs/Twist` values that match what you just pressed.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.3 — See what the robot sees, in RViz2</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Open a new terminal tab and run: ros2 run rviz2 rviz2 --ros-args -p use_sim_time:=true (matches Gazebo’s /clock — plain rviz2 often shows empty LaserScan / missing odom tf)",
              "Click \"Add\" in the Displays panel and add: RobotModel",
              "Add another display: LaserScan, then set its Topic to /scan",
              "Add another display: TF (this renders every frame currently being broadcast)",
              "In the Global Options at the top of the Displays panel, set Fixed Frame to odom (there is no map frame yet — see the callout below)",
              "Switch back to the teleop terminal and drive around; watch the lidar points in RViz update live and roughly trace the same walls visible in Gazebo",
              "Rotate/pan the RViz 3D view (not the robot) to inspect the scan from different angles while it's static for a moment",
            ],
            "s13"
          )}
        />
        <Callout tone="warning" title="Don't expect a map frame yet">
          It's tempting to look for a `map` frame in the Fixed Frame dropdown — it won't be there. `map` only gets
          published once a localization or SLAM node is running, which is Phase 2's job. Right now the only frames
          that exist are `odom`, `base_footprint`, `base_link`, and the sensor frame (`base_scan`) — that's expected
          and correct for this phase.
        </Callout>
        <Callout tone="success" title="Checkpoint 1.3">
          RViz renders a correctly-shaped robot model with a live lidar scan overlay that visually matches the
          walls/obstacles you can also see from the Gazebo camera.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.4 — Inspect the tf frame tree</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Open a new terminal tab and try: ros2 run tf2_tools view_frames — this generates frames.pdf (and a .gv file) in the current directory",
              "If no PDF viewer is available in the desktop, skip the PDF and instead run: ros2 run tf2_ros tf2_echo base_link odom — this prints the live transform (translation + rotation) between those two frames directly in the terminal",
              "Identify each frame you can see (odom, base_footprint, base_link, base_scan) and note which one is the parent of which",
              "Drive the robot a little with teleop while tf2_echo is running and watch the printed transform values change in real time as the robot moves",
              "Write down, in one sentence each: what odom represents, what base_link represents, and what base_scan represents",
            ],
            "s14"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.4">
          You can name every frame currently in the tf tree and explain what each one represents, using either the
          generated diagram or the live `tf2_echo` output as evidence.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.5 — Observe odometry drift firsthand</H2>
        <Text tone="secondary" size="small">
          This is the one concept in this phase you're meant to experience directly, not just read about.
        </Text>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Pick a visible landmark in the Gazebo world (a corner, a specific wall segment) as your start/end reference point",
              "Open a terminal and run: ros2 topic echo /odom — note the position values (x, y) while the robot is sitting at your reference point",
              "Drive a loop with teleop — forward along one wall, turn, come back — trying to return the robot to the exact same visual spot in Gazebo",
              "Once you're back at the same visual landmark, check /odom again and compare the new (x, y) to the starting values",
              "Note the size of the mismatch (even a small one is the point) and repeat with a longer loop to see if the mismatch grows",
            ],
            "s15"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.5">
          You can state a concrete observation — e.g. "after one loop, `/odom` was off by roughly X in x and Y in
          y from where the robot visually was" — and explain in your own words why that happens (small per-step
          errors in wheel-motion estimation accumulate over time with nothing yet correcting them).
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 1.6 — Write it down</H2>
        <TodoListCard
          todos={todos(
            [
              "Without reopening any docs, write 3–5 sentences covering: what /scan represents, what odom/base_link/base_scan each mean, and why odometry drifts",
              "If you get stuck writing any one of those, that's a signal to revisit that specific sub-step, not to move on",
            ],
            "s16"
          )}
        />
        <Callout tone="success" title="Checkpoint 1.6 — Phase 1 complete">
          You can drive around a world with obstacles using teleop, see a correctly-rendered lidar scan + robot
          model in RViz, and explain out loud what `odom`, `base_link`, and `base_scan` each represent — and why
          odometry alone isn't trustworthy over time. You're ready for Phase 2 (mapping + localization), where the
          `map` frame you didn't see this phase finally appears.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Troubleshooting</H2>
        <Grid columns={2} gap={16}>
          <Card>
            <CardHeader>Teleop keys don't move the robot</CardHeader>
            <CardBody>
              <Text>
                Almost always a focus issue in the browser desktop — click directly inside the teleop terminal
                window first. Also confirm you're pressing the exact keys shown in that tool's own on-screen legend;
                they're not always the arrow keys.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>RViz shows no lidar points / no robot model</CardHeader>
            <CardBody>
              <Text>
                Check the display's Topic field is exactly `/scan` (typos are the usual cause), and that Fixed Frame
                is set to `odom`, not `map` (which doesn't exist yet this phase) or something left blank.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>`view_frames` produces a PDF you can't open</CardHeader>
            <CardBody>
              <Text>
                Skip it — use `ros2 run tf2_ros tf2_echo base_link odom` instead. It gives you the same underlying
                information (the transform between two frames) without needing a PDF viewer in the container.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Everything feels sluggish</CardHeader>
            <CardBody>
              <Text>
                Expected — you're on an emulated `amd64` image inside a browser-streamed desktop on Apple Silicon.
                RViz and teleop are light enough that this shouldn't be blocking; if Gazebo itself is the slow part,
                that's the known trade-off flagged back in Phase 0, not a new problem.
              </Text>
            </CardBody>
          </Card>
        </Grid>
      </Stack>

      <Divider />
      <Text tone="tertiary" size="small">
        Continues from <Text as="span" weight="semibold">phase0-mac-m2-setup-plan</Text>. Once Checkpoint 1.6 is
        hit, the next canvas will be Phase 2 (map once + AMCL localization) — that's where the `map` frame you
        deliberately didn't see this phase finally enters the tf tree.
      </Text>
    </Stack>
  );
}
