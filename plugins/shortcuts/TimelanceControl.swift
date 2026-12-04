import AppIntents
import SwiftUI
import WidgetKit

// Control Center / Lock Screen / Action button control (iOS 18): one button that starts or stops the timer.
@available(iOS 18.0, *)
struct TimelanceTimerControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "TimelanceTimerControl") {
      let state = TimelanceShared.state()
      ControlWidgetButton(action: ToggleTimerIntent()) {
        if state.running {
          Label(state.title ?? TimelanceShared.text("Stop timer", "Kronometreyi durdur"), systemImage: "stop.fill")
        } else {
          Label(TimelanceShared.text("Start timer", "Kronometreyi başlat"), systemImage: "play.fill")
        }
      }
    }
    .displayName(LocalizedStringResource(String.LocalizationValue(TimelanceShared.text("Timelance timer", "Timelance kronometresi"))))
    .description(LocalizedStringResource(String.LocalizationValue(TimelanceShared.text(
      "Starts the timer with your last activity, or stops it.", "Son etkinliğinle kronometreyi başlatır ya da durdurur."))))
  }
}
