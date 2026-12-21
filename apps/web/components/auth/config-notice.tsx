import type { Translate } from "@/lib/i18n/core";
import { Alert } from "../ui/alert";

export function ConfigNotice({ t }: { t: Translate }) {
  return (
    <Alert tone="warning" title={t("auth.config.missingTitle")}>
      {t("auth.config.missingBody")}
    </Alert>
  );
}
