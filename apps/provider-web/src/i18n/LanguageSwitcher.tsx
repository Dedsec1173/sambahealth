import { useTranslation } from "react-i18next";
import { setAppLanguage } from "./index";

export function LanguageSwitcher({ inverted = false }: { inverted?: boolean }) {
  const { i18n, t } = useTranslation();
  const current = i18n.language?.startsWith("fr") ? "fr" : "en";

  return (
    <div className={`langSwitch${inverted ? " langSwitchOnDark" : ""}`} role="group" aria-label={t("language.label")}>
      <button
        type="button"
        className={current === "en" ? "isActive" : ""}
        onClick={() => setAppLanguage("en")}
      >
        EN
      </button>
      <button
        type="button"
        className={current === "fr" ? "isActive" : ""}
        onClick={() => setAppLanguage("fr")}
      >
        FR
      </button>
    </div>
  );
}
