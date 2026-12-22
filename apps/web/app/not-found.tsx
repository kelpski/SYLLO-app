import Link from "next/link";
import { Compass } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { Button, EmptyState } from "@syllo/ui";

export default async function NotFound() {
  const { t } = await getT();
  return (
    <main id="main" className="grid min-h-dvh place-items-center">
      <EmptyState
        icon={<Compass />}
        title={t("errors.notFoundTitle")}
        description={t("errors.notFoundBody")}
        actions={
          <Button asChild>
            <Link href="/overview">{t("errors.goHome")}</Link>
          </Button>
        }
      />
    </main>
  );
}
