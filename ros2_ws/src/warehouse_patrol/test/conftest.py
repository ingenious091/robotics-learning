import sys
from pathlib import Path

# Lets `python3 -m pytest src/warehouse_patrol/test` work without sourcing the colcon overlay.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
