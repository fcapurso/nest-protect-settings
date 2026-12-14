# Can Protect sign in on an Android phone: findings

Spike `android-sign-in-spike`, run on 13 December 2026. Plan:
`docs/superpowers/plans/2026-12-13-android-sign-in-spike.md`.

## Answer

Go with conditions. Google's Android sign-in endpoint answered an Android app, and a
plain JVM, at the application level when the request was sent without ALPN, and
Google's sign-in page loaded in an Android WebView and showed its email field. The
conditions are that the real sign-in on a real phone is still unproven (see the last
section) and that the app must send the token swap without ALPN, because offering ALPN
makes the endpoint fail.

## What was run

All of it on GitHub Actions, workflow `android-spike`, branch
`spike/android-sign-in-probe` (never merged), commit
`ec3702e16f4e59a242f83e1dcf672b95dde696a2`. The final run is
https://github.com/fcapurso/nest-protect-settings/actions/runs/49167874242.
Two earlier runs are
https://github.com/fcapurso/nest-protect-settings/actions/runs/49166998106
(the Android job failed to build because the package name had no dot, the JVM job
passed) and
https://github.com/fcapurso/nest-protect-settings/actions/runs/49167427944
(first working Android run, which lost the ALPN line to a binary-output filter and
polled the page for only three seconds). Neither failure is about Google.

| Job | Environment as the log names it |
|---|---|
| `jvm` | runner image ubuntu-26.04 version 20261129.15.1, Temurin 17.0.21+2 |
| `android` | the same runner image, Android emulator 37.3.10.0, system image `system-images;android-34;google_apis;x86_64`, WebView `com.google.android.webview` 113.0.5672.136 |

Every request used made-up values: `probe@example.com`, the token `oauth2_4/madeup` and
a fixed fake android id. The runner is in a data centre (Azure, northcentralus), not on
a home line, so Google may treat it differently from a phone.

## Findings

### 1. TLS without ALPN on the JVM

Without ALPN the endpoint answered, with TLS 1.3. With ALPN offered it picked h2 and
then failed the HTTP/1.1 request, so it behaves as the Mac app's rule says.

```
PROBE jvm no-alpn tls=TLSv1.3 alpn= status=[HTTP/1.1 403 Forbidden] body=[17|Error=BadAuthentication|0||]
PROBE jvm alpn-h2-http1.1 tls=TLSv1.3 alpn=h2 status=[           d                               http2_handshake_failed] body=[]
```

`Error=BadAuthentication` for a made-up token is the answer the app expects. The second
case did not return an HTTP/1.1 answer at all. Google chose h2 and replied with an
HTTP/2 frame carrying `http2_handshake_failed`.

### 2. TLS without ALPN on Android

Both the platform `SSLSocketFactory` (Conscrypt) and `HttpsURLConnection` reached the
endpoint on the API 34 emulator.

```
PROBE android no-alpn tls=TLSv1.3 alpn=null status=[HTTP/1.1 403 Forbidden] body=[17|Error=BadAuthentication|0||]
PROBE android alpn-h2-http1.1 tls=TLSv1.3 alpn=h2 status=[(binary h2 frame)...http2_handshake_failed] body=[]
PROBE android https-url-connection status=403 body=[Error=BadAuthentication]
```

`HttpsURLConnection` gets an application-level answer too, so on Android it is the
simplest transport. It does not offer ALPN to this host here. That is observed on this
image only, and it is not documented behaviour, so the app should keep the raw socket
as a fallback.

### 3. The sign-in page in a WebView

`EmbeddedSetup` loaded, redirected to `accounts.google.com/v3/signin/identifier` and
showed the Android add-account page. Both user agents gave the same result, and no
"This browser or app may not be secure" page appeared.

```
PROBE webview default-ua userAgent=[Mozilla/5.0 (Linux; Android 14; sdk_gphone64_x86_64 Build/UE1A.230829.050; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/113.0.5672.136 Mobile Safari/537.36]
PROBE webview default-ua attempt=8 result="{"title":"Sign in - Google Accounts","email":false,"inputs":["text:identifier","text:ca","hidden:ct",...],"h1":"Sign in","url":"accounts.google.com/v3/signin/identifier","text":"Loading Sign in Use your Google Account. The account will be added to this device and available to other Google apps. ... Email or phone Forgot email? Next Create accou"}"
PROBE webview no-wv-ua effectiveUserAgent=[Mozilla/5.0 (Linux; Android 14; sdk_gphone64_x86_64 Build/UE1A.230829.050) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/113.0.5672.136 Mobile Safari/537.36]
PROBE webview no-wv-ua attempt=8 result="{"title":"Sign in - Google Accounts","email":false,...,"h1":"Sign in",...}"
```

The plan's test looked for `input[type=email]` and found none, because Google's page
uses `input[type=text][name=identifier]`, labelled "Email or phone". The field is
there and visible in the page text, so the question is answered yes. The page text is
the same in both user agents, so the default WebView user agent is enough. The
emulator's WebView is version 113, older than a current phone's. A current WebView may
differ.

### 4. Reading cookies back

`CookieManager.getCookie("https://accounts.google.com")` returned cookies after the
page loaded:

```
PROBE cookies accounts.google.com names=[__Host-GAPS, OTZ, NID]
```

These are names only. This probe saw only the cookie string, which has no flags, so it
cannot say which of them are HttpOnly. Google normally sets `NID` and `__Host-GAPS`
HttpOnly, so it is likely that HttpOnly cookies are readable, but that is an inference.
`CookieManager` documents that it returns the cookies the WebView would send, which
includes HttpOnly ones (not checked against developer.android.com in this run).
`oauth_token` appears only after a real sign-in, so it is unproven (below).

## What the Android app must do

- **Token swap transport.** Use `HttpsURLConnection` to
  `https://android.clients.google.com/auth` with `POST`, the form from
  `GoogleAccount.exchangeForm`, `Content-Type: application/x-www-form-urlencoded` and
  `User-Agent: GoogleAuth/1.4`. Keep a raw `SSLSocket` HTTP/1.1 client with no
  application protocols as the fallback, built as the JVM probe does. Never set
  application protocols on this host. Never use a client such as OkHttp that offers
  `h2` by default unless its protocol list is set to `http/1.1` alone and the result is
  shown to work, which this spike did not test.
- **WebView.** Load `https://accounts.google.com/EmbeddedSetup` with JavaScript and DOM
  storage on and the default user agent. Do not edit the user agent.
- **Cookie.** After sign-in, read `CookieManager.getInstance().getCookie` for
  `https://accounts.google.com`, split on `;` and take the cookie named
  `oauth_token`. Start from a clean `CookieManager` so an old session does not leak in.
- **Core.** The shared code must keep the rule of no Google identifiers beyond the two
  signature hashes and the package name already agreed.

## What is still unproven

- **The real sign-in on a real phone.** Only Filippo can do it, with his own Google
  account, and his combined Sprint 2 check of the Android app covers it. It will show
  whether `oauth_token` appears after sign-in, whether Google asks for a second step in
  the WebView, and whether the swap returns a `Token`.
- **A data centre against a home line.** Google may answer a runner differently from a
  phone.
- **HttpOnly flags.** The probe read names, not flags.
- **A current WebView.** The emulator image carries WebView 113.
