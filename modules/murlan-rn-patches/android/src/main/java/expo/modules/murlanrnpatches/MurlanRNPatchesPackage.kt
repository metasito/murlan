package expo.modules.murlanrnpatches

import android.app.Activity
import android.app.GameManager
import android.content.Context
import android.os.Build
import android.view.ViewGroup
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class MurlanRNPatchesPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(FrameRate)
}

/**
 * The display's highest rate, or 60 Hz while the player has the phone's Battery game mode on (docs/adr/0042).
 *
 * From Android 15 on, the system may hold an app declared a game (plugins/withGameCategory.js) at 60 Hz until it asks for more.
 * A view's request counts only while that view redraws, so the display falls back at rest; Android 15 and older take one for the
 * window alone. Asked at every resume, as Android tells a game to: that is how it comes back from the phone's game controls.
 */
private object FrameRate : ReactActivityLifecycleListener {
  override fun onResume(activity: Activity) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val rates = activity.display?.supportedModes?.map { it.refreshRate } ?: return
    val saving = activity.getSystemService(GameManager::class.java)?.gameMode == GameManager.GAME_MODE_BATTERY
    val rate = (if (saving) rates.filter { it < 61f } else rates).maxOrNull() ?: return
    val window = activity.window
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) {
      (window.decorView as ViewGroup).propagateRequestedFrameRate(rate, false)
      return
    }
    // Before Android 15 nothing holds a game back, so 0, no wish, is already the display's own choice.
    val wish = if (saving || Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) rate else 0f
    if (window.attributes.preferredRefreshRate != wish) window.attributes = window.attributes.apply { preferredRefreshRate = wish }
  }
}
