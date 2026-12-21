"use client";

import { Download, LogOut, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiClientError, createApiClient } from "@syllo/api/client";
import { PasswordInput } from "@/components/auth/password-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n/core";

const api = createApiClient({ baseUrl: typeof window === "undefined" ? "http://localhost" : window.location.origin });

function errorText(t: Translate, error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code === "unavailable") return t("settings.errorUnavailable", { message: error.message });
    if (error.code === "requires_configuration") return t("settings.errorConfiguration", { message: error.message });
    if (error.code === "rate_limited") return t("auth.errors.rateLimited");
    if (error.code === "unauthorized") return t("auth.errors.sessionExpired");
  }
  return t("settings.errorGeneric");
}

export function SignOutEverywhere() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api.post("/api/v1/account/sign-out-all");
            // Full document load on purpose: drops every client cache of the ended session.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign("/sign-in?notice=signed_out");
          } catch (e) {
            setError(errorText(t, e));
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <LogOut aria-hidden className="h-4 w-4" />}
        {busy ? t("settings.signingOut") : t("settings.signOutEverywhere")}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}

export function ExportData() {
  const t = useT();
  const [state, setState] = useState<{ busy: boolean; error?: string; done?: boolean }>({ busy: false });
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={state.busy}
        onClick={async () => {
          setState({ busy: true });
          try {
            const res = await fetch("/api/v1/account/export", { credentials: "include" });
            if (!res.ok) {
              const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
              throw new ApiClientError((body?.error?.code as never) ?? "invalid_response", body?.error?.message ?? "", res.status);
            }
            const blob = await res.blob();
            const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "syllo-export.json";
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = name;
            a.click();
            URL.revokeObjectURL(url);
            setState({ busy: false, done: true });
          } catch (e) {
            setState({ busy: false, error: errorText(t, e) });
          }
        }}
      >
        {state.busy ? <Spinner /> : <Download aria-hidden className="h-4 w-4" />}
        {state.busy ? t("settings.exporting") : t("settings.export")}
      </Button>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.done ? <Alert tone="success">{t("settings.exportDone")}</Alert> : null}
    </div>
  );
}

export function DeleteAccount({ phrase, hasPassword }: { phrase: string; hasPassword: boolean }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialog.current;
    const onClose = () => {
      setConfirmation("");
      setPassword("");
      setError(null);
    };
    d?.addEventListener("close", onClose);
    return () => d?.removeEventListener("close", onClose);
  }, []);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.delete("/api/v1/account", { confirmation, ...(password ? { password } : {}) });
      // Full document load on purpose: drops every client cache of the ended session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/sign-in?notice=account_deleted");
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "forbidden") {
        const reason = e.details?.reason;
        if (reason === "reauthentication_required") {
          if (hasPassword && e.details?.passwordAccepted !== false) setNeedsPassword(true);
          else setNeedsReauth(true);
        } else if (reason === "reauthentication_failed") {
          setError(t("auth.errors.invalidCredentials"));
        } else setError(errorText(t, e));
      } else setError(errorText(t, e));
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="destructive" onClick={() => dialog.current?.showModal()}>
        <Trash2 aria-hidden className="h-4 w-4" />
        {t("settings.delete")}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-title"
        className="m-auto w-[min(440px,calc(100vw-2rem))] rounded-2xl border border-border bg-popover p-0 text-foreground shadow-lg backdrop:bg-overlay"
      >
        <form
          method="dialog"
          className="space-y-5 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-2">
            <h2 id="delete-title" className="text-lg font-semibold">
              {t("settings.deleteDialogTitle")}
            </h2>
            <p className="text-sm text-foreground-secondary">{t("settings.deleteDialogBody", { phrase })}</p>
          </div>
          <Field id="delete-confirmation" label={t("settings.deleteConfirmLabel", { phrase })}>
            <Input
              id="delete-confirmation"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </Field>
          {needsPassword ? (
            <Field id="delete-password" label={t("settings.deletePasswordLabel")} hint={t("settings.deletePasswordHint")}>
              <PasswordInput
                id="delete-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="delete-password-hint"
              />
            </Field>
          ) : null}
          {needsReauth ? <Alert tone="warning">{t("settings.deleteReauthOAuth")}</Alert> : null}
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => dialog.current?.close()}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={busy || confirmation !== phrase || (needsPassword && password.length === 0)}
            >
              {busy ? <Spinner /> : <Trash2 aria-hidden className="h-4 w-4" />}
              {busy ? t("settings.deleting") : t("settings.deleteConfirm")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
