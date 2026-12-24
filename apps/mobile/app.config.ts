import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Zerrlo mobile app config (Continuous Native Generation — `ios/` and `android/` are generated
 * by `expo prebuild` and are not committed).
 *
 * Build-time env (not shipped to the JS bundle unless prefixed EXPO_PUBLIC_):
 *   APP_VARIANT            development | preview | production (set per EAS profile)
 *   ZERRLO_IOS_BUNDLE_ID    override iOS bundle identifier   (default app.zerrlo.mobile[.dev|.preview])
 *   ZERRLO_ANDROID_PACKAGE  override Android package         (default app.zerrlo.mobile[.dev|.preview])
 *   ZERRLO_APP_GROUP        override iOS App Group           (default group.app.zerrlo.shared)
 *   ZERRLO_APPLE_TEAM_ID    Apple team id (needed for the widget extension signing)
 *   ZERRLO_WIDGETS          "1" to add the iOS widget extension + Android Glance receivers
 *   ZERRLO_SHARE_INTENT     "1" to add the iOS share extension / Android share intent filters
 *   EAS_PROJECT_ID / EAS_OWNER   EAS project (new "zerrlo" project)
 * Legacy SYLLO_* names are still read as fallbacks so existing EAS profiles keep working.
 */

type Variant = "development" | "preview" | "production";
const variant = (process.env.APP_VARIANT as Variant | undefined) ?? "development";
const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";

const envOf = (key: string): string | undefined => process.env[`ZERRLO_${key}`] ?? process.env[`SYLLO_${key}`];
const IOS_BUNDLE_ID = envOf("IOS_BUNDLE_ID") ?? `app.zerrlo.mobile${suffix}`;
const ANDROID_PACKAGE = envOf("ANDROID_PACKAGE") ?? `app.zerrlo.mobile${suffix}`;
const APP_GROUP = envOf("APP_GROUP") ?? "group.app.zerrlo.shared";
const WIDGETS_ENABLED = envOf("WIDGETS") === "1";
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID;

const name = variant === "production" ? "Zerrlo" : variant === "preview" ? "Zerrlo (Preview)" : "Zerrlo (Dev)";

/**
 * Widgets rendered by `expo-widgets` (WidgetKit on iOS, Jetpack Glance on Android). Layouts:
 * `widgets/ios/*.tsx` and `widgets/android/*.tsx`. Snapshot contract:
 * `modules/syllo-widgets/src/snapshot.ts`. Widgets without an Android layout are iOS-only.
 */
type Fam = "systemSmall" | "systemMedium" | "systemLarge" | "accessoryCircular" | "accessoryRectangular" | "accessoryInline";
const w = (name: string, displayName: string, description: string, families: Fam[], android: null | { cells: [number, number] }) => ({
  name,
  displayName,
  description,
  ios: { supportedFamilies: families, initialLayout: `./widgets/ios/${name}.tsx` },
  android: android
    ? { minWidth: android.cells[0] * 55, minHeight: android.cells[1] * 55, targetCellWidth: android.cells[0], targetCellHeight: android.cells[1], resizeMode: "both" as const, initialLayout: `./widgets/android/${name}.tsx` }
    : null,
});
const widgets = [
  w("SylloToday", "Today", "Your next lesson, top priorities and today's progress.", ["systemSmall", "systemMedium", "systemLarge"], { cells: [2, 2] }),
  w("SylloNextLesson", "Next lesson", "The lesson coming up next.", ["accessoryRectangular", "accessoryInline", "accessoryCircular", "systemSmall"], null),
  w("SylloDeadlines", "Upcoming deadlines", "Homework and tests coming up.", ["systemMedium", "systemLarge", "accessoryRectangular"], { cells: [4, 2] }),
  w("SylloProgress", "Daily progress", "How much of today is done.", ["systemSmall", "accessoryCircular"], { cells: [2, 2] }),
  w("SylloRecommendation", "Recommendation", "What Zerrlo suggests doing next.", ["systemSmall", "systemMedium"], null),
  w("SylloWorkload", "Weekly workload", "Planned study time for the next 7 days.", ["systemMedium"], null),
  w("SylloFocus", "Focus", "Your running focus session, or start one.", ["systemSmall"], { cells: [2, 2] }),
];

/** Share-sheet target (adds an iOS share extension). See docs/deployment/mobile.md (EAS note). */
const SHARE_INTENT_ENABLED = envOf("SHARE_INTENT") === "1";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: "zerrlo",
  owner: process.env.EAS_OWNER,
  scheme: "zerrlo",
  version: "0.1.0",
  runtimeVersion: { policy: "appVersion" },
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: true,
    usesAppleSignIn: true,
    appleTeamId: envOf("APPLE_TEAM_ID"),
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
    predictiveBackGestureEnabled: true,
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
    "expo-font",
    ["expo-notifications", { icon: "./assets/images/adaptive-icon-monochrome.png", color: "#635BFF", defaultChannel: "reminders" }],
    ["expo-calendar", { calendarPermission: "Zerrlo reads your calendar events so it never plans study time over them." }],
    [
      "expo-image-picker",
      {
        photosPermission: "Zerrlo reads the screenshots or photos you choose to import homework and timetables.",
        cameraPermission: "Zerrlo uses the camera to photograph homework or timetables you want to import.",
      },
    ],
    [
      "expo-speech-recognition",
      {
        microphonePermission: "Zerrlo uses the microphone only while you dictate a message to Zerrlo AI.",
        speechRecognitionPermission: "Zerrlo turns your dictated message into text.",
      },
    ],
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
    // Source-map upload only when the Sentry project is configured for this build.
    ...(process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
      ? [["@sentry/react-native/expo", { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT }] as [string, unknown]]
      : []),
    ...(SHARE_INTENT_ENABLED
      ? [
          [
            "expo-share-intent",
            {
              iosActivationRules: { NSExtensionActivationSupportsText: true, NSExtensionActivationSupportsWebURLWithMaxCount: 1, NSExtensionActivationSupportsImageWithMaxCount: 5, NSExtensionActivationSupportsFileWithMaxCount: 1 },
              androidIntentFilters: ["text/*", "image/*", "application/pdf"],
              iosAppGroupIdentifier: APP_GROUP,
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
    shareIntentEnabled: SHARE_INTENT_ENABLED,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
