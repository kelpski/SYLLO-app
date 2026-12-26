"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/monitoring/report-client";

/** Last-resort boundary (root layout failed): no providers available, so plain bilingual copy. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error), [error]);
  return (
    <html lang="lv">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#0B1020", color: "#F5F7FF", display: "grid", placeItems: "center", minHeight: "100dvh", margin: 0 }}>
        <main style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <h1 style={{ fontSize: 20, fontWeight: 600 }}>Werloo neielādējās · Werloo didn’t load</h1>
          <p style={{ color: "#A0ABC3", fontSize: 14 }}>Tavi dati ir drošībā. Mēģini vēlreiz vai pārlādē lapu. · Your data is safe. Try again or reload the page.</p>
          {error.digest ? <p style={{ color: "#78859F", fontSize: 12 }}>Ref: {error.digest}</p> : null}
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: 16, background: "#635BFF", color: "#fff", border: 0, borderRadius: 12, padding: "10px 16px", fontWeight: 500, cursor: "pointer" }}
          >
            Mēģināt vēlreiz · Try again
          </button>
        </main>
      </body>
    </html>
  );
}
