import { useEffect } from "react";

export type ToastMessage = {
  id: string;
  type: "success" | "error" | "info";
  message: string;
};

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div
      style={{
        position: "fixed",
        bottom: "1.5rem",
        right: "1.5rem",
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        gap: "0.5rem",
        maxWidth: 360,
      }}
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, 3500);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  const bgColor =
    toast.type === "success"
      ? "#3FAE7C"
      : toast.type === "error"
      ? "#E2685E"
      : "#5B7FEF";

  return (
    <div
      style={{
        background: "#F5F6FB",
        color: "#2A2D3A",
        padding: "0.75rem 1rem",
        borderRadius: 14,
        boxShadow: "6px 6px 14px rgba(163, 168, 194, 0.4), -6px -6px 14px rgba(255, 255, 255, 0.8)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        fontSize: 13,
        fontWeight: 500,
        borderLeft: `4px solid ${bgColor}`,
      }}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          marginLeft: "0.75rem",
          opacity: 0.5,
          fontSize: 14,
        }}
      >
        ✕
      </button>
    </div>
  );
}
