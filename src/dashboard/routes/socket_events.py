"""
SocketIO event handlers for the IIoT IDS dashboard.

Client-emitted events:
  connect     — standard connection log
  disconnect  — standard disconnect log

Server-emitted events (from api.py and app.py):
  alert       — new InfluxDB alert (from background poller in app.py)
  sim_log     — simulator subprocess stdout line
  det_log     — detector subprocess stdout line
"""

from flask_socketio import SocketIO
from loguru import logger


def register_socket_events(socketio: SocketIO) -> None:

    @socketio.on("connect")
    def on_connect():
        logger.debug("Dashboard client connected")

    @socketio.on("disconnect")
    def on_disconnect():
        logger.debug("Dashboard client disconnected")
