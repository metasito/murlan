package expo.modules.murlanagefeatures

import com.google.android.play.agesignals.AgeSignalsManagerFactory
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest
import com.google.android.play.agesignals.model.ApplicableAgeFeature
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.exception.toCodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MurlanAgeFeaturesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MurlanAgeFeatures")

    AsyncFunction("mandatorySharingAsync") { promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      AgeSignalsManagerFactory.create(context.applicationContext)
        .getApplicableAgeFeatures(ApplicableAgeFeaturesRequest.builder().build())
        .addOnSuccessListener { promise.resolve(it.features().contains(ApplicableAgeFeature.MANDATORY_SHARING)) }
        .addOnFailureListener { promise.reject(it.toCodedException()) }
        .addOnCanceledListener { promise.resolve(false) }
    }
  }
}
