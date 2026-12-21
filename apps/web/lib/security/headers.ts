/** Security headers applied to every response (CSP is added per request by proxy.ts). */
export function staticSecurityHeaders(isProduction = process.env.NODE_ENV === "production") {
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: [
        "camera=(self)", // Smart Import: photograph homework
        "microphone=()",
        "geolocation=()",
        "payment=(self \"https://js.stripe.com\")",
        "usb=()",
        "bluetooth=()",
        "serial=()",
        "magnetometer=()",
        "gyroscope=()",
        "accelerometer=()",
        "browsing-topics=()",
        "interest-cohort=()",
      ].join(", "),
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    { key: "X-DNS-Prefetch-Control", value: "on" },
  ];
  if (isProduction) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" });
  }
  return headers;
}
