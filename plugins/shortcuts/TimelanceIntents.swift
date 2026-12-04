import AppIntents
import Foundation

// Siri and Shortcuts (app target only). See TimelanceShared.swift for how commands reach the app.

struct TimelanceProject: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Project"
  static var defaultQuery = TimelanceProjectQuery()
  var id: String
  var name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct TimelanceProjectQuery: EntityStringQuery {
  private func all() -> [TimelanceProject] {
    TimelanceShared.state().projects.map { TimelanceProject(id: $0.id, name: $0.name) }
  }
  func entities(for identifiers: [String]) async throws -> [TimelanceProject] {
    all().filter { identifiers.contains($0.id) }
  }
  func entities(matching string: String) async throws -> [TimelanceProject] {
    all().filter { $0.name.localizedCaseInsensitiveContains(string) }
  }
  func suggestedEntities() async throws -> [TimelanceProject] { all() }
}

struct StartTimerIntent: AppIntent {
  static var title: LocalizedStringResource = "Start timer"
  static var description = IntentDescription("Starts the timer for a project, or with your last activity.")
  static var openAppWhenRun: Bool = true

  @Parameter(title: "Project")
  var project: TimelanceProject?

  static var parameterSummary: some ParameterSummary {
    Summary("Start timer for \(\.$project)")
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    TimelanceShared.enqueue("start", projectId: project?.id)
    return .result()
  }
}

struct StopTimerIntent: AppIntent {
  static var title: LocalizedStringResource = "Stop timer"
  static var description = IntentDescription("Stops the running timer and saves the entry.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    TimelanceShared.enqueue("stop")
    return .result()
  }
}

struct TimelanceShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: StartTimerIntent(), phrases: [
      "Start \(\.$project) in \(.applicationName)",
      "Track \(\.$project) in \(.applicationName)",
      "Start a timer in \(.applicationName)",
      "Start tracking in \(.applicationName)",
    ])
    AppShortcut(intent: StopTimerIntent(), phrases: [
      "Stop the timer in \(.applicationName)",
      "Stop tracking in \(.applicationName)",
    ])
  }
}

/** Called by the TimelanceShortcuts native module after the app publishes new projects (Siri learns their names). */
@objc(TimelanceShortcutsUpdater)
final class TimelanceShortcutsUpdater: NSObject {
  @objc static func update() {
    TimelanceShortcuts.updateAppShortcutParameters()
  }
}
