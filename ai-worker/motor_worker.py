#!/usr/bin/env python3
"""
POC1 AI Worker — Motor Telemetry Streaming Engine
Runs inside the AI Pod container. Consumes motor data streams (TCP socket or simulation)
and streams real-time telemetry JSON packets over Gateway WebSockets back to Participant Users.
"""

import asyncio
import json
import math
import os
import socket
import sys
import time

try:
    import requests
    import websockets
except ImportError:
    import subprocess
    subprocess.check_call([sys.executable, "-m", "pip", "install", "requests", "websockets"])
    import requests
    import websockets

# Configuration from Environment Variables inside AI Pod Container
DJANGO_LIST_URL = os.environ.get("DJANGO_LIST_URL", "http://backend:8000/api/streams/list/?status=live")
GATEWAY_WS_URL = os.environ.get("GATEWAY_WS_URL", "ws://gateway:8081/media")
SERVICE_API_KEY = os.environ.get("SERVICE_API_KEY", "")
MOTOR_HOST = os.environ.get("MOTOR_HOST", "127.0.0.1")
MOTOR_PORT = int(os.environ.get("MOTOR_PORT", "5000"))

print("========================================================")
print(" POC1 AI Pod Motor Telemetry Streaming Engine Initialized")
print(f" Target Gateway: {GATEWAY_WS_URL}")
print(f" Django List URL: {DJANGO_LIST_URL}")
print("========================================================")

def get_active_streams():
    """Fetch active participant streams from Django Backend control plane."""
    try:
        headers = {}
        if SERVICE_API_KEY:
            headers["X-Service-Key"] = SERVICE_API_KEY
        resp = requests.get(DJANGO_LIST_URL, headers=headers, timeout=3.0)
        if resp.status_code == 200:
            data = resp.json()
            return [s["id"] for s in data.get("streams", [])]
    except Exception as e:
        print(f"[AI Pod] Query Django active streams warning: {e}")
    return []

async def motor_stream_loop():
    """Main telemetry loop inside AI Pod container."""
    tcp_socket = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(1.5)
        s.connect((MOTOR_HOST, MOTOR_PORT))
        tcp_socket = s
        print(f"[AI Pod] Connected to physical Motor TCP Socket at {MOTOR_HOST}:{MOTOR_PORT}")
    except Exception:
        print("[AI Pod] Physical Motor TCP Socket offline — Running internal AI Pod Motor Simulation Engine")

    t_ms = 0
    raw_buffer = ""

    while True:
        try:
            async with websockets.connect(f"{GATEWAY_WS_URL}?token=service_ai_pod") as ws:
                print("[AI Pod] Established WSS connection to Gateway container")
                
                while True:
                    await asyncio.sleep(0.04) # ~25 FPS telemetry stream
                    t_ms += 40

                    # Discover active participant stream IDs
                    streams = get_active_streams()
                    target_stream_ids = streams if streams else ["simulated-participant-stream"]

                    telemetry_payload = None

                    # If TCP socket available, parse motor.py CSV format
                    if tcp_socket:
                        try:
                            chunk = tcp_socket.recv(128).decode("utf-8")
                            raw_buffer += chunk
                            if "\n" in raw_buffer:
                                lines = raw_buffer.split("\n")
                                raw_buffer = lines[-1]
                                line = lines[-2].strip()
                                parts = line.split(",")
                                if len(parts) >= 15:
                                    telemetry_payload = {
                                        "iu": float(parts[8]),
                                        "iv": float(parts[9]),
                                        "iw": float(parts[10]),
                                        "time": float(parts[12]),
                                        "theta": float(parts[13]),
                                        "speed": float(parts[14]),
                                    }
                        except Exception:
                            pass

                    # Internal AI Pod simulation fallback (matching motor.py math)
                    if not telemetry_payload:
                        speed = 1800.0 + math.sin(t_ms / 350.0) * 950.0 + (math.sin(t_ms / 50.0) * 40.0)
                        theta = (t_ms * 0.72) % 360.0
                        iu = math.sin(t_ms / 90.0) * 18.0
                        iv = math.sin(t_ms / 90.0 + (2 * math.pi / 3)) * 18.0
                        iw = math.sin(t_ms / 90.0 + (4 * math.pi / 3)) * 18.0

                        telemetry_payload = {
                            "iu": round(iu, 2),
                            "iv": round(iv, 2),
                            "iw": round(iw, 2),
                            "time": float(t_ms),
                            "theta": round(theta, 1),
                            "speed": round(speed, 1),
                        }

                    # Broadcast payload to active participant stream channels
                    for sid in target_stream_ids:
                        pkt = {
                            "type": "motor_telemetry",
                            "stream_id": sid,
                            **telemetry_payload
                        }
                        await ws.send(json.dumps(pkt))

        except Exception as e:
            print(f"[AI Pod] WSS connection retry in 2s: {e}")
            await asyncio.sleep(2.0)

if __name__ == "__main__":
    asyncio.run(motor_stream_loop())
