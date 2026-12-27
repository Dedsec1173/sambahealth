import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BrandLockup } from "../brand/Logo";
import { useAuth } from "./auth";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher";

export function Shell({ children }: { children: ReactNode }) {
  const { user, profile, logout } = useAuth();
  const location = useLocation();
  const { t } = useTranslation();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const role = user ? t(`roles.${user.role}`) : "";

  return (
    <div className="appShell">
      <header className="topbar">
        <BrandLockup inverted subtitle={role} />
        <div className="topbarMeta">
          <LanguageSwitcher inverted />
          {profile?.photoUrl ? (
            <img className="topbarAvatar" src={profile.photoUrl} alt="" />
          ) : (
            <span className="topbarAvatarPlaceholder">👤</span>
          )}
          <span className="topbarName">{profile?.fullName || user?.name}</span>
          <span className="topbarPlace">{profile?.specialty || user?.facility}</span>
        </div>
      </header>
      <aside className="sidebar">
        <BrandLockup inverted subtitle={t("app.providers")} />
        <div className="userCard">
          {profile?.photoUrl ? (
            <img className="userCardAvatar" src={profile.photoUrl} alt="" />
          ) : (
            <span className="userCardAvatarPlaceholder">👤</span>
          )}
          <div className="userRole">{role}</div>
          <div>{profile?.fullName || user?.name}</div>
          <div className="brandSub brandSubOnForest">
            {profile?.specialty || user?.facility}
          </div>
          {profile?.licenseNumber ? (
            <div className="brandSub brandSubOnForest">{profile.licenseNumber}</div>
          ) : null}
        </div>
        <nav className="nav">
          <Link className={location.pathname === "/" ? "active" : ""} to="/">
            {t("nav.carePanel")}
          </Link>
          <Link
            className={location.pathname.startsWith("/messages") ? "active" : ""}
            to="/messages"
          >
            {t("nav.inbox")}
          </Link>
          <Link
            className={location.pathname.startsWith("/profile") ? "active" : ""}
            to="/profile"
          >
            {t("nav.profile")}
          </Link>
          {confirmSignOut ? (
            <>
              <button type="button" onClick={logout}>
                {t("nav.confirmSignOut")}
              </button>
              <button type="button" onClick={() => setConfirmSignOut(false)}>
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmSignOut(true)}>
              {t("nav.signOut")}
            </button>
          )}
        </nav>
        <div className="sidebarLang">
          <LanguageSwitcher inverted />
        </div>
        <p className="sidebarQuote">{t("app.quote")}</p>
      </aside>
      <main className="main">{children}</main>
      <nav className="dock" aria-label={t("app.providers")}>
        <Link className={`dockItem${location.pathname === "/" ? " isActive" : ""}`} to="/">
          <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 3.4 4 10.1V20h5.2v-6.2h5.6V20H20V10.1L12 3.4Z"
            />
          </svg>
          {t("nav.home")}
        </Link>
        <Link
          className={`dockItem${location.pathname.startsWith("/messages") ? " isActive" : ""}`}
          to="/messages"
        >
          <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M4 4h16v12H7.2L4 19.2V4Zm2 2v9.1l1.5-1.1H18V6H6Z"
            />
          </svg>
          {t("nav.inbox")}
        </Link>
        <Link
          className={`dockItem${location.pathname.startsWith("/profile") ? " isActive" : ""}`}
          to="/profile"
        >
          <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-4.4 0-8 2.2-8 5v1h16v-1c0-2.8-3.6-5-8-5Z"
            />
          </svg>
          {t("nav.profile")}
        </Link>
        {confirmSignOut ? (
          <>
            <button type="button" className="dockItem" onClick={logout}>
              <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M10 4h8v16h-8v-2h6V6h-6V4Zm-1.2 4.8L7.4 10.2 10.2 13H3v2h7.2l-2.8 2.8 1.4 1.4L14 14l-5.2-5.2Z"
                />
              </svg>
              {t("nav.confirmSignOut")}
            </button>
            <button type="button" className="dockItem" onClick={() => setConfirmSignOut(false)}>
              {t("common.cancel")}
            </button>
          </>
        ) : (
          <button type="button" className="dockItem" onClick={() => setConfirmSignOut(true)}>
            <svg className="dockIcon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M10 4h8v16h-8v-2h6V6h-6V4Zm-1.2 4.8L7.4 10.2 10.2 13H3v2h7.2l-2.8 2.8 1.4 1.4L14 14l-5.2-5.2Z"
              />
            </svg>
            {t("nav.signOut")}
          </button>
        )}
      </nav>
    </div>
  );
}
