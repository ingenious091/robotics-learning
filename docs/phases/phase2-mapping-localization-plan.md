# Phase 2 — Map Once + AMCL Localization

> Markdown copy of [the original canvas](../canvases/phase2-mapping-localization-plan.canvas.tsx). Content and checklist states are preserved from the plan; these boxes do not assess your current progress.

Goal: produce a map of the TurtleBot3 world once, then localize the robot on that saved map. Both are tools you use, not topics you study deeply — SLAM depth was deliberately deferred. Everything runs inside **ros2_gui**, same as Phase 1.

> **The big idea of this phase: two separate runs**
> 
> Run A builds the map (Gazebo + slam_toolbox + RViz). Run B starts from scratch with no SLAM at all — Gazebo, the saved map, AMCL, RViz. Keeping them separate matters: if SLAM and AMCL both run, two nodes fight to publish `map → odom` and the tf tree becomes garbage. Always fully stop Run A before starting Run B.

- **7** — Steps in this phase

- **5–7 hrs** — Estimated focused time

- **1** — New frame appears: map

- **2** — Separate runs (build map, then localize)

## Skills & concepts this phase covers

| Concept | What it means / why it matters |
| --- | --- |
| Occupancy grid map | A 2D grid where each cell is free / occupied / unknown, saved as a `.pgm` image plus a `.yaml` file (resolution, origin, thresholds). This is the "known world" Nav2 will plan on. |
| `slam_toolbox` (online async) | Used once, as a tool, to build the map while you drive. You are not studying SLAM internals here — just producing a good map file. It also publishes the `map → odom` transform while it runs. |
| `map_saver_cli` | Turns the live map in memory into files on disk. If you forget this before killing SLAM, the map is gone. |
| `map_server` + lifecycle manager | Loads the saved map and republishes it on `/map`. Nav2 nodes are lifecycle nodes (unconfigured → inactive → active); the launch file's lifecycle manager activates them in order. |
| AMCL | A particle filter: many pose guesses (particles), re-weighted by how well the lidar scan matches the map. It publishes `map → odom`, which is what finally puts the `map` frame back in your tf tree. |
| Initial pose | AMCL needs a rough starting guess. Without it, particles are not seeded near the robot and localization may never lock on. |
| `use_sim_time` | Gazebo publishes its own clock on `/clock`. Every node must use it (`use_sim_time:=true`) or timestamps mismatch and tf/scan messages get dropped. |

## Step overview

| Step | What you're doing | Rough time | Checkpoint |
| --- | --- | --- | --- |
| 2.0 | Prep: install packages, create a maps folder | 20–30 min | slam_toolbox + Nav2 installed, maps/ folder on your Mac |
| 2.1 | Bring up sim + SLAM + RViz | 30 min | Map starts building live in RViz; `map` frame now exists |
| 2.2 | Drive and build a clean map | 60–90 min | Full world mapped, walls solid, no ghost duplicates |
| 2.3 | Save the map | 10 min | tb3_world.pgm + .yaml exist on your Mac |
| 2.4 | Restart fresh with a saved map + AMCL | 45–60 min | Map renders from file, AMCL running, no SLAM |
| 2.5 | Set initial pose, verify localization | 60 min | Particles converge; pose stays correct through a full loop |
| 2.6 | Break it on purpose + write it down | 30–45 min | You've seen AMCL fail without initial pose; short note written |

---

## Step 2.0 — Prep

- [ ] On your Mac, create the maps folder inside the mounted workspace: mkdir -p ~/Desktop/Robotics-learning/ros2_ws/maps (it appears in the container as /root/ros2_ws/maps and survives container deletion)
- [ ] Start ros2_gui and open the browser desktop; open a terminal
- [ ] Install: sudo apt update && sudo apt install ros-humble-slam-toolbox ros-humble-navigation2 ros-humble-nav2-bringup -y
- [ ] Verify: ros2 pkg list | grep -E 'slam_toolbox|nav2_amcl|nav2_map_server' shows all three
- [ ] Confirm Phase 1 habits still hold: TURTLEBOT3_MODEL is set and Gazebo + teleop still work

> **Checkpoint 2.0**
> 
> slam_toolbox, nav2_amcl, and nav2_map_server are all installed, and `/root/ros2_ws/maps` exists and is visible from Finder on your Mac.

---

## Step 2.1 — Run A: bring up simulation + SLAM + RViz

Use a separate terminal tab for each command and leave all of them running until the map is saved.

- [ ] Tab 1: ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py
- [ ] Tab 2: ros2 launch slam_toolbox online_async_launch.py use_sim_time:=true
- [ ] Tab 3: ros2 run rviz2 rviz2 --ros-args -p use_sim_time:=true — then set Fixed Frame to map (required: without use_sim_time RViz ignores sim-stamped tf and you get “Frame [map] does not exist” / empty LaserScan)
- [ ] In RViz add: Map (topic /map), LaserScan (/scan), RobotModel, TF
- [ ] Tab 4: ros2 run teleop_twist_keyboard teleop_twist_keyboard (click into it before typing)
- [ ] Run: ros2 run tf2_ros tf2_echo map odom — confirm it prints a transform now (this is the new frame slam_toolbox publishes)

> **If the map never appears in RViz**
> 
> In the Map display, expand Topic and set Durability Policy to Transient Local, and make sure the topic is exactly `/map`. Also confirm Tab 2 launched with `use_sim_time:=true` — without it SLAM silently drops every scan.

> **Checkpoint 2.1**
> 
> RViz shows a partial map growing as you nudge the robot, and `tf2_echo map odom` prints a live transform.

---

## Step 2.2 — Drive and build a clean map

- [ ] Drive slowly along the walls so the lidar sees them cleanly; fast turns smear the map
- [ ] Cover every corridor and pocket of the TurtleBot3 world; look for grey (unknown) gaps in RViz and go fill them
- [ ] Return to a previously seen area at the end of a loop — this lets slam_toolbox close the loop and correct small drift
- [ ] Inspect the result: walls should be thin and solid, with no doubled/ghost walls and no big unknown patches inside the playable area
- [ ] If the map looks corrupted (doubled walls, rotated sections), restart Tab 2 (SLAM) and redo the run more slowly rather than trying to repair it

> **Checkpoint 2.2**
> 
> The whole TurtleBot3 world is mapped, walls are clean, and you can name which areas were hardest to map and why (e.g. long featureless walls, tight spots).

---

## Step 2.3 — Save the map (do this before killing anything)

- [ ] New tab: ros2 run nav2_map_server map_saver_cli -f /root/ros2_ws/maps/tb3_world
- [ ] Wait for the saved-successfully message
- [ ] On your Mac, confirm tb3_world.pgm and tb3_world.yaml exist in ~/Desktop/Robotics-learning/ros2_ws/maps
- [ ] Open the .yaml and note: image, resolution (metres per pixel), and origin — you'll see these again in Phase 3
- [ ] Open the .pgm in Preview to eyeball the map as a plain image
- [ ] Now fully stop Run A: Ctrl+C in every tab (Gazebo, SLAM, RViz, teleop). Do not leave SLAM running

> **Checkpoint 2.3**
> 
> `tb3_world.pgm` and `tb3_world.yaml` are on your Mac's disk, the image looks like the world you drove, and no SLAM/Gazebo processes remain running.

---

## Step 2.4 — Run B: fresh simulation + saved map + AMCL

- [ ] Tab 1: ros2 launch turtlebot3_gazebo turtlebot3_world.launch.py (robot is back at spawn, no map in memory)
- [ ] Tab 2: ros2 launch nav2_bringup localization_launch.py map:=/root/ros2_ws/maps/tb3_world.yaml use_sim_time:=true
- [ ] Tab 3: ros2 run rviz2 rviz2 -d $(ros2 pkg prefix nav2_bringup)/share/nav2_bringup/rviz/nav2_default_view.rviz
- [ ] Confirm the saved map renders in RViz (Fixed Frame = map) — it is now loaded from file, not built live
- [ ] Check Tab 2 output: map_server and amcl should both report activating/active with no repeated red errors
- [ ] Add a PoseArray display on /particle_cloud so you can see AMCL's particles

> **Checkpoint 2.4**
> 
> The saved map displays in RViz with no SLAM running, and both `map_server` and `amcl` are active in the launch output.

---

## Step 2.5 — Set the initial pose and verify localization

- [ ] In RViz click 2D Pose Estimate, then click-and-drag on the map where the robot visually is in Gazebo (drag direction = which way it faces)
- [ ] Watch the particle cloud: it should collapse from a spread into a tight cluster around the robot
- [ ] Tab 4: teleop. Drive around slowly; the cluster should stay locked to the robot, and the lidar scan should line up with the map walls
- [ ] Check numerically: ros2 topic echo /amcl_pose --once and compare to where the robot is in the world
- [ ] Complete one full loop back to the start and confirm the estimate is still accurate
- [ ] Optionally drive near a long featureless wall and note whether the cloud stretches along it (ambiguous geometry)

> **Checkpoint 2.5**
> 
> After setting the initial pose, the particle cloud converges tightly, the scan overlays the map walls, and localization holds through a full driving loop.

---

## Step 2.6 — Break it on purpose + write it down

- [ ] Stop Run B completely, restart it, and this time do not set an initial pose; drive a bit and observe the particles stay spread out or lock onto the wrong spot
- [ ] Restart again, deliberately set the initial pose wrong (wrong location or heading) and watch what AMCL does while you drive
- [ ] Fix it by setting the correct pose and note how quickly it recovers
- [ ] Without reopening docs, write 4–6 sentences: what the map file contains, what the particle cloud represents, why AMCL needs an initial pose, and what you saw when it was wrong

> **Checkpoint 2.6 — Phase 2 complete**
> 
> You have a saved map on disk, you can localize on it from a fresh run, and you can explain in your own words what AMCL is doing and why a bad or missing initial pose breaks it. You're ready for Phase 3 (Nav2 autonomous navigation) — it will reuse this exact map and localization setup.

---

## Troubleshooting

### Terminal spams "Message Filter dropping message" / tf timeout

Often `use_sim_time:=true` missing on RViz or Nav2, or SLAM still running in Run B. Also check for **stale duplicate processes**: multiple `gzserver` / `robot_state_publisher` / half-dead launches (common after background starts or Gazebo Reset). Full check + clean steps: **docs/context/environment-work-laptop.md** (“Before each session”). Symptom: Nav2 logs `Transform data too old … map to odom` with sim times far apart.

### `gzserver` died (255) / no `/clock` / spawn waits forever

Usually a **second** Gazebo launch while an old `gzserver` is still running. Run `pgrep -a gzserver` — if anything shows, stop it with `sudo pkill -9 -f gzserver` (plain `pkill` as `ubuntu` may not kill root-owned servers), then start **one** launch. Confirm `ros2 topic hz /clock` before Nav2.

### Map frame jumps around / robot teleports in RViz

Two nodes are publishing `map → odom` (leftover slam_toolbox plus AMCL). Run `ros2 node list`, kill the stray SLAM process, and restart Run B cleanly.

### Saved map is blank or tiny

map_saver ran too early, or from a shell without the right ROS environment. Re-run Run A, confirm the map is fully visible in RViz first, then save.

### No particles visible after setting pose

Add the PoseArray display on `/particle_cloud`, and confirm amcl is active (`ros2 lifecycle get /amcl`). If amcl is inactive, the lifecycle manager timed out — restart Tab 2 once everything else is up.

### Everything is slow / laggy

Expected under amd64 emulation. Drive slower rather than faster — mapping quality suffers more from skipped scans than from patience.

### Worried about losing the map

It lives in the mounted `ros2_ws/maps` folder on your Mac, so deleting containers won't touch it. Copy it once for safety.

---

Continues from **phase1-manual-control-sensing-plan**. Next: Phase 3 (Nav2 autonomous navigation) — the core phase of the project.
