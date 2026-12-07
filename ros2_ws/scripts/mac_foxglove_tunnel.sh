#!/usr/bin/env bash
# Run on the MAC (not in the container). Forwards localhost:8765 -> foxglove_bridge inside ros2_gui.
# Then in Foxglove: Open connection -> Foxglove WebSocket -> ws://localhost:8765
export DOCKER_HOST=unix://$HOME/.rd/docker.sock
pkill -f "socat TCP-LISTEN:8765" 2>/dev/null
nohup /opt/homebrew/bin/socat TCP-LISTEN:8765,reuseaddr,fork \
  EXEC:"$HOME/.rd/bin/docker exec -i ros2_gui socat STDIO TCP\:127.0.0.1\:8765" >/tmp/mac_socat.log 2>&1 &
echo "tunnel up on localhost:8765"
