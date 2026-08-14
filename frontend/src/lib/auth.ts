/**
 * Authentication API client and cookie/CSRF helpers.
 */

export type UserInfo = {
  id: number;
  username: string;
  emp_id: string;
  email: string;
  first_name: string;
  last_name: string;
  display_name: string;
  is_staff: boolean;
  is_superuser: boolean;
  is_active: boolean;
  groups: string[];
  role: string;
  date_joined: string;
};

/** Read a cookie value by name. */
function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/** Get CSRF token from cookie (set by Django). */
export function getCSRFToken(): string {
  return getCookie("csrftoken") || "";
}

async function authRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method?.toUpperCase() || "GET";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> || {}),
  };

  // Add CSRF token for state-changing methods
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    headers["X-CSRFToken"] = getCSRFToken();
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include", // Send cookies
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return res.json() as Promise<T>;
}

export const authApi = {
  login: (username: string, password: string) =>
    authRequest<{ user: UserInfo }>("/api/auth/login/", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    authRequest<{ detail: string }>("/api/auth/logout/", { method: "POST" }),

  changePassword: (old_password: string, new_password: string) =>
    authRequest<{ detail: string }>("/api/auth/change-password/", {
      method: "POST",
      body: JSON.stringify({ old_password, new_password }),
    }),

  refresh: () =>
    authRequest<{ user: UserInfo }>("/api/auth/refresh/", { method: "POST" }),

  me: () => authRequest<{ user: UserInfo }>("/api/auth/me/"),

  register: (data: {
    username: string;
    password: string;
    emp_id?: string;
    email?: string;
    first_name?: string;
    last_name?: string;
    role?: string;
  }) =>
    authRequest<{ user: UserInfo }>("/api/auth/register/", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  listUsers: () => authRequest<{ users: UserInfo[] }>("/api/auth/users/"),

  manageUser: (id: number, data: { is_active?: boolean; role?: string; password?: string; emp_id?: string }) =>
    authRequest<{ user: UserInfo }>(`/api/auth/users/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};
