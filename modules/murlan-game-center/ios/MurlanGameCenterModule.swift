import ExpoModulesCore
import GameKit
import UIKit

public final class MurlanGameCenterModule: Module {
  private var asked = false
  /// Game Center's own sign-in, held until the player taps the button.
  private var signIn: UIViewController?

  public func definition() -> ModuleDefinition {
    Name("MurlanGameCenter")
    Events("onPlayer")

    AsyncFunction("authenticate") { self.authenticate() }.runOnQueue(.main)

    AsyncFunction("submitScore") { (score: Int, leaderboardId: String, promise: Promise) in
      GKLeaderboard.submitScore(score, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [leaderboardId]) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }

    AsyncFunction("reportAchievements") { (ids: [String], promise: Promise) in
      let achievements = ids.map { id -> GKAchievement in
        let achievement = GKAchievement(identifier: id)
        achievement.percentComplete = 100
        // The table shows the game's own medal at that moment.
        achievement.showsCompletionBanner = false
        return achievement
      }
      GKAchievement.report(achievements) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }

    AsyncFunction("openDashboard") { () -> Bool in self.openDashboard() }.runOnQueue(.main)
  }

  // GameKit calls the handler again whenever the player signs in, declines or changes account.
  private func authenticate() {
    if asked { return tellPlayer() }
    asked = true
    GKLocalPlayer.local.authenticateHandler = { [weak self] viewController, _ in
      self?.signIn = viewController
      self?.tellPlayer()
    }
  }

  private func tellPlayer() {
    let player = GKLocalPlayer.local
    let id: String? = player.isAuthenticated ? player.gamePlayerID : nil
    sendEvent("onPlayer", ["id": id])
  }

  private func openDashboard() -> Bool {
    guard let top = appContext?.utilities?.currentViewController() else { return false }
    if let signIn {
      self.signIn = nil
      top.present(signIn, animated: true)
      return true
    }
    guard GKLocalPlayer.local.isAuthenticated else { return false }
    GKAccessPoint.shared.parentWindow = top.view.window
    GKAccessPoint.shared.trigger {}
    return true
  }
}
