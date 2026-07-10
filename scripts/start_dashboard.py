"""
Single-command launcher for the IIoT IDS interactive dashboard.

Usage:
    conda activate dt-security
    cd ~/Documents/dt_security
    python scripts/start_dashboard.py

Opens: http://localhost:5050
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from config.settings import FLASK_PORT, FLASK_DEBUG
from src.dashboard.app import create_app, socketio
from loguru import logger

logger.remove()
logger.add(sys.stderr, level="INFO", format="<green>{time:HH:mm:ss}</green> | <level>{message}</level>")

app = create_app()

logger.info(f"IIoT IDS Dashboard starting on http://localhost:{FLASK_PORT}")
logger.info("Press Ctrl+C to stop.")

socketio.run(app, host="0.0.0.0", port=FLASK_PORT, debug=FLASK_DEBUG, use_reloader=False, allow_unsafe_werkzeug=True)
