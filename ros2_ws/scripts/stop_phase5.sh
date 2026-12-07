#!/usr/bin/env bash
# Stop everything the Phase 4/5 stack and your patrol node started (sim, Nav2, Foxglove, launch files,
# patrol node, monitors, the nav2_light RViz window). Use it before testing `ros2 launch warehouse_patrol patrol.launch.py`
# from cold, or whenever two stacks seem to be fighting.
#
#   docker exec ros2_arm /root/ros2_ws/scripts/stop_phase5.sh
#
# Run it as root (no `-u ubuntu`): processes started as root can only be killed by root, and root can
# kill processes owned by ubuntu too. Exits 1 and lists the survivors (PID, owner, command) if anything is left.
#
# Kept as a script file on purpose: `pkill -f` from a one-off `bash -c '...'` would match (and kill)
# its own command line.
PAT="[p]atrol_node|[p]atrol_monitor|[f]ake_tb3_sim|[c]omponent_container|[f]oxglove_bridge|[r]os2 launch|[r]viz2.*nav2_light"

pids=$(pgrep -f "$PAT" | grep -vx "$$")
[ -n "$pids" ] && kill -9 $pids 2>/dev/null
sleep 1

left=$(pgrep -f "$PAT" | grep -vx "$$")
if [ -n "$left" ]; then
  echo "phase5 stop: NOT everything stopped. Leftover processes:" >&2
  ps -o pid,user,args -p "$(echo "$left" | paste -sd, -)" >&2
  echo "If the owner is root, rerun as root: docker exec ros2_arm /root/ros2_ws/scripts/stop_phase5.sh" >&2
  exit 1
fi
echo "phase5 stack stopped (no leftover processes)"
