/**
 * Optional dictation through `expo-speech-recognition` (SDK 58 build). Loaded lazily: when the
 * native module is missing (Expo Go, web) or recognition is unavailable, the mic is hidden.
 */
type Module = {
  isRecognitionAvailable(): boolean;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  start(o: { lang: string; interimResults: boolean; continuous: boolean }): void;
  stop(): void;
  addListener(event: string, cb: (e: unknown) => void): { remove(): void };
};

let mod: Module | null | undefined;

export function speechModule(): Module | null {
  if (mod !== undefined) return mod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("expo-speech-recognition") as { ExpoSpeechRecognitionModule: Module };
    mod = m.ExpoSpeechRecognitionModule.isRecognitionAvailable() ? m.ExpoSpeechRecognitionModule : null;
  } catch {
    mod = null;
  }
  return mod;
}
