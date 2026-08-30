import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { accounts, pinByLogin, type Role, type SessionUser } from "./data/demo";
import { api } from "./api";

interface AuthContextValue {
  user: SessionUser | null;
  login: (identifier: string, pin: string) => Promise<string | null>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const STORAGE_KEY = "samba.provider";

function asRole(value: string): Role {
  if (value === "pharmacist" || value === "lab" || value === "admin") return value;
  return "doctor";
}

function readStoredUser(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionUser;
    if (!parsed?.name || !parsed?.role) return null;
    return { ...parsed, role: asRole(parsed.role) };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(() => readStoredUser());

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      login: async (identifier, pin) => {
        const key = identifier.trim().toLowerCase();
        try {
          const data = await api.providerLogin(key, pin);
          const next: SessionUser = {
            name: data.name,
            role: asRole(String(data.role || "")),
            facility: data.facility,
          };
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          setUser(next);
          return null;
        } catch (err) {
          const found = accounts[key];
          if (!found || pinByLogin[key] !== pin) {
            return err instanceof Error ? err.message : "Incorrect username or PIN.";
          }
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(found));
          setUser(found);
          return null;
        }
      },
      logout: () => {
        sessionStorage.removeItem(STORAGE_KEY);
        setUser(null);
      },
    }),
    [user],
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
