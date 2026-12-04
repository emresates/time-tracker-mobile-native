import ExpoModulesCore
import WidgetKit

// The app side of plugins/shortcuts: the intents queue commands in the App Group and post a Darwin notification;
// this module hands them to JS (src/features/shortcuts) and stores the state the intents and the control display.
private let commandsKey = "timelance.shortcuts.commands"
private let stateKey = "timelance.shortcuts.state"
private let darwinName = "com.timelance.shortcuts.command" as CFString

public class TimelanceShortcutsModule: Module {
  private var observing = false

  private var defaults: UserDefaults? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String else { return nil }
    return UserDefaults(suiteName: group)
  }

  public func definition() -> ModuleDefinition {
    Name("TimelanceShortcuts")
    Events("onCommand")

    /** Queued commands as a JSON array (oldest first), removed from the queue. */
    Function("takeCommands") { () -> String in
      guard let defaults = self.defaults, let json = defaults.string(forKey: commandsKey) else { return "[]" }
      defaults.removeObject(forKey: commandsKey)
      return json
    }

    /** Stores the state (JSON) for the intents and the control, then refreshes Siri's project names and the control. */
    Function("publish") { (json: String) in
      guard let defaults = self.defaults else { return }
      if defaults.string(forKey: stateKey) == json { return }
      defaults.set(json, forKey: stateKey)
      DispatchQueue.main.async {
        if let updater = NSClassFromString("TimelanceShortcutsUpdater") as? NSObject.Type {
          _ = updater.perform(NSSelectorFromString("update"))
        }
        if #available(iOS 18.0, *) {
          ControlCenter.shared.reloadControls(ofKind: "TimelanceTimerControl")
        }
      }
    }

    OnStartObserving {
      guard !self.observing else { return }
      self.observing = true
      let observer = Unmanaged.passUnretained(self).toOpaque()
      CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), observer, { _, observer, _, _, _ in
        guard let observer else { return }
        let module = Unmanaged<TimelanceShortcutsModule>.fromOpaque(observer).takeUnretainedValue()
        module.sendEvent("onCommand", [:])
      }, darwinName, nil, .deliverImmediately)
    }

    OnStopObserving {
      guard self.observing else { return }
      self.observing = false
      CFNotificationCenterRemoveObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(),
        CFNotificationName(darwinName), nil)
    }
  }
}
