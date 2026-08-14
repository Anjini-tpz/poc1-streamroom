export type SignalState = "live" | "reconnecting" | "stopped" | "idle";

export function ClaySignalLight({
  state,
  label,
}: {
  state: SignalState;
  label?: string;
}) {
  const color =
    state === "live"
      ? "#3FAE7C"
      : state === "reconnecting"
      ? "#E0A73E"
      : state === "stopped"
      ? "#E2685E"
      : "#6B7080";

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
      <div
        style={{
          width: 20,
          height: 20,
          borderRadius: "50%",
          background: "var(--clay-surface-sunken)",
          boxShadow: "inset 2px 2px 4px rgba(163,168,194,0.4), inset -2px -2px 4px rgba(255,255,255,0.7)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            backgroundColor: color,
            boxShadow: `0 0 8px ${color}`,
            animation: state === "live" ? "clay-pulse 2.4s infinite ease-in-out" : "none",
          }}
        />
      </div>
      {label && <span style={{ fontWeight: 600, fontSize: 13, color: color }}>{label}</span>}
      <style>{`
        @keyframes clay-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.65; transform: scale(0.92); }
        }
      `}</style>
    </div>
  );
}
