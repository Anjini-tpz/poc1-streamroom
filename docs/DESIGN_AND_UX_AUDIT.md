# POC1 Streaming — Claymorphism Design Prompt & UX Audit

This document contains the official Claymorphism Design System, Build Prompts, and UX Audit findings for **POC1 Streaming**.

---

## PART 1 — Claymorphism Design System & Prompts

### 1.1 Design Direction

Claymorphism reads as soft, tactile, dimensional — surfaces that look pressed out of matte clay, with dual soft shadows (light source top-left) instead of hard drop shadows or glassmorphism blur. That softness is a deliberate counterweight here: this is a live exam/assessment monitoring tool (live video grids, status lights, session tokens), which left alone reads cold and surveillance-like. Clay softens it without hiding the fact that it's a serious operational tool.

**Grounding:** The subject is *live signal* — a stream that is either flowing or not, watched by someone whose job is to know the difference at a glance. Every screen makes "is this live, and is it healthy" legible in under a second.

### 1.2 Design Tokens

**Color Palette**:
- `clay-base`: `#E9EBF3` (App background, soft cool putty)
- `clay-surface`: `#F5F6FB` (Card/panel surface, slightly raised)
- `clay-surface-sunken`: `#DFE1EC` (Inset areas, inputs, wells)
- `ink`: `#2A2D3A` (Primary text, deep slate)
- `ink-muted`: `#6B7080` (Secondary text, labels)
- `signal-blue`: `#5B7FEF` (Primary action, participant identity, links)
- `signal-violet`: `#8A6FEA` (Admin identity, admin-only actions)
- `live-green`: `#3FAE7C` (Live/active/success state)
- `alert-coral`: `#E2685E` (Stop/error/deactivate state)
- `warn-amber`: `#E0A73E` (Pending/reconnecting state)

**Shadow System**:
- **Raised Surface (Level 1)**:
  ```css
  box-shadow: 8px 8px 16px rgba(163, 168, 194, 0.45), -8px -8px 16px rgba(255, 255, 255, 0.85);
  ```
- **Pressed / Inset State**:
  ```css
  box-shadow: inset 4px 4px 8px rgba(163, 168, 194, 0.4), inset -4px -4px 8px rgba(255, 255, 255, 0.7);
  ```
- **Border Radii**: `28px` cards, `18px` buttons/inputs, `999px` pills and status dots.

**Typography**:
- **Display**: Google Font `Outfit` (rounded geometric sans, titles & live count)
- **Body**: Google Font `Manrope` (UI labels, body, table content)
- **Utility/Mono**: Google Font `JetBrains Mono` (Stream IDs, Emp IDs, sequence numbers, tokens)

---

### 1.3 Signature Component — Clay Signal Light

A circular clay well with a solid color indicator light embedded inside:
- **Green + Breathing Pulse (2.4s)**: Stream Live & Healthy
- **Amber + Still**: Connecting / Reconnecting
- **Coral + Still**: Stopped / Stream Dropped / Error
- **Grey + Still**: Idle / Offline

---

## PART 2 — UX Audit & Actionable Plan

### 2.1 Auth & Session Improvements
1. **Silent JWT Token Refresh**: Automatically trigger refresh before 15m token expiry without interrupting active video streams.
2. **24h Session Expiry Warning**: Display toast warning 5m prior to total refresh token expiration.
3. **Format Hinting**: Input label explicitly states "Username or Employee ID (e.g. admin or EMP001)".

### 2.2 Participant Flow Improvements
1. **Multi-step Progress Feedback**: Display step-by-step progress ("Registering… Creating stream… Connecting…") during stream start.
2. **Automatic WSS Reconnection**: Handle network drops gracefully with backoff and an amber "Reconnecting…" signal light.
3. **Permission Denial Guidance**: Provide direct browser permission unblock links when camera/mic access is denied.

### 2.3 Admin Flow Improvements
1. **Default Muted Audio & Audio Meters**: Default grid audio to muted with per-tile mute toggles and visual audio meters.
2. **Single-Tile Zoom / Focus View**: Click any grid tile to expand it full-screen with audio unmuted.
3. **Stream Tile Actions**: Add per-tile action menu (Force Stop Stream, Flag Participant).
4. **Deactivation Confirmation**: Require confirmation modal before deactivating a user account.
5. **Grid Capacity Pagination**: Cap visible grid tiles (e.g. 12 per page) with search and pagination controls.

---

## PART 3 — Implementation Roadmap

- **Phase 1**: Core Resilience & Security Fixes (WSS Reconnection, Silent Refresh, Default Mute, Deactivation Modal).
- **Phase 2**: Admin Enhancements & UX Feedback (Tile Expansion, Multi-step Progress, Capacity Pagination).
- **Phase 3**: Complete Claymorphism Visual Redesign (`clay-base`, Dual Soft Shadows, Signal Light Component, Outfit & Manrope fonts).
