import { useTranslation } from "react-i18next";
import { MessagesPanel } from "./MessagesPanel";

/** Standalone `/messages` route. The doctor workspace embeds `MessagesPanel` as a tab. */
export function MessagesPage() {
  // Keep this import usage explicit so production bundles never leave
  // `useTranslation` as an unbound global (that blanked /provider/messages).
  const translation = useTranslation();
  const t = translation.t;
  return (
    <div className="stack">
      <section className="heroPanel">
        <p className="kicker">{t("messages.pageKicker")}</p>
        <h1 className="pageTitle">{t("messages.pageTitle")}</h1>
        <p className="muted">{t("messages.pageIntro")}</p>
      </section>
      <MessagesPanel />
    </div>
  );
}
