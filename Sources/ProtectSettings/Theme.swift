import AppKit
import SwiftUI

/// The window's palette. Each colour has a light and a dark value, picked by the system
/// appearance. The text colours keep at least 4.5 to 1 contrast on `card`.
enum Theme {
    static let background = dynamic(light: 0xF2F5F7, dark: 0x161C24)
    static let card = dynamic(light: 0xFFFFFF, dark: 0x232C37)
    static let accent = dynamic(light: 0x0B7A75, dark: 0x4FD1C5)
    static let ok = dynamic(light: 0x1B7F3B, dark: 0x5BD08A)
    static let warning = dynamic(light: 0x8A5A00, dark: 0xF2B84B)
    static let alarm = dynamic(light: 0xC62828, dark: 0xFF8A80)
    static let secondaryText = dynamic(light: 0x5B6772, dark: 0xA9B4C0)

    private static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(nsColor: NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return NSColor(hex: isDark ? dark : light)
        })
    }
}

private extension NSColor {
    convenience init(hex: UInt32) {
        self.init(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1)
    }
}
