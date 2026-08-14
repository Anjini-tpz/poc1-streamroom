#!/usr/bin/env python3
import asyncio
import json
import math
import os
import socket
import sys
import time

try:
    import websockets
except ImportError:
    import subprocess
    subprocess.check_call([sys.executable, "-m", "pip", "install", "websockets"])
    import websockets

SV_ADDRESS = os.environ.get("MOTOR_SERVER_HOST", "localhost")
SV_PORT = int(os.environ.get("MOTOR_SERVER_PORT", "5000"))
GATEWAY_WS_URL = os.environ.get("GATEWAY_WS_URL", "ws://localhost:8081/media")
STREAM_ID = os.environ.get("STREAM_ID", "simulated-motor-stream")

async def run_motor_bridge():
    print(f"==> Starting Motor Telemetry Bridge (Target Stream: {STREAM_ID})")
    
    # Try connecting to physical motor TCP socket, fallback to simulation mode
    tcp_socket = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(2.0)
        s.connect((SV_ADDRESS, SV_PORT))
        tcp_socket = s
        print(f"==> Connected to physical Motor TCP Socket at {SV_ADDRESS}:{SV_PORT}")
    except Exception as e:
        print(f"==> Motor TCP Socket unavailable ({e}). Running in Telemetry Simulator mode!")

    async with websockets.connect(f"{GATEWAY_WS_URL}?token=mock") as ws:
        print("==> Connected to Gateway WebSocket broadcast channel")
        
        t_ms = 0
        buf = ""
        while True:
            await asyncio.sleep(0.05)
            t_ms += 50
            
            if tcp_socket:
                try:
                    raw = tcp_socket.recv(128).decode("utf-8")
                    buf += raw
                    if "\n" in buf:
                        lines = buf.split("\n")
                        buf = lines[-1]
                        line = lines[-2].strip()
                        parts = line.split(",")
                        if len(parts) >= 15:
                            payload = {
                                "type": "motor_telemetry",
                                "stream_id": STREAM_ID,
                                "iu": float(parts[8]),
                                "iv": float(parts[9]),
                                "iw": float(parts[10]),
                                "time": float(parts[12]),
                                "theta": float(parts[13]),
                                "speed": float(parts[14]),
                            }
                            await ws.send(json.dumps(payload))
                            continue
                except Exception:
                    pass

            # Simulation fallback payload matching motor.py values
            speed = 1800.0 + math.sin(t_ms / 400.0) * 900.0
            theta = (t_ms * 0.6) % 360.0
            iu = math.sin(t_ms / 100.0) * 16.5
            iv = math.sin(t_ms / 100.0 + (2 * math.pi / 3)) * 16.5
            iw = math.sin(t_ms / 100.0 + (4 * math.pi / 3)) * 16.5
            
            payload = {
                "type": "motor_telemetry",
                "stream_id": STREAM_ID,
                "iu": round(iu, 2),
                "iv": round(iv, 2),
                "iw": round(iw, 2),
                "time": float(t_ms),
                "theta": round(theta, 1),
                "speed": round(speed, 1),
            }
            await ws.send(json.dumps(payload))

if __name__ == "__main__":
    asyncio.run(run_motor_bridge())
