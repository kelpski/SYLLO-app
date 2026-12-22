import { ArrowLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Badge, Button, Card, EmptyState } from "@syllo/ui";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "./page-header";

/**
 * TEMPORARY — TODO(stage2B): pages using this are replaced by the real feature.
 * Honest "being built" state instead of fake data.
 */
export async function BeingBuilt({ navKey, icon: Icon, descriptionKey }: { navKey: string; icon: LucideIcon; descriptionKey: string }) {
  const { t } = await getT();
  const name = t(`nav.${navKey}`);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={name} />
      <Card>
        <EmptyState
          icon={<Icon />}
          title={
            <span className="flex flex-col items-center gap-2">
              <Badge variant="primary">{t("placeholder.badge")}</Badge>
              {t("placeholder.title", { feature: name })}
            </span>
          }
          description={t(descriptionKey)}
          actions={
            <Button asChild variant="outline">
              <Link href="/overview">
                <ArrowLeft aria-hidden />
                {t("placeholder.back")}
              </Link>
            </Button>
          }
        />
      </Card>
    </div>
  );
}
