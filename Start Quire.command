#!/bin/sh
# Double-click to start Quire on this Mac. It also connects Claude Code, Codex and local AI.
cd "$(dirname "$0")" && exec python3 tools/quire_bridge.py --open
