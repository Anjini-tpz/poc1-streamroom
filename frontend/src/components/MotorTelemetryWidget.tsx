import { useEffect, useRef, useState } from "react";

export type MotorTelemetryData = {
  iu: number;
  iv: number;
  iw: number;
  time: number;
  theta: number;
  speed: number;
};

export function MotorTelemetryWidget({
  latestData,
}: {
  latestData?: MotorTelemetryData | null;
}) {
  const [simulated, setSimulated] = useState(false);
  const [currentData, setCurrentData] = useState<MotorTelemetryData>({
    iu: 0,
    iv: 0,
    iw: 0,
    time: 0,
    theta: 0,
    speed: 0,
  });

  const historyRef = useRef<{
    time: number[];
    speed: number[];
    theta: number[];
    iu: number[];
    iv: number[];
    iw: number[];
  }>({
    time: [],
    speed: [],
    theta: [],
    iu: [],
    iv: [],
    iw: [],
  });

  const speedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync latest incoming prop data or run simulator
  useEffect(() => {
    if (latestData && !simulated) {
      pushDataPoint(latestData);
    }
  }, [latestData, simulated]);

  // Simulation mode generator
  useEffect(() => {
    if (!simulated) return;
    let t = 0;
    const interval = setInterval(() => {
      t += 50;
      const speed = 1500 + Math.sin(t / 400) * 800 + (Math.random() - 0.5) * 50;
      const theta = (t * 0.5) % 360;
      const iu = Math.sin(t / 100) * 15;
      const iv = Math.sin(t / 100 + (2 * Math.PI) / 3) * 15;
      const iw = Math.sin(t / 100 + (4 * Math.PI) / 3) * 15;

      pushDataPoint({ iu, iv, iw, time: t, theta, speed });
    }, 50);

    return () => clearInterval(interval);
  }, [simulated]);

  function pushDataPoint(d: MotorTelemetryData) {
    setCurrentData(d);
    const h = historyRef.current;
    h.time.push(d.time);
    h.speed.push(d.speed);
    h.theta.push(d.theta);
    h.iu.push(d.iu);
    h.iv.push(d.iv);
    h.iw.push(d.iw);

    // Keep sliding window of 80 data points
    if (h.time.length > 80) {
      h.time.shift();
      h.speed.shift();
      h.theta.shift();
      h.iu.shift();
      h.iv.shift();
      h.iw.shift();
    }

    drawSpeedChart();
    drawCurrentChart();
  }

  // Render Canvas 1: Speed & Shaft Angle vs Time
  function drawSpeedChart() {
    const canvas = speedCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const h = historyRef.current;
    if (h.time.length < 2) return;

    // Draw Gridlines
    ctx.strokeStyle = "rgba(107, 112, 128, 0.15)";
    ctx.lineWidth = 1;
    for (let y = 20; y < height; y += 25) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Draw Speed (Blue Line)
    const maxSpeed = 4000;
    ctx.strokeStyle = "#5B7FEF";
    ctx.lineWidth = 2;
    ctx.beginPath();
    h.speed.forEach((s, idx) => {
      const x = (idx / (h.speed.length - 1)) * width;
      const y = height - (s / maxSpeed) * (height - 20) - 10;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw Theta (Amber Line)
    ctx.strokeStyle = "#E0A73E";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    h.theta.forEach((th, idx) => {
      const x = (idx / (h.theta.length - 1)) * width;
      const y = height - (th / 360) * (height - 20) - 10;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // Render Canvas 2: 3-Phase Currents (IU, IV, IW)
  function drawCurrentChart() {
    const canvas = currentCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const h = historyRef.current;
    if (h.time.length < 2) return;

    // Draw Zero Axis Line
    const midY = height / 2;
    ctx.strokeStyle = "rgba(107, 112, 128, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    const maxAmp = 30; // +/- 30A scale

    // Function to draw line
    const drawWave = (data: number[], color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      data.forEach((val, idx) => {
        const x = (idx / (data.length - 1)) * width;
        const y = midY - (val / maxAmp) * (midY - 10);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    drawWave(h.iu, "#5B7FEF"); // IU (Blue)
    drawWave(h.iv, "#E2685E"); // IV (Coral Red)
    drawWave(h.iw, "#3FAE7C"); // IW (Live Green)
  }

  // Calculate Speedometer radial gauge angle (-120deg to +120deg)
  const maxSpeed = 4000;
  const speedRatio = Math.min(1, Math.max(0, currentData.speed / maxSpeed));
  const gaugeDeg = -120 + speedRatio * 240;

  return (
    <div className="clay-card" style={{ marginTop: "1.5rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <div>
          <h2 className="font-display" style={{ margin: 0, fontSize: "1.3rem", color: "var(--ink)" }}>
            Motor Telemetry Dashboard
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: "var(--ink-muted)" }}>
            Real-time speed, shaft angle, and 3-phase electrical currents
          </p>
        </div>
        <button
          className={`btn ${simulated ? "violet" : "secondary"}`}
          onClick={() => setSimulated(!simulated)}
          style={{ fontSize: 12, padding: "0.35rem 0.75rem" }}
        >
          {simulated ? "Simulating Live Stream" : "Enable Telemetry Simulator"}
        </button>
      </div>

      {/* Speedometer Radial Gauge & Shaft Angle Dial Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1.25rem", marginBottom: "1.5rem" }}>
        {/* Speedometer Radial Gauge */}
        <div
          className="clay-well"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "1.5rem",
            position: "relative",
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Speedometer
          </span>

          {/* Gauge Dial Container */}
          <div style={{ position: "relative", width: 140, height: 110, marginTop: "0.75rem", display: "flex", justifyContent: "center" }}>
            {/* Background Arc */}
            <svg width="140" height="90" viewBox="0 0 140 90">
              <path
                d="M 15 80 A 55 55 0 1 1 125 80"
                fill="none"
                stroke="rgba(163, 168, 194, 0.35)"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <path
                d="M 15 80 A 55 55 0 1 1 125 80"
                fill="none"
                stroke="var(--signal-blue)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray="260"
                strokeDashoffset={260 - speedRatio * 260}
                style={{ transition: "stroke-dashoffset 120ms ease-out" }}
              />
            </svg>

            {/* Gauge Needle */}
            <div
              style={{
                position: "absolute",
                bottom: 10,
                width: 4,
                height: 50,
                background: "var(--alert-coral)",
                borderRadius: 2,
                transformOrigin: "bottom center",
                transform: `rotate(${gaugeDeg}deg)`,
                transition: "transform 120ms ease-out",
                boxShadow: "0 2px 4px rgba(0,0,0,0.3)",
              }}
            />
          </div>

          <div style={{ textAlign: "center", marginTop: "-0.5rem" }}>
            <span className="font-display" style={{ fontSize: "2rem", fontWeight: 700, color: "var(--ink)" }}>
              {Math.round(currentData.speed)}
            </span>
            <span className="mono" style={{ marginLeft: "0.3rem", fontSize: 12, color: "var(--ink-muted)" }}>
              RPM
            </span>
          </div>
        </div>

        {/* Shaft Rotation Dial */}
        <div
          className="clay-well"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "1.5rem",
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Shaft Angle
          </span>

          <div
            style={{
              position: "relative",
              width: 100,
              height: 100,
              borderRadius: "50%",
              background: "var(--clay-surface)",
              boxShadow: "var(--shadow-clay-raised)",
              marginTop: "0.75rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 6,
                height: 42,
                background: "var(--signal-violet)",
                borderRadius: 3,
                transformOrigin: "bottom center",
                transform: `rotate(${currentData.theta}deg)`,
                transition: "transform 120ms ease-out",
              }}
            />
          </div>

          <div style={{ textAlign: "center", marginTop: "0.75rem" }}>
            <span className="font-display" style={{ fontSize: "1.6rem", fontWeight: 700, color: "var(--ink)" }}>
              {currentData.theta.toFixed(1)}°
            </span>
          </div>
        </div>
      </div>

      {/* Two Real-Time Telemetry Canvas Graphs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.25rem" }}>
        {/* Graph 1: Speed & Angle vs Time */}
        <div className="clay-well" style={{ padding: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink)" }}>Speed (RPM) & Angle (°)</span>
            <div style={{ display: "flex", gap: "0.75rem", fontSize: 11, fontWeight: 600 }}>
              <span style={{ color: "#5B7FEF" }}>● Speed</span>
              <span style={{ color: "#E0A73E" }}>● Angle</span>
            </div>
          </div>
          <canvas ref={speedCanvasRef} width={360} height={130} style={{ width: "100%", height: 130 }} />
        </div>

        {/* Graph 2: 3-Phase Electrical Currents (IU, IV, IW) */}
        <div className="clay-well" style={{ padding: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink)" }}>3-Phase Current (A)</span>
            <div style={{ display: "flex", gap: "0.6rem", fontSize: 11, fontWeight: 600 }}>
              <span style={{ color: "#5B7FEF" }}>● IU</span>
              <span style={{ color: "#E2685E" }}>● IV</span>
              <span style={{ color: "#3FAE7C" }}>● IW</span>
            </div>
          </div>
          <canvas ref={currentCanvasRef} width={360} height={130} style={{ width: "100%", height: 130 }} />
        </div>
      </div>
    </div>
  );
}
