package expo.modules.murlanrnpatches

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class MurlanRNPatchesPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(HighestFrameRate)
}

/**
 * From Android 15 on, the system may hold an app declared a game (plugins/withGameCategory.js) at 60 Hz until it asks for more.
 * A view's request counts only while that view redraws, so the display falls back at rest; Android 15 takes one for the window alone.
 */
private object HighestFrameRate : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return
    val highest = activity.display?.supportedModes?.maxOfOrNull { it.refreshRate } ?: return
    val window = activity.window
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) {
      (window.decorView as ViewGroup).propagateRequestedFrameRate(highest, false)
    } else {
      window.attributes = window.attributes.apply { preferredRefreshRate = highest }
    }
  }
}
