package app.syllo.widgets

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Stores the widget snapshot JSON in SharedPreferences. Android widgets (Jetpack Glance via
 * expo-widgets) run inside the app process, so no App Group is needed; `appGroup` is ignored.
 * Glance re-renders are triggered by expo-widgets' `updateSnapshot`, so `reloadAll` is a no-op.
 */
class SylloWidgetsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun prefs() = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("SylloWidgets")

    AsyncFunction("setSnapshot") { json: String, _: String ->
      prefs().edit().putString(SNAPSHOT_KEY, json).apply()
    }

    AsyncFunction("getSnapshot") { _: String ->
      prefs().getString(SNAPSHOT_KEY, null)
    }

    AsyncFunction("reloadAll") { }

    AsyncFunction("drainPendingActions") { _: String ->
      val p = prefs()
      val json = p.getString(ACTIONS_KEY, "[]") ?: "[]"
      p.edit().remove(ACTIONS_KEY).apply()
      json
    }
  }

  companion object {
    const val PREFS = "syllo_widgets"
    const val SNAPSHOT_KEY = "syllo.widget.snapshot.v1"
    const val ACTIONS_KEY = "syllo.widget.pendingActions.v1"
  }
}
