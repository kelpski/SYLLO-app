import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Syllo mobile app config (Continuous Native Generation — `ios/` and `android/` are generated
 * by `expo prebuild` and are not committed).
 *
 * Build-time env (not shipped to the JS bundle unless prefixed EXPO_PUBLIC_):
 *   APP_VARIANT            development | preview | production (set per EAS profile)
 *   SYLLO_IOS_BUNDLE_ID    override iOS bundle identifier   (default app.syllo.mobile[.dev|.preview])
 *   SYLLO_ANDROID_PACKAGE  override Android package         (default app.syllo.mobile[.dev|.preview])
 *   SYLLO_APP_GROUP        override iOS App Group           (default group.app.syllo.shared)
 *   SYLLO_APPLE_TEAM_ID    Apple team id (needed for the widget extension signing)
 *   SYLLO_WIDGETS          "1" to add the iOS widget extension + Android Glance receivers
 *   EAS_PROJECT_ID         EAS project id (for updates / push tokens)
 */

type Variant = "development" | "preview" | "production";
const variant = (process.env.APP_VARIANT as Variant | undefined) ?? "development";
const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";

const IOS_BUNDLE_ID = process.env.SYLLO_IOS_BUNDLE_ID ?? `app.syllo.mobile${suffix}`;
const ANDROID_PACKAGE = process.env.SYLLO_ANDROID_PACKAGE ?? `app.syllo.mobile${suffix}`;
const APP_GROUP = process.env.SYLLO_APP_GROUP ?? "group.app.syllo.shared";
const WIDGETS_ENABLED = process.env.SYLLO_WIDGETS === "1";
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID;

const name = variant === "production" ? "Syllo" : variant === "preview" ? "Syllo (Preview)" : "Syllo (Dev)";

/**
 * Widgets rendered by `expo-widgets` (WidgetKit on iOS, Jetpack Glance on Android).
 * Layouts live in `widgets/*.tsx` (stage 2). Snapshot contract: `modules/syllo-widgets/src/snapshot.ts`.
 */
const widgets = [
  {
    name: "SylloToday",
    displayName: "Today",
    description: "Your next lesson, top priorities and today's progress.",
    ios: { supportedFamilies: ["systemSmall", "systemMedium", "systemLarge"] as const },
    android: { minWidth: 110, minHeight: 110, targetCellWidth: 2, targetCellHeight: 2, resizeMode: "both" as const },
  },
  {
    name: "SylloDeadlines",
    displayName: "Deadlines",
    description: "Upcoming homework and assessments.",
    ios: { supportedFamilies: ["systemMedium", "systemLarge", "accessoryRectangular"] as const },
    android: { minWidth: 250, minHeight: 110, targetCellWidth: 4, targetCellHeight: 2, resizeMode: "both" as const },
  },
  {
    name: "SylloNextLesson",
    displayName: "Next lesson",
    description: "The lesson coming up next, on your Lock Screen.",
    ios: { supportedFamilies: ["accessoryRectangular", "accessoryInline", "accessoryCircular"] as const },
    android: null,
  },
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: "syllo",
  owner: process.env.EAS_OWNER,
  scheme: "syllo",
  version: "0.1.0",
  runtimeVersion: { policy: "appVersion" },
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  userInterfaceStyle: "automatic",
  newArchEnabled: true,
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: true,
    usesAppleSignIn: true,
    appleTeamId: process.env.SYLLO_APPLE_TEAM_ID,
    entitlements: {
      "com.apple.security.application-groups": [APP_GROUP],
    },
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      CFBundleAllowMixedLocalizations: true,
      CFBundleLocalizations: ["en", "lv"],
      NSSupportsLiveActivities: true,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      foregroundImage: "./assets/images/adaptive-icon.png",
      monochromeImage: "./assets/images/adaptive-icon-monochrome.png",
      backgroundColor: "#635BFF",
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: true,
    intentFilters: [
      {
        action: "VIEW",
        data: [{ scheme: "syllo", host: "auth" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: { favicon: "./assets/images/favicon.png", output: "single" },
  plugins: [
    "expo-router",
    "expo-dev-client",
    "expo-system-ui",
    "expo-localization",
    "expo-web-browser",
    "expo-apple-authentication",
    ["expo-secure-store", { configureAndroidBackup: true }],
    "expo-sqlite",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 120,
        resizeMode: "contain",
        backgroundColor: "#F7F8FC",
        dark: { image: "./assets/images/splash-icon-dark.png", backgroundColor: "#0B1020" },
      },
    ],
    ...(WIDGETS_ENABLED
      ? [
          [
            "expo-widgets",
            {
              bundleIdentifier: `${IOS_BUNDLE_ID}.widgets`,
              groupIdentifier: APP_GROUP,
              enableAndroid: true,
              enablePushNotifications: false,
              widgets,
            },
          ] as [string, unknown],
        ]
      : []),
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: false,
  },
  extra: {
    appVariant: variant,
    appGroup: APP_GROUP,
    widgetsEnabled: WIDGETS_ENABLED,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
