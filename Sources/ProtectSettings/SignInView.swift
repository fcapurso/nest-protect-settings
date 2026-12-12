import SwiftUI

struct SignInView: View {
    @EnvironmentObject var model: AppModel
    @State private var issueTokenURL = ""
    @State private var cookies = ""

    var body: some View {
        Form {
            Section {
                Text("""
                This app signs in the same way the web version of the official app does. You copy two values \
                from your browser once. They are kept in your Mac's Keychain and never leave this Mac except \
                to sign in with Google.
                """)
                Text("""
                1. In Chrome, open a normal window (not private) and press Option-Command-I. Open the Network tab.
                2. Type issueToken in the filter box. Go to home.nest.com and sign in with Google.
                3. Click the call that starts with iframerpc. Copy the whole Request URL. That is the issue_token URL.
                4. Type oauth2/iframe in the filter box. Click the last iframe call. Under Request Headers, copy the \
                whole cookie value, without the word cookie. That is the cookies value.
                5. Close the tab. Do not sign out of home.nest.com, which would end this sign-in.
                """)
                .font(.callout)
                .textSelection(.enabled)
            } header: {
                Text("Sign in")
            }

            Section {
                TextField("issue_token URL", text: $issueTokenURL, axis: .vertical)
                    .lineLimit(2...4)
                SecureField("cookies", text: $cookies)
            } footer: {
                if let message = model.message {
                    Text(message).foregroundStyle(.red)
                }
            }

            Section {
                Button("Sign in and read the alarm") {
                    Task { await model.saveSignIn(issueTokenURL: issueTokenURL, cookies: cookies) }
                }
                .disabled(model.busy || issueTokenURL.isEmpty || cookies.isEmpty)
                .keyboardShortcut(.defaultAction)
            }
        }
        .formStyle(.grouped)
    }
}
