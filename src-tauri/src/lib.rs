#[cfg(desktop)]
mod updates;
#[cfg(desktop)]
mod stream;
#[cfg(desktop)]
mod cache;
#[cfg(desktop)]
mod media;
use serde::{Deserialize, Serialize};

#[cfg(any(target_os = "linux", target_os = "windows"))]
use tauri::Manager;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
struct DesktopGoogleAuthRequest {
    api_key: String,
    auth_domain: String,
    project_id: String,
    app_id: String,
    state: String,
    include_drive: bool,
    locale: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopGoogleAuthResult {
    id_token: Option<String>,
    access_token: Option<String>,
}

#[cfg(desktop)]
mod desktop_auth {
    use super::{DesktopGoogleAuthRequest, DesktopGoogleAuthResult};
    use serde::Deserialize;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::time::{Duration, Instant};
    use tauri::Manager;
    use tauri_plugin_opener::OpenerExt;

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct CallbackPayload {
        state: String,
        id_token: Option<String>,
        access_token: Option<String>,
        error: Option<String>,
    }

    fn build_auth_page_html(req: &DesktopGoogleAuthRequest) -> String {
        let is_pt = req.locale.starts_with("pt");
        let is_ja = req.locale.starts_with("ja");

        let (title, heading, subtitle, button_label, cancel_label, signing_label) =
            if is_pt {
                (
                    "Entrar no REPLAY",
                    "Conectar conta Google ao REPLAY",
                    "Use sua conta Google para sincronizar sua biblioteca, perfis e Google Drive no aplicativo desktop.",
                    "Continuar com Google",
                    "Cancelar",
                    "Autenticando com o Google…",
                )
            } else if is_ja {
                (
                    "REPLAY にサインイン",
                    "REPLAY に Google アカウントを接続",
                    "Google アカウントでライブラリ・プロフィール・Google ドライブをデスクトップアプリと同期します。",
                    "Google で続行",
                    "キャンセル",
                    "Google で認証中…",
                )
            } else {
                (
                    "Sign in to REPLAY",
                    "Connect Google Account to REPLAY",
                    "Sign in with Google to sync your library, profiles, and Google Drive with the REPLAY desktop app.",
                    "Continue with Google",
                    "Cancel",
                    "Signing in with Google…",
                )
            };

        let subtitle = if !req.include_drive {
            if is_pt { "Entre para sincronizar sua biblioteca e seus perfis." }
            else if is_ja { "ログインしてライブラリとプロフィールを同期してください。" }
            else { "Sign in to sync your library and profiles." }
        } else { subtitle };
        let cfg_json = serde_json::json!({
            "firebaseConfig": {
                "apiKey": req.api_key,
                "authDomain": req.auth_domain,
                "projectId": req.project_id,
                "appId": req.app_id,
            },
            "state": req.state,
            "includeDrive": req.include_drive,
            "copy": {
                "signing": signing_label,
            }
        })
        .to_string()
        .replace("</", "<\\/");

        format!(
            r#"<!doctype html>
<html lang="{lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title}</title>
  <style>
    :root {{
      color-scheme: light dark;
      --bg: #f5f5f7;
      --surface: #ffffff;
      --border: rgba(0, 0, 0, 0.08);
      --fg: #1d1d1f;
      --muted: #6e6e73;
      --accent: #0071e3;
      --accent-hover: #0077ed;
      --subtle: rgba(0, 0, 0, 0.05);
      --danger: #d70015;
    }}
    @media (prefers-color-scheme: dark) {{
      :root {{
        --bg: #141416;
        --surface: #1d1d20;
        --border: rgba(255, 255, 255, 0.1);
        --fg: #f5f5f7;
        --muted: #a1a1a6;
        --accent: #0a84ff;
        --accent-hover: #2191ff;
        --subtle: rgba(255, 255, 255, 0.08);
        --danger: #ff453a;
      }}
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: var(--bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }}
    .card {{
      width: 100%;
      max-width: 420px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 32px 28px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.12);
      text-align: center;
    }}
    .badge {{
      width: 48px;
      height: 48px;
      margin: 0 auto 18px;
      border-radius: 14px;
      background: var(--accent);
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 20px;
      letter-spacing: -0.02em;
    }}
    h1 {{
      margin: 0 0 10px;
      font-size: 21px;
      line-height: 1.25;
      letter-spacing: -0.02em;
      font-weight: 600;
    }}
    p {{
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: var(--muted);
    }}
    .actions {{
      margin-top: 24px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }}
    button {{
      height: 42px;
      border-radius: 999px;
      border: 0;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 150ms ease, opacity 150ms ease;
    }}
    button:focus-visible {{
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }}
    button:disabled {{
      opacity: 0.6;
      cursor: default;
    }}
    .primary {{
      background: var(--accent);
      color: #fff;
    }}
    .primary:hover:not(:disabled) {{
      background: var(--accent-hover);
    }}
    .secondary {{
      background: var(--subtle);
      color: var(--fg);
    }}
    .status {{
      margin-top: 14px;
      font-size: 13px;
      color: var(--muted);
      min-height: 18px;
    }}
    .error {{
      color: var(--danger);
    }}
  </style>
</head>
<body>
  <main class="card">
    <div class="badge" aria-hidden="true">R</div>
    <h1 id="title">{heading}</h1>
    <p id="subtitle">{subtitle}</p>
    <div class="actions" id="actions">
      <button type="button" class="primary" id="signin-btn" disabled>{button_label}</button>
      <button type="button" class="secondary" id="cancel-btn">{cancel_label}</button>
    </div>
    <p class="status" id="status" role="status"></p>
  </main>
  <script type="application/json" id="replay-auth-cfg">{cfg_json}</script>
  <script type="module" src="/auth.js"></script>
</body>
</html>"#,
            lang = if is_pt { "pt-BR" } else if is_ja { "ja" } else { "en" },
            title = title,
            heading = heading,
            subtitle = subtitle,
            button_label = button_label,
            cancel_label = cancel_label,
            cfg_json = cfg_json
        )
    }

    #[test]
    fn callback_requires_local_origin() {
        for valid in [true, false] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let port = addr.port();
            let origin = if valid { format!("http://localhost:{port}") } else { "https://example.org".into() };
            let mut client = TcpStream::connect(addr).unwrap();
            write!(client, "POST /callback HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: {origin}\r\nContent-Length: 2\r\n\r\n{{}}").unwrap();
            let (mut server, _) = listener.accept().unwrap();
            assert_eq!(read_http_request(&mut server, port).is_some(), valid);
        }
    }

    fn read_http_request(stream: &mut TcpStream, port: u16) -> Option<(String, String, Vec<u8>)> {
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

        let mut buf = Vec::with_capacity(4096);
        let mut chunk = [0u8; 2048];
        let mut header_end: Option<usize> = None;

        while header_end.is_none() && buf.len() < 16 * 1024 {
            match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                    }
                }
                Err(_) => break,
            }
        }

        let header_end = header_end?;
        let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
        let mut lines = header_str.lines();
        let request_line = lines.next()?;
        let mut parts = request_line.split_whitespace();
        let method = parts.next()?.to_string();
        let path = parts.next()?.to_string();

        let expected_host = format!("localhost:{port}");
        let mut valid_host = false;
        let mut valid_origin = false;
        let mut content_length: usize = 0;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                if k.eq_ignore_ascii_case("host") {
                    valid_host = v.trim() == expected_host;
                }
                if k.eq_ignore_ascii_case("origin") {
                    valid_origin = v.trim() == format!("http://{expected_host}");
                }
                if k.eq_ignore_ascii_case("content-length") {
                    if let Ok(len) = v.trim().parse::<usize>() {
                        content_length = len.min(64 * 1024);
                    }
                }
            }
        }

        if !valid_host || (method == "POST" && !valid_origin) {
            write_response(stream, "403 Forbidden", "text/plain", b"");
            return None;
        }
        let mut body = buf[header_end..].to_vec();
        while body.len() < content_length {
            let remaining = content_length - body.len();
            let to_read = remaining.min(chunk.len());
            match stream.read(&mut chunk[..to_read]) {
                Ok(0) => break,
                Ok(n) => body.extend_from_slice(&chunk[..n]),
                Err(_) => break,
            }
        }
        body.truncate(content_length);

        Some((method, path, body))
    }

    fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
        let header = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
            body.len()
        );
        let _ = stream.write_all(header.as_bytes());
        let _ = stream.write_all(body);
        let _ = stream.flush();
    }

    fn focus_main_window(app: &tauri::AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    pub fn run_loopback_handoff(
        app: tauri::AppHandle,
        req: DesktopGoogleAuthRequest,
    ) -> Result<DesktopGoogleAuthResult, String> {
        let listener_v4 = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| format!("Não foi possível iniciar o servidor local de login: {e}"))?;
        let port = listener_v4
            .local_addr()
            .map_err(|e| format!("Não foi possível ler a porta local de login: {e}"))?
            .port();
        let _ = listener_v4.set_nonblocking(true);

        // Also bind IPv6 loopback on the same port when supported (Windows 11 resolves localhost to ::1 first)
        let listener_v6 = TcpListener::bind(("::1", port)).ok();
        if let Some(ref l6) = listener_v6 {
            let _ = l6.set_nonblocking(true);
        }

        let auth_page_html = build_auth_page_html(&req);
        let auth_url = format!("http://localhost:{port}/auth");

        app.opener()
            .open_url(auth_url.as_str(), None::<&str>)
            .map_err(|e| format!("Não foi possível abrir o navegador para login: {e}"))?;

        let deadline = Instant::now() + Duration::from_secs(180);

        while Instant::now() < deadline {
            let accepted = listener_v4
                .accept()
                .ok()
                .or_else(|| listener_v6.as_ref().and_then(|l6| l6.accept().ok()));

            let Some((mut stream, _addr)) = accepted else {
                std::thread::sleep(Duration::from_millis(25));
                continue;
            };

            let Some((method, path, body)) = read_http_request(&mut stream, port) else {
                continue;
            };

            let route = path.split('?').next().unwrap_or("/");

            if method == "GET" && (route == "/auth" || route == "/") {
                write_response(
                    &mut stream,
                    "200 OK",
                    "text/html; charset=utf-8",
                    auth_page_html.as_bytes(),
                );
                continue;
            }

            if method == "GET" && route == "/auth.js" {
                write_response(&mut stream, "200 OK", "text/javascript; charset=utf-8",
                    include_bytes!("../target/desktop-auth/auth.js"));

                continue;
            }

            if method == "POST" && route == "/callback" {
                let parsed: Result<CallbackPayload, _> = serde_json::from_slice(&body);
                match parsed {
                    Ok(payload) if payload.state == req.state => {
                        if payload.error.is_none()
                            && payload.id_token.as_deref().unwrap_or("").trim().is_empty()
                            && payload.access_token.as_deref().unwrap_or("").trim().is_empty()
                        {
                            write_response(&mut stream, "400 Bad Request", "text/plain", b"");
                            continue;
                        }
                        write_response(
                            &mut stream,
                            "200 OK",
                            "application/json; charset=utf-8",
                            br#"{"ok":true}"#,
                        );
                        focus_main_window(&app);

                        if let Some(err_code) = payload.error {
                            return Err(err_code);
                        }

                        return Ok(DesktopGoogleAuthResult {
                            id_token: payload.id_token,
                            access_token: payload.access_token,
                        });
                    }
                    _ => {
                        write_response(
                            &mut stream,
                            "403 Forbidden",
                            "application/json; charset=utf-8",
                            br#"{"error":"invalid_state"}"#,
                        );
                    }
                }
                continue;
            }

            write_response(&mut stream, "204 No Content", "text/plain", b"");
        }

        Err("timeout".to_string())
    }
}

#[tauri::command]
async fn desktop_google_auth_handoff(
    app: tauri::AppHandle,
    request: DesktopGoogleAuthRequest,
) -> Result<DesktopGoogleAuthResult, String> {
    #[cfg(desktop)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            desktop_auth::run_loopback_handoff(app, request)
        })
        .await
        .map_err(|e| format!("Falha interna na autenticação desktop: {e}"))?
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, request);
        Err("desktop_auth_unsupported_on_mobile".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init());
    #[cfg(not(desktop))]
    let builder=builder.invoke_handler(tauri::generate_handler![desktop_google_auth_handoff]);

    #[cfg(desktop)]
    let builder = builder
        .manage(stream::Sessions::default())
        .invoke_handler(tauri::generate_handler![desktop_google_auth_handoff, stream::open_media, stream::close_media, updates::check_desktop_update])
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    let context = tauri::generate_context!();
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    let context = {
        // The 1.4.0 Workbox worker serves a precached index for every navigation
        // except /api/* and /installer.html*. Tauri resolves this local path via
        // its embedded SPA fallback, bypassing the stale document on first launch
        // without changing the origin or touching profile storage.
        let mut context = context;
        let revision = option_env!("GITHUB_SHA").unwrap_or(env!("CARGO_PKG_VERSION"));
        if let Some(main) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "main") {
            main.url = tauri::WebviewUrl::App(format!("api/replay-{revision}.html").into());
        }
        context
    };

    builder
        .setup(|_app| {
            // Remove the native OS titlebar on Linux & Windows so REPLAY renders
            // a dedicated macOS-style custom window titlebar with functional
            // traffic-light controls. macOS retains native OS overlay traffic lights.
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }
            Ok(())
        })
        .run(context)
        .expect("error while running REPLAY Tauri application");
}
