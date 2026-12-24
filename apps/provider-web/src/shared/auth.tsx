import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { type Role, type SessionUser } from "../data/demo";
import { api, setApiToken, type ClinicianProfile } from "./api";

interface AuthContextValue {
  user: SessionUser | null;
  profile: ClinicianProfile | null;
  token: string;
  login: (identifier: string, pin: string) => Promise<string | null>;
  register: (
    payload: Record<string, unknown>,
  ) => Promise<{ error: string | null; pending: boolean; message: string }>;
  updateProfile: (payload: Record<string, unknown>) => Promise<string | null>;
  refreshProfile: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const STORAGE_KEY = "samba.provider.v2";

function asRole(value: string): Role {
  if (value === "pharmacist" || value === "lab" || value === "admin") return value;
  return "doctor";
}

function readStored() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return { user: null as SessionUser | null, profile: null as ClinicianProfile | null, token: "" };
    const parsed = JSON.parse(raw) as {
      user?: SessionUser;
      profile?: ClinicianProfile;
      token?: string;
    };
    if (!parsed?.user?.name || !parsed?.user?.role) {
      return { user: null, profile: null, token: "" };
    }
    const token = parsed.token || "";
    setApiToken(token);
    return {
      user: { ...parsed.user, role: asRole(parsed.user.role) },
      profile: parsed.profile || null,
      token,
    };
  } catch {
    return { user: null, profile: null, token: "" };
  }
}

function persist(user: SessionUser | null, profile: ClinicianProfile | null, token: string) {
  if (!user) {
    sessionStorage.removeItem(STORAGE_KEY);
    setApiToken("");
    return;
  }
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ user, profile, token }));
  setApiToken(token);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initial = readStored();
  const [user, setUser] = useState<SessionUser | null>(initial.user);
  const [profile, setProfile] = useState<ClinicianProfile | null>(initial.profile);
  const [token, setToken] = useState(initial.token);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      token,
      login: async (identifier, pin) => {
        const key = identifier.trim().toLowerCase();
        try {
          const data = await api.providerLogin(key, pin);
          const next: SessionUser = {
            name: data.name,
            role: asRole(String(data.role || "")),
            facility: data.facility,
            username: key,
          };
          const nextProfile = (data.profile || null) as ClinicianProfile | null;
          const nextToken = String(data.token || "");
          setUser(next);
          setProfile(nextProfile);
          setToken(nextToken);
          persist(next, nextProfile, nextToken);
          return null;
        } catch (err) {
          // No client-side demo fallback: a published demo PIN must never grant
          // a provider session when the API has demo accounts disabled.
          return err instanceof Error ? err.message : "Incorrect username or PIN.";
        }
      },
      register: async (payload) => {
        try {
          const data = await api.providerRegister(payload);
          if (data.pending) {
            return {
              error: null,
              pending: true,
              message:
                String(data.message || "") ||
                "Your account request was sent. An administrator must approve it before you can sign in.",
            };
          }
          const next: SessionUser = {
            name: data.name,
            role: asRole(String(data.role || "doctor")),
            facility: data.facility,
            username: String(payload.username || ""),
          };
          const nextProfile = (data.profile || null) as ClinicianProfile | null;
          const nextToken = String(data.token || "");
          setUser(next);
          setProfile(nextProfile);
          setToken(nextToken);
          persist(next, nextProfile, nextToken);
          return { error: null, pending: false, message: "" };
        } catch (err) {
          return {
            error: err instanceof Error ? err.message : "Could not create clinician profile.",
            pending: false,
            message: "",
          };
        }
      },
      updateProfile: async (payload) => {
        try {
          const data = await api.updateProfile(payload);
          const nextProfile = (data.profile || null) as ClinicianProfile | null;
          const nextUser: SessionUser | null = user
            ? {
                ...user,
                name: String(data.name || nextProfile?.fullName || user.name),
                facility: String(data.facility || nextProfile?.facility || user.facility),
              }
            : null;
          if (nextUser) {
            setUser(nextUser);
            setProfile(nextProfile);
            persist(nextUser, nextProfile, token);
          }
          return null;
        } catch (err) {
          return err instanceof Error ? err.message : "Could not update profile.";
        }
      },
      refreshProfile: async () => {
        if (!token) return;
        try {
          const data = await api.me();
          const nextProfile = (data.profile || null) as ClinicianProfile | null;
          setProfile(nextProfile);
          persist(user, nextProfile, token);
        } catch {
          // Keep the cached profile when the API is unreachable; the next
          // explicit action will surface any real error to the user.
        }
      },
      logout: () => {
        // Revoke server-side first; the request captures the token when it is
        // built, before persist() clears it. Offline logout still works.
        void api.logout().catch(() => undefined);
        setUser(null);
        setProfile(null);
        setToken("");
        persist(null, null, "");
      },
    }),
    [user, profile, token],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("Missing AuthProvider");
  }
  return ctx;
}
