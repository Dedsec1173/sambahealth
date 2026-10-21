import { useTranslation as useI18n } from "react-i18next";
import { MessagesPanel } from "./MessagesPanel";

/** Standalone `/messages` route. The doctor workspace embeds `MessagesPanel` as a tab. */
export function MessagesPage() {
  // Alias the hook so the production bundle never emits an unbound
  // `useTranslation()` global (that crash blanked /provider/messages).
  const { t } = useI18n();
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
