import ExpoModulesCore

public final class MurlanAgeFeaturesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MurlanAgeFeatures")

    Constant("onVision") { () -> Bool in
      if #available(iOS 26.1, *) { return ProcessInfo.processInfo.isiOSAppOnVision }
      return false
    }
  }
}
