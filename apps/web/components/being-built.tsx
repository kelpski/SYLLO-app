import { ArrowLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "./page-header";
import { buttonClasses } from "./ui/button";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";

/**
 * TEMPORARY — TODO(stage2): every page using this is replaced by the real feature.
 * Honest "being built" state instead of fake data.
 */
export async function BeingBuilt({ navKey, icon, descriptionKey }: { navKey: string; icon: LucideIcon; descriptionKey: string }) {
  const { t } = await getT();
  const name = t(`nav.${navKey}`);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={name} />
      <Card>
        <EmptyState
          icon={icon}
          badge={t("placeholder.badge")}
          title={t("placeholder.title", { feature: name })}
          description={t(descriptionKey)}
          action={
            navKey === "overview" ? undefined : (
              <Link href="/overview" className={buttonClasses("outline")}>
                <ArrowLeft aria-hidden className="h-4 w-4" />
                {t("placeholder.back")}
              </Link>
            )
          }
        />
      </Card>
    </div>
  );
}
