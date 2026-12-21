import ExpoModulesCore
import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

/// Writes the widget snapshot JSON into the shared App Group so the widget extension and
/// App Intents can read it, and asks WidgetKit to refresh.
public class SylloWidgetsModule: Module {
  static let snapshotKey = "syllo.widget.snapshot.v1"
  static let actionsKey = "syllo.widget.pendingActions.v1"

  private func defaults(_ appGroup: String) throws -> UserDefaults {
    guard let d = UserDefaults(suiteName: appGroup) else {
      throw AppGroupUnavailableException(appGroup)
    }
    return d
  }

  public func definition() -> ModuleDefinition {
    Name("SylloWidgets")

    AsyncFunction("setSnapshot") { (json: String, appGroup: String) in
      let d = try self.defaults(appGroup)
      d.set(json, forKey: Self.snapshotKey)
    }

    AsyncFunction("getSnapshot") { (appGroup: String) -> String? in
      return try self.defaults(appGroup).string(forKey: Self.snapshotKey)
    }

    AsyncFunction("reloadAll") {
      #if canImport(WidgetKit)
      if #available(iOS 14.0, *) {
        WidgetCenter.shared.reloadAllTimelines()
      }
      #endif
    }

    AsyncFunction("drainPendingActions") { (appGroup: String) -> String in
      let d = try self.defaults(appGroup)
      let json = d.string(forKey: Self.actionsKey) ?? "[]"
      d.removeObject(forKey: Self.actionsKey)
      return json
    }
  }
}

final class AppGroupUnavailableException: GenericException<String> {
  override var reason: String {
    "App Group '\(param)' is not available. Check the com.apple.security.application-groups entitlement."
  }
}
