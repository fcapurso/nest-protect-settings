import ProtectCore
import SwiftUI
import WebKit

/// Shows Google's own sign-in page and hands back the one-time oauth_token
/// cookie it leaves once the user has signed in. Nothing is typed into the app
/// except the email address: the password and 2-step verification happen on
/// Google's page. The web view keeps no data after it closes.
struct GoogleSignInWebView: NSViewRepresentable {
    let onToken: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onToken: onToken) }

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        // Google refuses sign-in in pages that do not look like a full browser.
        view.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
        configuration.websiteDataStore.httpCookieStore.add(context.coordinator)
        context.coordinator.store = configuration.websiteDataStore.httpCookieStore
        view.load(URLRequest(url: GoogleAccount.embeddedSetupURL))
        return view
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}

    static func dismantleNSView(_ nsView: WKWebView, coordinator: Coordinator) {
        coordinator.store?.remove(coordinator)
    }

    final class Coordinator: NSObject, WKHTTPCookieStoreObserver {
        let onToken: (String) -> Void
        weak var store: WKHTTPCookieStore?
        private var delivered = false

        init(onToken: @escaping (String) -> Void) {
            self.onToken = onToken
        }

        func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            cookieStore.getAllCookies { [weak self] cookies in
                guard let self, !self.delivered,
                      let cookie = cookies.first(where: {
                          $0.name == GoogleAccount.oauthTokenCookie && ($0.domain == "google.com" || $0.domain.hasSuffix(".google.com"))
                      }),
                      !cookie.value.isEmpty else { return }
                self.delivered = true
                DispatchQueue.main.async { self.onToken(cookie.value) }
            }
        }
    }
}

struct SignInView: View {
    @EnvironmentObject var model: AppModel
    @State private var email = ""
    @State private var showingGoogle = false
    @State private var showPaste = false
    @State private var issueTokenURL = ""
    @State private var cookies = ""

    var body: some View {
        Form {
            Section {
                Text("Sign in with the Google account your smoke alarm is in. You do this once. The app then stays signed in until you change your Google password.")
                TextField("Google email address", text: $email)
                    .textContentType(.username)
                Button("Sign in with Google") { showingGoogle = true }
                    .keyboardShortcut(.defaultAction)
                    .disabled(model.busy || !email.contains("@"))
            } header: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Sign in")
                    Text("Settings for Nest Protect, not affiliated with Google.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    if let message = model.message {
                        Text(message).foregroundStyle(.red)
                    }
                    Text("Google's own page opens in a window. If it asks who will use this device, choose that you will, then agree. The page may then keep spinning, which is expected: the app closes it.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }

            Section {
                DisclosureGroup("Other way: paste values from a browser", isExpanded: $showPaste) {
                    Text("Use this only if Google sign-in above fails. See the README for where to find these two values.")
                        .font(.footnote).foregroundStyle(.secondary)
                    TextField("issue_token URL", text: $issueTokenURL, axis: .vertical)
                        .lineLimit(2...4)
                    SecureField("cookies", text: $cookies)
                    Button("Sign in with pasted values") {
                        Task { await model.saveSignIn(issueTokenURL: issueTokenURL, cookies: cookies) }
                    }
                    .disabled(model.busy || issueTokenURL.isEmpty || cookies.isEmpty)
                }
            }
        }
        .formStyle(.grouped)
        .sheet(isPresented: $showingGoogle) {
            VStack(spacing: 0) {
                HStack {
                    Text("Sign in to \(email)").font(.headline)
                    Spacer()
                    Button("Cancel") { showingGoogle = false }
                }
                .padding(10)
                GoogleSignInWebView { token in
                    showingGoogle = false
                    Task { await model.finishGoogleSignIn(email: email, oauthToken: token) }
                }
            }
            .frame(width: 480, height: 640)
        }
    }
}
