import type { ReactNode } from "react";
import { BrandLockup } from "../brand/Logo";
import { useAuth } from "../auth";

const labels: Record<string, string> = {
  doctor: "Doctor",
  pharmacist: "Pharmacist",
  lab: "Laboratory",
  admin: "Administration",
};

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const role = user ? labels[user.role] : "";

  return (
    <div className="appShell">
      <header className="topbar">
        <BrandLockup inverted subtitle={role} />
        <div className="topbarMeta">
          <span className="topbarName">{user?.name}</span>
          <span className="topbarPlace">{user?.facility}</span>
        </div>
      </header>
      <aside className="sidebar">
        <BrandLockup inverted subtitle="Providers" />
        <div className="userCard">
          <div className="userRole">{role}</div>
          <div>{user?.name}</div>
          <div className="brandSub brandSubOnForest">{user?.facility}</div>
        </div>
        <nav className="nav">
          <a className="active" href="/">
            Dashboard
          </a>
          <button type="button" onClick={logout}>
            Sign out
          </button>
        </nav>
        <p className="sidebarQuote">I am because we are.</p>
      </aside>
      <main className="main">{children}</main>
      <nav className="dock" aria-label="Provider">
        <span className="dockItem isActive">
          <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 3.4 4 10.1V20h5.2v-6.2h5.6V20H20V10.1L12 3.4Z"
            />
          </svg>
          Home
        </span>
        <button type="button" className="dockItem" onClick={logout}>
          <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M10 4h8v16h-8v-2h6V6h-6V4Zm-1.2 4.8L7.4 10.2 10.2 13H3v2h7.2l-2.8 2.8 1.4 1.4L14 14l-5.2-5.2Z"
            />
          </svg>
          Sign out
        </button>
      </nav>
    </div>
  );
}
