import AppIntents
import Foundation

// Shared by the app and the widget extension (Control Center). Siri, Shortcuts and the control never touch the
// timer themselves: they queue a command in the App Group and open the app, which runs it with its own timer engine
// (src/features/shortcuts). The app publishes what they need to show (projects, whether a timer runs, the language).
enum TimelanceShared {
  static let commandsKey = "timelance.shortcuts.commands"
  static let stateKey = "timelance.shortcuts.state"
  static let darwinName = "com.timelance.shortcuts.command"

  struct Project: Codable { let id: String; let name: String }
  struct State: Codable {
    var projects: [Project] = []
    var running: Bool = false
    var title: String? = nil
    var language: String? = nil
  }

  static var defaults: UserDefaults? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String else { return nil }
    return UserDefaults(suiteName: group)
  }

  static func state() -> State {
    guard let json = defaults?.string(forKey: stateKey), let state = try? JSONDecoder().decode(State.self, from: Data(json.utf8)) else {
      return State()
    }
    return state
  }

  /** Turkish or English, following the language chosen in the app (the device language until the app has run). */
  static func text(_ english: String, _ turkish: String) -> String {
    let language = state().language ?? Locale.preferredLanguages.first ?? "en"
    return language.hasPrefix("tr") ? turkish : english
  }

  static func enqueue(_ action: String, projectId: String? = nil) {
    guard let defaults else { return }
    var list: [[String: Any]] = []
    if let json = defaults.string(forKey: commandsKey),
       let stored = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [[String: Any]] {
      list = stored
    }
    var command: [String: Any] = ["id": UUID().uuidString, "action": action, "at": Date().timeIntervalSince1970 * 1000]
    if let projectId { command["projectId"] = projectId }
    list.append(command)
    if let data = try? JSONSerialization.data(withJSONObject: Array(list.suffix(10))) {
      defaults.set(String(decoding: data, as: UTF8.self), forKey: commandsKey)
    }
    CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(darwinName as CFString), nil, nil, true)
  }
}

/** Starts the timer (with the last activity) or stops the running one: the Control Center button. */
struct ToggleTimerIntent: AppIntent {
  static var title: LocalizedStringResource = "Start or stop timer"
  static var description = IntentDescription("Stops the running timer, or starts one with your last activity.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    TimelanceShared.enqueue("toggle")
    return .result()
  }
}
