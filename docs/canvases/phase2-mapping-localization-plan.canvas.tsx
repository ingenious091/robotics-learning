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
  Divider,
  TodoListCard,
  type TodoItem,
} from "cursor/canvas";

function todos(items: string[], prefix: string): TodoItem[] {
  return items.map((content, i) => ({ id: `${prefix}-${i}`, content, status: "pending" as const }));
}

const skillsRows = [
  ["Occupancy grid map", "A 2D grid where each cell is free / occupied / unknown, saved as a `.pgm` image plus a `.yaml` file (resolution, origin, thresholds). This is the \"known world\" Nav2 will plan on."],
  ["`slam_toolbox` (online async)", "Used once, as a tool, to build the map while you drive. You are not studying SLAM internals here — just producing a good map file. It also publishes the `map → odom` transform while it runs."],
  ["`map_saver_cli`", "Turns the live map in memory into files on disk. If you forget this before killing SLAM, the map is gone."],
  ["`map_server` + lifecycle manager", "Loads the saved map and republishes it on `/map`. Nav2 nodes are lifecycle nodes (unconfigured → inactive → active); the launch file's lifecycle manager activates them in order."],
  ["AMCL", "A particle filter: many pose guesses (particles), re-weighted by how well the lidar scan matches the map. It publishes `map → odom`, which is what finally puts the `map` frame back in your tf tree."],
  ["Initial pose", "AMCL needs a rough starting guess. Without it, particles are not seeded near the robot and localization may never lock on."],
  ["`use_sim_time`", "Gazebo publishes its own clock on `/clock`. Every node must use it (`use_sim_time:=true`) or timestamps mismatch and tf/scan messages get dropped."],
];

const overviewRows = [
  ["2.0", "Prep: install packages, create a maps folder", "20–30 min", "slam_toolbox + Nav2 installed, maps/ folder on your Mac"],
  ["2.1", "Bring up sim + SLAM + RViz", "30 min", "Map starts building live in RViz; `map` frame now exists"],
  ["2.2", "Drive and build a clean map", "60–90 min", "Full world mapped, walls solid, no ghost duplicates"],
  ["2.3", "Save the map", "10 min", "tb3_world.pgm + .yaml exist on your Mac"],
  ["2.4", "Restart fresh with a saved map + AMCL", "45–60 min", "Map renders from file, AMCL running, no SLAM"],
  ["2.5", "Set initial pose, verify localization", "60 min", "Particles converge; pose stays correct through a full loop"],
  ["2.6", "Break it on purpose + write it down", "30–45 min", "You've seen AMCL fail without initial pose; short note written"],
];

export default function Phase2MappingLocalizationPlan() {
  return (
    <Stack gap={24} style={{ paddingBottom: 40 }}>
      <Stack gap={8}>
        <H1>Phase 2 — Map Once + AMCL Localization</H1>
        <Text tone="secondary">
          Goal: produce a map of the TurtleBot3 world once, then localize the robot on that saved map. Both are tools
          you use, not topics you study deeply — SLAM depth was deliberately deferred. Everything runs inside{" "}
          <Text as="span" weight="semibold">ros2_gui</Text>, same as Phase 1.
        </Text>
      </Stack>

      <Callout tone="info" title="The big idea of this phase: two separate runs">
        Run A builds the map (Gazebo + slam_toolbox + RViz). Run B starts from scratch with no SLAM at all — Gazebo,
        the saved map, AMCL, RViz. Keeping them separate matters: if SLAM and AMCL both run, two nodes fight to publish
        `map → odom` and the tf tree becomes garbage. Always fully stop Run A before starting Run B.
      </Callout>

      <Grid columns={4} gap={16}>
        <Stat value="7" label="Steps in this phase" />
        <Stat value="5–7 hrs" label="Estimated focused time" tone="info" />
        <Stat value="1" label="New frame appears: map" />
        <Stat value="2" label="Separate runs (build map, then localize)" tone="warning" />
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
        <H2>Step 2.0 — Prep</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "On your Mac, create the maps folder inside the mounted workspace: mkdir -p ~/Desktop/Robotics-learning/ros2_ws/maps (it appears in the container as /root/ros2_ws/maps and survives container deletion)",
              "Start ros2_gui and open the browser desktop; open a terminal",
              "Install: sudo apt update && sudo apt install ros-humble-slam-toolbox ros-humble-navigation2 ros-humble-nav2-bringup -y",
              "Verify: ros2 pkg list | grep -E 'slam_toolbox|nav2_amcl|nav2_map_server' shows all three",
              "Confirm Phase 1 habits still hold: TURTLEBOT3_MODEL is set and Gazebo + teleop still work",
            ],
            "s20"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.0">
          slam_toolbox, nav2_amcl, and nav2_map_server are all installed, and `/root/ros2_ws/maps` exists and is visible
          from Finder on your Mac.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.1 — Run A: bring up simulation + SLAM + RViz</H2>
        <Text tone="secondary" size="small">
          Use a separate terminal tab for each command and leave all of them running until the map is saved.
        </Text>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Tab 1: ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py",
              "Tab 2: ros2 launch slam_toolbox online_async_launch.py use_sim_time:=true",
              "Tab 3: ros2 run rviz2 rviz2 --ros-args -p use_sim_time:=true — then set Fixed Frame to map (required: without use_sim_time RViz ignores sim-stamped tf and you get “Frame [map] does not exist” / empty LaserScan)",
              "In RViz add: Map (topic /map), LaserScan (/scan), RobotModel, TF",
              "Tab 4: ros2 run teleop_twist_keyboard teleop_twist_keyboard (click into it before typing)",
              "Run: ros2 run tf2_ros tf2_echo map odom — confirm it prints a transform now (this is the new frame slam_toolbox publishes)",
            ],
            "s21"
          )}
        />
        <Callout tone="warning" title="If the map never appears in RViz">
          In the Map display, expand Topic and set Durability Policy to Transient Local, and make sure the topic is
          exactly `/map`. Also confirm Tab 2 launched with `use_sim_time:=true` — without it SLAM silently drops every
          scan.
        </Callout>
        <Callout tone="success" title="Checkpoint 2.1">
          RViz shows a partial map growing as you nudge the robot, and `tf2_echo map odom` prints a live transform.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.2 — Drive and build a clean map</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Drive slowly along the walls so the lidar sees them cleanly; fast turns smear the map",
              "Cover every corridor and pocket of the TurtleBot3 world; look for grey (unknown) gaps in RViz and go fill them",
              "Return to a previously seen area at the end of a loop — this lets slam_toolbox close the loop and correct small drift",
              "Inspect the result: walls should be thin and solid, with no doubled/ghost walls and no big unknown patches inside the playable area",
              "If the map looks corrupted (doubled walls, rotated sections), restart Tab 2 (SLAM) and redo the run more slowly rather than trying to repair it",
            ],
            "s22"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.2">
          The whole TurtleBot3 world is mapped, walls are clean, and you can name which areas were hardest to map and
          why (e.g. long featureless walls, tight spots).
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.3 — Save the map (do this before killing anything)</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "New tab: ros2 run nav2_map_server map_saver_cli -f /root/ros2_ws/maps/tb3_world",
              "Wait for the saved-successfully message",
              "On your Mac, confirm tb3_world.pgm and tb3_world.yaml exist in ~/Desktop/Robotics-learning/ros2_ws/maps",
              "Open the .yaml and note: image, resolution (metres per pixel), and origin — you'll see these again in Phase 3",
              "Open the .pgm in Preview to eyeball the map as a plain image",
              "Now fully stop Run A: Ctrl+C in every tab (Gazebo, SLAM, RViz, teleop). Do not leave SLAM running",
            ],
            "s23"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.3">
          `tb3_world.pgm` and `tb3_world.yaml` are on your Mac's disk, the image looks like the world you drove, and no
          SLAM/Gazebo processes remain running.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.4 — Run B: fresh simulation + saved map + AMCL</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "Tab 1: ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py (robot is back at spawn, no map in memory)",
              "Tab 2: ros2 launch nav2_bringup localization_launch.py map:=/root/ros2_ws/maps/tb3_world.yaml use_sim_time:=true",
              "Tab 3: ros2 run rviz2 rviz2 -d $(ros2 pkg prefix nav2_bringup)/share/nav2_bringup/rviz/nav2_default_view.rviz",
              "Confirm the saved map renders in RViz (Fixed Frame = map) — it is now loaded from file, not built live",
              "Check Tab 2 output: map_server and amcl should both report activating/active with no repeated red errors",
              "Add a PoseArray display on /particle_cloud so you can see AMCL's particles",
            ],
            "s24"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.4">
          The saved map displays in RViz with no SLAM running, and both `map_server` and `amcl` are active in the
          launch output.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.5 — Set the initial pose and verify localization</H2>
        <TodoListCard
          defaultExpanded
          todos={todos(
            [
              "In RViz click 2D Pose Estimate, then click-and-drag on the map where the robot visually is in Gazebo (drag direction = which way it faces)",
              "Watch the particle cloud: it should collapse from a spread into a tight cluster around the robot",
              "Tab 4: teleop. Drive around slowly; the cluster should stay locked to the robot, and the lidar scan should line up with the map walls",
              "Check numerically: ros2 topic echo /amcl_pose --once and compare to where the robot is in the world",
              "Complete one full loop back to the start and confirm the estimate is still accurate",
              "Optionally drive near a long featureless wall and note whether the cloud stretches along it (ambiguous geometry)",
            ],
            "s25"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.5">
          After setting the initial pose, the particle cloud converges tightly, the scan overlays the map walls, and
          localization holds through a full driving loop.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Step 2.6 — Break it on purpose + write it down</H2>
        <TodoListCard
          todos={todos(
            [
              "Stop Run B completely, restart it, and this time do not set an initial pose; drive a bit and observe the particles stay spread out or lock onto the wrong spot",
              "Restart again, deliberately set the initial pose wrong (wrong location or heading) and watch what AMCL does while you drive",
              "Fix it by setting the correct pose and note how quickly it recovers",
              "Without reopening docs, write 4–6 sentences: what the map file contains, what the particle cloud represents, why AMCL needs an initial pose, and what you saw when it was wrong",
            ],
            "s26"
          )}
        />
        <Callout tone="success" title="Checkpoint 2.6 — Phase 2 complete">
          You have a saved map on disk, you can localize on it from a fresh run, and you can explain in your own words
          what AMCL is doing and why a bad or missing initial pose breaks it. You're ready for Phase 3 (Nav2
          autonomous navigation) — it will reuse this exact map and localization setup.
        </Callout>
      </Stack>

      <Divider />

      <Stack gap={12}>
        <H2>Troubleshooting</H2>
        <Grid columns={2} gap={16}>
          <Card>
            <CardHeader>Terminal spams "Message Filter dropping message" / tf timeout</CardHeader>
            <CardBody>
              <Text>
                Often `use_sim_time:=true` missing on RViz or Nav2, or SLAM still running in Run B. Also check for{" "}
                <Text as="span" weight="semibold">stale duplicate processes</Text>: multiple `gzserver` /{" "}
                `robot_state_publisher` / half-dead launches (common after background starts or Gazebo Reset). Full check
                + clean steps: <Text as="span" weight="semibold">docs/context/environment-work-laptop.md</Text>{" "}
                (“Before each session”). Symptom: Nav2 logs{" "}
                <Text as="span" family="mono">Transform data too old … map to odom</Text> with sim times far apart.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>`gzserver` died (255) / no `/clock` / spawn waits forever</CardHeader>
            <CardBody>
              <Text>
                Usually a <Text as="span" weight="semibold">second</Text> Gazebo launch while an old `gzserver` is still
                running. Run `pgrep -a gzserver` — if anything shows, stop it with{" "}
                <Text as="span" family="mono">sudo pkill -9 -f gzserver</Text> (plain `pkill` as `ubuntu` may not kill
                root-owned servers), then start <Text as="span" weight="semibold">one</Text> launch. Confirm{" "}
                <Text as="span" family="mono">ros2 topic hz /clock</Text> before Nav2.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Map frame jumps around / robot teleports in RViz</CardHeader>
            <CardBody>
              <Text>
                Two nodes are publishing `map → odom` (leftover slam_toolbox plus AMCL). Run `ros2 node list`, kill the
                stray SLAM process, and restart Run B cleanly.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Saved map is blank or tiny</CardHeader>
            <CardBody>
              <Text>
                map_saver ran too early, or from a shell without the right ROS environment. Re-run Run A, confirm the map
                is fully visible in RViz first, then save.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>No particles visible after setting pose</CardHeader>
            <CardBody>
              <Text>
                Add the PoseArray display on `/particle_cloud`, and confirm amcl is active (`ros2 lifecycle get
                /amcl`). If amcl is inactive, the lifecycle manager timed out — restart Tab 2 once everything else is up.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Everything is slow / laggy</CardHeader>
            <CardBody>
              <Text>
                Expected under amd64 emulation. Drive slower rather than faster — mapping quality suffers more from
                skipped scans than from patience.
              </Text>
            </CardBody>
          </Card>
          <Card>
            <CardHeader>Worried about losing the map</CardHeader>
            <CardBody>
              <Text>
                It lives in the mounted `ros2_ws/maps` folder on your Mac, so deleting containers won't touch it. Copy
                it once for safety.
              </Text>
            </CardBody>
          </Card>
        </Grid>
      </Stack>

      <Divider />
      <Text tone="tertiary" size="small">
        Continues from <Text as="span" weight="semibold">phase1-manual-control-sensing-plan</Text>. Next: Phase 3 (Nav2
        autonomous navigation) — the core phase of the project.
      </Text>
    </Stack>
  );
}
