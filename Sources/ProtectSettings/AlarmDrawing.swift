import ProtectCore
import SwiftUI

/// How the alarm is, as one colour. Red when smoke, CO or heat is reported, amber when
/// the battery is not healthy or a self test failed, green otherwise.
enum RingState {
    case ok, warning, alarm

    init(alarm: SmokeAlarm) {
        if !alarm.allClear {
            self = .alarm
        } else if alarm.batteryHealthy == false || alarm.selfTests.contains(where: { !$0.passed }) {
            self = .warning
        } else {
            self = .ok
        }
    }

    var color: Color {
        switch self {
        case .ok: Theme.ok
        case .warning: Theme.warning
        case .alarm: Theme.alarm
        }
    }

    var caption: String {
        switch self {
        case .ok: "All clear"
        case .warning: "Needs attention"
        case .alarm: "Alarm"
        }
    }
}

/// An original drawing of a round-grille smoke alarm, made of shapes. `size` is the side of the body.
struct AlarmDrawing: View {
    let state: RingState
    let size: CGFloat

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: size * 0.22, style: .continuous)
                    .fill(Theme.card)
                    .shadow(color: .black.opacity(0.18), radius: size * 0.07, y: size * 0.03)
                Circle()
                    .stroke(state.color, lineWidth: size * 0.04)
                    .frame(width: size * 0.7, height: size * 0.7)
                    .shadow(color: state.color.opacity(0.7), radius: size * 0.05)
                Grille(size: size * 0.5)
            }
            .frame(width: size, height: size)
            Text(state.caption)
                .font(.headline)
                .foregroundStyle(state.color)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Smoke alarm: \(state.caption)")
    }
}

private struct Grille: View {
    let size: CGFloat

    var body: some View {
        let rings = 4
        ZStack {
            Circle().fill(Theme.secondaryText.opacity(0.12)).frame(width: size, height: size)
            ForEach(0..<rings, id: \.self) { ring in
                let radius = size / 2 * CGFloat(ring) / CGFloat(rings)
                let count = ring == 0 ? 1 : ring * 6
                ForEach(0..<count, id: \.self) { index in
                    let angle = Double(index) / Double(count) * 2 * .pi
                    Circle()
                        .fill(Theme.secondaryText.opacity(0.55))
                        .frame(width: size * 0.05, height: size * 0.05)
                        .offset(x: radius * CGFloat(cos(angle)), y: radius * CGFloat(sin(angle)))
                }
            }
        }
        .frame(width: size, height: size)
    }
}

#Preview("All clear") { AlarmDrawing(state: .ok, size: 160).padding().background(Theme.background) }
#Preview("Needs attention") { AlarmDrawing(state: .warning, size: 160).padding().background(Theme.background) }
#Preview("Alarm") { AlarmDrawing(state: .alarm, size: 160).padding().background(Theme.background) }
