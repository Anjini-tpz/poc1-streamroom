# POC1 Streaming — Comprehensive Pages Guide & Detailed Flow Diagram

This document provides a complete specification of all user interface pages, components, displayed data, interactive controls, and an end-to-end operational flow diagram for **POC1 Streaming**.

---

## 1. Page Matrix Overview

| Route | Component File | Access Requirement | Purpose | Key Information Displayed |
|---|---|---|---|---|
| `/login` | [`LoginPage.tsx`](file:///home/vedya_test/vedya_release/poc1-streamroom/frontend/src/pages/LoginPage.tsx) | Public (Unauthenticated) | User authentication | Login form, error alerts, system branding |
| `/` | [`JoinPage.tsx`](file:///home/vedya_test/vedya_release/poc1-streamroom/frontend/src/pages/JoinPage.tsx) | Authenticated (`participant` or `admin`) | Media streaming dashboard | Local camera/mic preview, device selectors, user status bar |
| `/admin` | [`AdminPage.tsx`](file:///home/vedya_test/vedya_release/poc1-streamroom/frontend/src/pages/AdminPage.tsx) | Authenticated (`admin` role only) | Admin monitor & user management | Multi-stream decode grid, user registration form, registered users table |
| *Modal* | [`ChangePasswordModal.tsx`](file:///home/vedya_test/vedya_release/poc1-streamroom/frontend/src/components/ChangePasswordModal.tsx) | Authenticated | Password self-service | Current password, new password inputs, status messages |

---

## 2. Detailed Page & Component Breakdown

### A. Login Page (`/login`)
- **File**: `frontend/src/pages/LoginPage.tsx`
- **Access**: Public. If an authenticated user accesses `/login`, they are automatically redirected to `/` (Participant) or `/admin` (Admin).
- **Design Aesthetic**: Modern dark mode with glassmorphism backdrop (`backdrop-filter: blur(12px)`).
- **Displayed Information**:
  - App Branding: `POC1 STREAMING`
  - Title: `Sign In`
  - Subtitle: `Enter your credentials to continue`
  - Security Notice: `Accounts are managed by administrators`
- **Interactive Controls & Inputs**:
  - `Username or Employee ID`: Input field accepting either username (e.g. `admin`) or Employee ID (e.g. `EMP001`).
  - `Password`: Masked password input field (min 8 chars).
  - `Sign In` Button: Submits credentials to `POST /api/auth/login/`. Displays loading state (`Signing in…`) while processing.
- **Error Handling**: Displays styled red error callout for invalid credentials or deactivated accounts.

---

### B. Participant Page (`/`)
- **File**: `frontend/src/pages/JoinPage.tsx`
- **Access**: Protected by `<ProtectedRoute>`. Requires an active session.
- **Displayed Information**:
  - **Header Bar**:
    - System Title: `POC1 STREAMING`
    - Logged In User Status: `Logged in as Display Name (participant · EMP001)`
    - Header Actions: `Change Password` button, `Sign Out` button
    - Admin Shortcut: `Open Admin (view all)` (visible to admin users)
  - **Page Header**:
    - Title: `Participant`
    - Subtitle: `Separate camera / mic permissions, multi-device (incl. virtual cams), and screen share. WebCodecs VP8+Opus.`
  - **Device Configuration Panel**:
    - Camera Select Dropdown (Lists all connected video devices)
    - Microphone Select Dropdown (Lists all connected audio devices)
    - Source Toggles: `Allow camera`, `Allow microphone`, `Share screen`
    - Permission Status Indicator: `cam_perm` and `mic_perm` states
  - **Live Preview Panel**:
    - HTML5 Video element decoding local stream preview
    - `Display name` optional input field
    - `Start stream` / `Stop stream` button with progress indicator (`Registering session…` → `Creating stream…` → `Connecting to gateway…`)
    - Reconnection Status Indicator: Amber `Reconnecting…` badge with backoff retry logic
  - **Motor Telemetry Dashboard Widget** ([`MotorTelemetryWidget.tsx`](file:///home/vedya_test/vedya_release/poc1-streamroom/frontend/src/components/MotorTelemetryWidget.tsx)):
    - **Digital Speedometer Radial Gauge**: Animated arc displaying 0 - 4000 RPM velocity in Outfit font.
    - **Shaft Rotation Angle Dial**: Rotating tactile clay dial depicting live `theta` angle (`°`).
    - **Speed & Shaft Angle Time-Series Chart**: Real-time Canvas line chart tracking Speed (RPM) and Shaft Angle (°) over time (`msec`).
    - **3-Phase Electrical Current Waveform Chart**: Real-time Canvas multi-color plot tracking Phase U (`iu`), Phase V (`iv`), and Phase W (`iw`) in Amperes (`A`).
    - **AI Pod Stream Connection**: Receives live `motor_telemetry` WebSocket frames generated from inside the `ai-worker` container (parsing `motor.py` CSV stream).
- **Interactive Controls**:
  - `Enable Camera / Enable Mic` Buttons
  - `Start Streaming` Button: Registers session (`POST /api/session/`), creates stream (`POST /api/streams/`), establishes WebSocket to Gateway (`/media`), and encodes/publishes VP8+Opus packets at 30 FPS.
  - `Stop Streaming` Button: Terminates publisher, closes WebSocket, and notifies backend (`POST /api/streams/<id>/stop/`).

---

### C. Admin Dashboard (`/admin`)
- **File**: `frontend/src/pages/AdminPage.tsx`
- **Access**: Protected by `<ProtectedRoute requiredRole="admin">`. Denies access to non-admin users.
- **Displayed Information**:
  - **Header Bar**:
    - System Title: `POC1 ADMIN`
    - Logged In User Status: `Logged in as Admin (admin · EMP-ADMIN)`
    - Header Actions: `Change Password` button, `Sign Out` button
  - **Action & Connection Bar**:
    - Connection Status Indicator: `WSS connected` / `disconnected`
    - Active Stream Metrics: `live API count`, `active tile count`
    - `Connect as Admin` / `Disconnect` Button
    - `Manage Users` Toggle Button (expands User Management Panel)
  - **User Management Panel (Collapsible)**:
    - **Add User Form**:
      - `Username *` (Input field)
      - `Emp ID (e.g. EMP001)` (Input field for employee ID)
      - `Password (min 8 chars) *` (Masked input)
      - `Email (optional)` (Email input)
      - `Role Select`: `Participant` or `Admin`
      - `+ Add User` Button: Submits to `POST /api/auth/register/`
    - **Registered Users Table**:
      - `Username`: User name + `(you)` badge for current user
      - `Emp ID`: Monospace employee ID string (e.g. `EMP101`)
      - `Role`: Green badge for `admin`, neutral badge for `participant`
      - `Status`: Green `Active` or Red `Inactive` text
      - `Joined`: Formatted registration date
      - `Actions`:
        - `Reset Password`: Opens inline password entry field + `Save` button (`PATCH /api/auth/users/<id>/`)
        - `Deactivate / Activate`: Toggles account status (`PATCH /api/auth/users/<id>/`)
  - **Live Stream Grid**:
    - Displays canvas tile per live stream in the system.
    - Tile Header: Stream Publisher Identity & Display Name
    - Tile Footer: Live sequence number (`seq 1420`)
    - Decodes incoming VP8 video frames via `VideoDecoder` and Opus audio via `AudioContext` at 30 FPS.

---

### D. Change Password Modal Component
- **File**: `frontend/src/components/ChangePasswordModal.tsx`
- **Trigger**: Click `Change Password` in top header bar on `/` or `/admin`.
- **Displayed Information**:
  - Modal Title: `Change Password`
  - Current Password input field
  - New Password input field (min 8 chars)
  - Confirm New Password input field
  - Success message / Error callout banner
- **Actions**:
  - `Cancel` Button: Closes modal dialog.
  - `Update Password` Button: Posts to `POST /api/auth/change-password/`. On success, updates user credentials and closes modal.

---

## 3. Comprehensive End-to-End Operational Flow Diagram

```mermaid
flowchart TD
  subgraph AuthFlow [1. User Authentication & Routing]
    Start([User opens https://10.241.37.224/]) --> CheckAuth{Is User Authenticated?}
    CheckAuth -- No --> RedirectLogin[Redirect to /login]
    RedirectLogin --> EnterCreds[User enters Username / Emp ID + Password]
    EnterCreds --> PostLogin["POST /api/auth/login/"]
    PostLogin -- Success --> SetCookies["Set HttpOnly Cookies:<br/>access_token (15m)<br/>refresh_token (24h)<br/>csrftoken"]
    PostLogin -- Invalid --> ShowError[Show Error Alert]
    SetCookies --> CheckRole{User Group Role?}
    CheckAuth -- Yes --> CheckRole
  end

  subgraph ParticipantFlow [2. Participant Streaming Room /]
    CheckRole -- "participant" --> ParticipantPage["Participant UI (/)"]
    ParticipantPage --> SelectDevices[Select Camera / Microphone / Screen Share]
    SelectDevices --> LocalPreview[Render Local Media Canvas Preview]
    LocalPreview --> ClickStart[Click 'Start Streaming']
    ClickStart --> CreateSession["POST /api/session/<br/>(role=participant)"]
    CreateSession --> CreateStream["POST /api/streams/<br/>(identity)"]
    CreateStream --> RecvToken[Receive Stream ID + Gateway WSS JWT]
    RecvToken --> ConnectWSS["Connect WSS /media?token=JWT"]
    ConnectWSS --> StreamLoop["Encode & Publish VP8+Opus @ 30 FPS<br/>XADD to Redis Stream stream:frames:id"]
    StreamLoop --> ClickStop[Click 'Stop Streaming']
    ClickStop --> StopStream["POST /api/streams/<stream_id>/stop/"]
  end

  subgraph AdminFlow [3. Admin Dashboard & Monitor /admin]
    CheckRole -- "admin" --> AdminPage["Admin Dashboard (/admin)"]
    AdminPage --> ActionChoice{Admin Action?}

    ActionChoice -- Monitor Streams --> ClickConnect[Click 'Connect as Admin']
    ClickConnect --> GetAdminToken["POST /api/admin/subscribe-token/"]
    GetAdminToken --> ConnectAdminWSS["Connect WSS /media?token=JWT"]
    ConnectAdminWSS --> SendSubAll["Send WebSocket: { type: 'subscribe_all' }"]
    SendSubAll --> DecodeGrid["Decode VP8 Video + Opus Audio Grid @ 30 FPS"]

    ActionChoice -- User Management --> ClickUserMgmt[Click 'Manage Users']
    ClickUserMgmt --> UserAction{Management Task}
    
    UserAction -- Add User --> FillUserForm["Fill Username, Emp ID, Password, Role"]
    FillUserForm --> PostRegister["POST /api/auth/register/"]
    PostRegister --> ReloadUsers[Reload User List Table]

    UserAction -- Reset Password --> ClickResetPwd[Click 'Reset Password' on User Row]
    ClickResetPwd --> EnterNewPwd[Type New Password & Click Save]
    EnterNewPwd --> PatchPwd["PATCH /api/auth/users/<id>/"]
    PatchPwd --> ReloadUsers

    UserAction -- Toggle Status --> ClickToggle[Click 'Deactivate / Activate']
    ClickToggle --> PatchStatus["PATCH /api/auth/users/<id>/"]
    PatchStatus --> ReloadUsers
  end

  subgraph PasswordSelfService [4. Self-Service Password Change]
    HeaderBtn[Click 'Change Password' in Header Bar] --> OpenModal[Open ChangePasswordModal]
    OpenModal --> SubmitChange["Fill Current Pwd + New Pwd → POST /api/auth/change-password/"]
    SubmitChange --> FreshCookies[Issue Fresh Access/Refresh Cookies]
  end

  ParticipantPage -.-> HeaderBtn
  AdminPage -.-> HeaderBtn
```

---

## 4. REST API Endpoint Mapping Summary

| API Endpoint | HTTP Method | Initiated From Component | Access Requirement | Function |
|---|---|---|---|---|
| `/api/auth/login/` | `POST` | `LoginPage.tsx` | Public | Authenticate user & set cookies |
| `/api/auth/logout/` | `POST` | Header (`JoinPage`/`AdminPage`) | Authenticated | Clear auth cookies & log out |
| `/api/auth/refresh/` | `POST` | `AuthContext.tsx` / `api.ts` | Public (Refresh Cookie) | Renew expired access token |
| `/api/auth/me/` | `GET` | `AuthContext.tsx` | Authenticated | Fetch profile + emp_id |
| `/api/auth/change-password/` | `POST` | `ChangePasswordModal.tsx` | Authenticated | User changes own password |
| `/api/auth/register/` | `POST` | `AdminPage.tsx` | Admin Only | Register new user + emp_id |
| `/api/auth/users/` | `GET` | `AdminPage.tsx` | Admin Only | List all registered users |
| `/api/auth/users/<id>/` | `PATCH` | `AdminPage.tsx` | Admin Only | Reset user password or status |
| `/api/session/` | `POST` | `JoinPage.tsx` / `AdminPage.tsx` | Authenticated | Register streaming session |
| `/api/streams/` | `POST` | `JoinPage.tsx` | Authenticated | Create stream & mint WSS JWT |
| `/api/streams/<id>/stop/` | `POST` | `JoinPage.tsx` | Authenticated | Stop stream publishing |
| `/api/admin/subscribe-token/` | `POST` | `AdminPage.tsx` | Admin Only | Mint WSS JWT for admin grid |
