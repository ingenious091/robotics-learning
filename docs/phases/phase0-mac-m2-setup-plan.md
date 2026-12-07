# Phase 0 — Docker Setup (Mac M2)

> Markdown copy of [the original canvas](../canvases/phase0-mac-m2-setup-plan.canvas.tsx). Content and checklist states are preserved from the plan; these boxes do not assess your current progress.

Revised to build on the Docker setup you already have, instead of a VM. You're further along than a fresh start — the plan below fixes the two real gaps (persistence, Gazebo/GUI) rather than redoing what already works.

> **What's already on your machine**
> 
> Checked directly via `docker inspect` / `docker exec`: your `ros2_learning` container has a working ROS2 Humble environment and a real, previously-tested custom package (`robot_telemetry`, with talker/listener nodes that you already ran successfully). No need to rebuild any of that from zero.

| Item | What we found | What it means |
| --- | --- | --- |
| Container | `ros2_learning`, from image `osrf/ros:humble-desktop`, created ~5 months ago | Real, reusable — not a throwaway experiment |
| ROS2 version | Humble, on Ubuntu 22.04.5 LTS | Matches this whole project's target distro — no change needed |
| Workspace | `/root/ros2_ws/src/robot_telemetry` — a C++ (ament_cmake) package with `robot_talker.cpp` / `robot_listener.cpp` | This is a real custom pub/sub package, already built (`build/`, `install/` both present) |
| Evidence it worked | Bash history shows `colcon build` succeeding and `ros2 run robot_telemetry robot_talker` / `robot_listener` both running | Already covers the original Phase 0 "write and run your own package" goal |
| Gazebo / TurtleBot3 | Not installed — only a couple of Ignition math/cmake libraries pulled in as base-image dependencies | Genuine gap, still needs doing |
| GUI path | None configured — no DISPLAY env var, no X11 socket mount, not run with `--net=host` | Genuine gap, still needs doing |
| Architecture | Image is `linux/amd64`; your Mac is `aarch64` (confirmed via `docker info` / `docker image inspect`) | Running under Docker's emulation — fine for CLI work (proven), slower once Gazebo's physics loop is involved |
| Persistence | No bind mount — `docker inspect` shows empty `Mounts`/`Binds` | Risk: all work lives only in the container's writable layer and is lost if the container is removed — fix this first |

> **Fix persistence before doing anything else**
> 
> Your container was created without a bind mount (`docker inspect ros2_learning` shows `Mounts: []`, `Binds: None`). Everything in `~/ros2_ws` currently lives only inside that one container's internal filesystem. If it's ever accidentally removed (`docker rm`), that work is gone permanently. Step 0.1 below fixes this in about 10 minutes — do it first, before adding Gazebo on top.

- **2** — Real gaps remaining (persistence, Gazebo/GUI)

- **~2–4 hrs** — Estimated remaining Phase 0 work

- **0** — Need to redo from your prior work

---

## Step 0.1 — Make your existing work persistent

Goal: move `robot_telemetry` onto your Mac's real filesystem via a bind mount, so future containers can be recreated freely without losing anything.

- [ ] Create a folder on your Mac: mkdir -p ~/Desktop/Robotics-learning/ros2_ws/src
- [ ] Copy your existing package out of the old container: docker cp ros2_learning:/root/ros2_ws/src/robot_telemetry ~/Desktop/Robotics-learning/ros2_ws/src/
- [ ] Stop the old container but don't delete it yet, as a safety backup: docker stop ros2_learning
- [ ] Start a new container with a bind mount: docker run -dit --name ros2_dev -v ~/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws osrf/ros:humble-desktop bash
- [ ] Enter it: docker exec -it ros2_dev bash, then source /opt/ros/humble/setup.bash
- [ ] Rebuild fresh inside the new container: cd /root/ros2_ws && colcon build
- [ ] Source the new overlay (source install/setup.bash) and re-run robot_talker / robot_listener to confirm they still work
- [ ] Once confirmed, add 'source /opt/ros/humble/setup.bash' and 'source /root/ros2_ws/install/setup.bash' to the new container's ~/.bashrc so every new shell has them automatically

> **Checkpoint 0.1**
> 
> `~/Desktop/Robotics-learning/ros2_ws/src/robot_telemetry` exists and is visible from Finder/`ls` on your Mac directly (outside Docker), and rebuilds + runs identically inside the new `ros2_dev` container.

---

## Step 0.2 — Pick a GUI path for Gazebo/RViz

You'll need a visible window for Gazebo/RViz starting later this phase. XQuartz + raw X11 forwarding is the classic approach but is one of the most commonly broken setups specifically for Gazebo's OpenGL rendering — and you don't have XQuartz installed yet anyway. Recommended instead: a dedicated desktop-in-browser container (noVNC), which sidesteps X11 entirely.

- [ ] Pull a ROS2-Humble desktop-over-noVNC image: docker pull tiryoh/ros2-desktop-vnc:humble
- [ ] Run it, mapping the noVNC port and mounting the same workspace: docker run -d --name ros2_gui -p 6080:80 -v ~/Desktop/Robotics-learning/ros2_ws:/root/ros2_ws --shm-size=512m tiryoh/ros2-desktop-vnc:humble
- [ ] Open http://localhost:6080 in your Mac's browser and confirm a Linux desktop loads
- [ ] Open a terminal inside that browser desktop and run printenv ROS_DISTRO (should print humble)
- [ ] From that same terminal, cd /root/ros2_ws && colcon build to confirm it sees the same mounted workspace as ros2_dev

> **Checkpoint 0.2**
> 
> `http://localhost:6080` shows a working desktop in your browser, its terminal reports ROS2 Humble, and it can see and build your existing `robot_telemetry` package via the shared mounted folder.

---

## Step 0.3 — Install Gazebo + TurtleBot3

Run these inside the browser-desktop container's terminal (`ros2_gui`), not `ros2_dev` — that's where the GUI will actually render.

- [ ] sudo apt update
- [ ] sudo apt install ros-humble-gazebo-ros-pkgs -y
- [ ] sudo apt install ros-humble-turtlebot3 ros-humble-turtlebot3-msgs ros-humble-turtlebot3-simulations -y
- [ ] echo 'export TURTLEBOT3_MODEL=waffle' >> ~/.bashrc, then open a fresh terminal tab in the browser desktop
- [ ] Launch: ros2 launch turtlebot3_gazebo empty_world.launch.py
- [ ] Confirm the Gazebo window renders inside the browser desktop and shows the spawned robot
- [ ] In another terminal tab, run ros2 topic list and confirm /scan, /odom, /cmd_vel are all present

> **Checkpoint 0.3 — Phase 0 complete**
> 
> Gazebo renders inside the browser desktop with TurtleBot3 visibly spawned, and `/scan`, `/odom`, `/cmd_vel` are all live. This matches the original Phase 0 checkpoint — you're ready for Phase 1.

---

## Daily workflow going forward

### Two containers, two jobs

`ros2_dev` — plain terminal work, writing/building your own nodes (Phases 1, 5, 6). `ros2_gui` — anything that needs a visible window: Gazebo, RViz (Phases 1–4). Both mount the same `~/Desktop/Robotics-learning/ros2_ws` folder, so files you edit in one are instantly visible in the other.

### Start/stop to save resources

Stop containers when you're not actively working (`docker stop ros2_dev ros2_gui`) — this is the actual fix for the "consuming extra resources" concern, and costs nothing to redo: `docker start ros2_dev` / `docker start ros2_gui` brings them right back with everything intact, because the workspace lives on your Mac's disk now, not inside the container.

## Troubleshooting

### Browser desktop at :6080 is black or won't load

Usually a shared-memory limit — recreate the container with a larger `--shm-size` (try `1g`). Otherwise check `docker logs ros2_gui` for the actual error before troubleshooting blindly.

### Gazebo is noticeably slow / low frame rate

Expected, not a misconfiguration — you're running an `amd64` image emulated on Apple Silicon. Usable for learning Nav2/costmap behavior; if it becomes genuinely blocking later, that's the point to revisit a native-arm64 path (e.g. Fusion/UTM VM) rather than fight the emulation further.

### Port 6080 already in use

Map a different host port instead, e.g. `-p 6081:80`, then open `http://localhost:6081`.

### Worried about losing work again

As long as you only ever edit files under the mounted `~/Desktop/Robotics-learning/ros2_ws` folder, you can delete and recreate either container at any time with zero data loss — that's the entire point of Step 0.1's fix.

---

Supersedes the earlier VM-based version of this canvas. Once Checkpoint 0.3 is hit, return to the **warehouse-amr-execution-plan** canvas's Phase 1 to continue — it already assumes ROS2 + Gazebo + TurtleBot3 are working, regardless of whether that's a VM or Docker underneath.
