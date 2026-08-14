# POC1 Streaming — Authentication & Security Architecture

This document details the security, authentication, user management, and service-to-service authorization architecture of **POC1 Streaming**.

---

## 1. Overview

POC1 Streaming uses a **multi-tiered security model**:

1. **User Authentication**: HttpOnly, Secure, SameSite JWT cookies (Access token: 15 min, Refresh token: 24 hr).
2. **Role-Based Access Control (RBAC)**: Django Groups (`admin`, `participant`) with fine-grained permissions.
3. **Admin-Only Registration**: No public user signup. All accounts are created and managed by administrators.
4. **Service-to-Service Authorization**: Internal microservices (`gateway`, `ai-worker`) authenticate to Django REST via `X-Service-Key` headers.
5. **Media Plane Authorization**: Single-use HS256 JWT tokens minted by Django for WebSocket `/media` frame publishing and fanning.
6. **Data Persistence**: Postgres database volume (`poc1-pgdata`) preserves all users, roles, sessions, and credentials permanently across container restarts.

---

## 2. Security Architecture Topology

```mermaid
flowchart TB
  subgraph clients [Browsers / Clients]
    L[LoginPage /login]
    P[Participant /]
    A[Admin /admin]
  end

  subgraph cookies [HttpOnly Secure Cookies]
    AT["access_token (15 min)"]
    RT["refresh_token (24 hr)"]
    CS["csrftoken"]
  end

  subgraph edge [Caddy Reverse Proxy :443]
    V["/api → backend | /media → gateway | / → frontend"]
  end

  subgraph control [Backend — Django :8000]
    COOKIE["CookieJWTAuthentication"]
    SKEY["ServiceAPIKeyAuthentication"]
    CSRF["CsrfViewMiddleware"]
    ACC["accounts app (Users, Roles, Keys)"]
    STR["streams app (Sessions, Streams)"]
    DB[(PostgreSQL 16 volume: poc1-pgdata)]
  end

  subgraph internal [Internal Services]
    G["gateway (X-Service-Key)"]
    AI["ai-worker (X-Service-Key)"]
  end

  L -->|POST /api/auth/login/| V
  V --> CSRF --> COOKIE
  COOKIE -->|"Set-Cookie"| cookies
  P -->|"Cookie: access_token"| V
  A -->|"Cookie: access_token"| V
  G -->|"Header: X-Service-Key"| V
  AI -->|"Header: X-Service-Key"| V
  V --> SKEY
  ACC --> DB
  STR --> DB
```

---

## 3. Token & Cookie Specifications

### Cookie Attributes

| Cookie Name | Scope / Path | Lifetime | HttpOnly | Secure | SameSite | Purpose |
|---|---|---|---|---|---|---|
| `access_token` | `/` | 15 min (`ACCESS_TOKEN_LIFETIME=900`) | ✅ Yes | ✅ Yes | `Lax` | User API authentication |
| `refresh_token` | `/api/auth/refresh/` | 24 hr (`REFRESH_TOKEN_LIFETIME=86400`) | ✅ Yes | ✅ Yes | `Lax` | Access token renewal |
| `csrftoken` | `/` | Session | ❌ No (JS reads it) | ✅ Yes | `Lax` | CSRF token for state mutations |

### JWT Payload Structure (Access Token)

```json
{
  "token_type": "access",
  "sub": "1",
  "username": "admin",
  "groups": ["admin"],
  "is_staff": true,
  "is_superuser": true,
  "iat": 1770968400,
  "exp": 1770969300,
  "jti": "a1b2c3d4e5f6..."
}
```

---

## 4. Role-Based Access Control (RBAC)

User authorization is backed by **Django Groups**:

| Role / Group | Privileges | Assigned Endpoints |
|---|---|---|
| **`admin`** | Full control: create users, reset passwords, access `/admin` decode grid, manage live streams | `/api/auth/*`, `/api/admin/*`, `/api/streams/*` |
| **`participant`** | Can publish media streams, manage own session/password | `/api/session/`, `/api/streams/`, `/api/auth/change-password/` |
| **Superuser** | Bypasses group checks; full system administration | All endpoints |

---

## 5. Service-to-Service Authentication (`X-Service-Key`)

Internal microservices (`gateway` and `ai-worker`) do not use browser user cookies. Instead, they authenticate using a secret service key passed in the `X-Service-Key` header:

```http
POST /api/gateway/report/ HTTP/1.1
Host: backend:8000
Content-Type: application/json
X-Service-Key: <SERVICE_API_KEY>
```

- Keys can be environment-configured (`SERVICE_API_KEYS` in `.env`) or database-backed (`ServiceAPIKey` model).
- Key verification uses **SHA-256 hex digest hashing**.

---

## 6. Complete API Reference

### Authentication Endpoints (`/api/auth/*`)

| Endpoint | Method | Permission | Description |
|---|---|---|---|
| `/api/auth/login/` | `POST` | Public | Authenticate with username + password; sets HttpOnly cookies |
| `/api/auth/logout/` | `POST` | Authenticated | Clear auth cookies |
| `/api/auth/refresh/` | `POST` | Public (Uses refresh cookie) | Issue new `access_token` cookie |
| `/api/auth/me/` | `GET` | Authenticated | Return current user profile + role info |
| `/api/auth/change-password/` | `POST` | Authenticated | User changes their own password (`old_password`, `new_password`) |
| `/api/auth/register/` | `POST` | Admin Only | Admin registers a new user (`username`, `password`, `email`, `role`) |
| `/api/auth/users/` | `GET` | Admin Only | Admin lists all registered users |
| `/api/auth/users/<id>/` | `PATCH` / `DELETE` | Admin Only | Admin updates role/status/password or deactivates a user |

### Control Plane Endpoints (`/api/streams/*`)

| Endpoint | Method | Permission | Description |
|---|---|---|---|
| `/api/health/` | `GET` | Public | Health check |
| `/api/session/` | `POST` | Authenticated | Create/update streaming session linked to `request.user` |
| `/api/streams/` | `POST` | Authenticated | Create live stream record + mint Gateway WSS JWT |
| `/api/streams/list/` | `GET` | Authenticated OR Service Key | List active live streams |
| `/api/streams/<id>/stop/` | `POST` | Authenticated (Owner/Admin) | Stop a live stream |
| `/api/admin/subscribe-token/` | `POST` | Admin Only | Issue WSS JWT for admin grid subscription |
| `/api/gateway/report/` | `POST` | Admin OR Service Key | Ingest stream telemetry from gateway/ai-worker |

---

## 7. Password Management Workflows

### User Self-Service Password Change
1. User clicks **Change Password** in header bar on `/` or `/admin`.
2. Modal prompts for **Current Password**, **New Password**, and **Confirm New Password**.
3. Frontend posts to `POST /api/auth/change-password/`.
4. Django validates current password hash, enforces length ≥ 8, updates password, and returns fresh auth cookies.

### Admin User Password Reset
1. Admin opens **User Management** panel on `/admin`.
2. Locates target user in registered users table and clicks **Reset Password**.
3. Inputs new password and clicks **Save**.
4. Frontend sends `PATCH /api/auth/users/<id>/` with `{ "password": "new_password" }`.
5. Django updates user password hash without requiring old password.
