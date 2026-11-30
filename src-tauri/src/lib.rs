use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const LLM_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_PROMPT_CHARS: usize = 120_000;
const SYSTEM_PROMPT: &str = "You are CodeLens AI, a codebase explanation assistant. Answer only from the provided context and cite locations as [filePath:line].";
const SETTING_KEYS: [&str; 6] = [
    "CODELENS_PROVIDER",
    "OLLAMA_BASE_URL",
    "OLLAMA_MODEL",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_MODEL",
];

#[derive(Serialize)]
struct DesktopAnswer {
    answer: String,
    provider: &'static str,
    model: String,
}

/// Settings surfaced to the in-app Settings dialog. The API key itself is never
/// sent to the webview; the UI only learns whether one is stored.
#[derive(Serialize)]
struct LlmSettingsView {
    provider: String,
    provider_choice: String,
    model: String,
    base_url: String,
    has_api_key: bool,
    config_path: String,
    env_overrides: Vec<String>,
    ollama_base_url: String,
    ollama_model: String,
    openai_base_url: String,
    openai_model: String,
    error: Option<String>,
}

#[derive(Deserialize)]
struct LlmSettingsInput {
    provider: String,
    ollama_base_url: Option<String>,
    ollama_model: Option<String>,
    openai_base_url: Option<String>,
    openai_model: Option<String>,
    /// `None` keeps the stored key, an empty string removes it.
    api_key: Option<String>,
}

enum Provider {
    Ollama {
        base_url: String,
        model: String,
    },
    OpenAi {
        api_key: String,
        base_url: String,
        model: String,
    },
}

fn parse_env_file(path: &Path) -> Vec<(String, String)> {
    let Ok(contents) = fs::read_to_string(path) else {
        return Vec::new();
    };

    contents
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let line = line.strip_prefix("export ").unwrap_or(line);
            let (key, value) = line.split_once('=')?;
            let key = key.trim();
            if key.is_empty() {
                return None;
            }
            let value = value
                .trim()
                .trim_matches(|character| character == '"' || character == '\'');
            if value.is_empty() {
                return None;
            }
            Some((key.to_string(), value.to_string()))
        })
        .collect()
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

fn config_path() -> Option<PathBuf> {
    home_dir().map(|home| home.join(".codelens").join("config.json"))
}

fn read_config_values() -> HashMap<String, String> {
    let Some(path) = config_path() else {
        return HashMap::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return HashMap::new();
    };
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&raw) else {
        return HashMap::new();
    };

    map.into_iter()
        .filter_map(|(key, value)| value.as_str().map(|value| (key, value.to_string())))
        .collect()
}

fn write_config_values(values: &HashMap<String, String>) -> Result<PathBuf, String> {
    let path = config_path().ok_or_else(|| {
        "Could not locate the home directory for ~/.codelens/config.json.".to_string()
    })?;

    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)
            .map_err(|error| format!("Could not create {}: {error}", dir.display()))?;
    }

    let mut entries: Vec<(&String, &String)> = values.iter().collect();
    entries.sort_by(|left, right| left.0.cmp(right.0));
    let object: serde_json::Map<String, Value> = entries
        .into_iter()
        .map(|(key, value)| (key.to_string(), Value::String(value.to_string())))
        .collect();
    let body = serde_json::to_string_pretty(&Value::Object(object))
        .map_err(|error| format!("Could not serialize settings: {error}"))?;

    fs::write(&path, format!("{body}\n"))
        .map_err(|error| format!("Could not write {}: {error}", path.display()))?;

    Ok(path)
}

/// Empty values delete the key instead of storing an unusable setting.
fn set_setting(values: &mut HashMap<String, String>, key: &str, value: Option<String>) {
    match value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        Some(value) => {
            values.insert(key.to_string(), value.to_string());
        }
        None => {
            values.remove(key);
        }
    }
}

/// Keys supplied by the environment or a sibling `.env`, which win over the
/// saved config file.
fn env_setting_keys() -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();

    for key in SETTING_KEYS {
        let set = std::env::var(key)
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false);
        if set {
            keys.push(key.to_string());
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for (key, _) in parse_env_file(&dir.join(".env")) {
                if SETTING_KEYS.contains(&key.as_str()) && !keys.contains(&key) {
                    keys.push(key);
                }
            }
        }
    }

    keys
}

/// Precedence: real environment variables, then `.env` next to the executable,
/// then `~/.codelens/config.json`. Nothing is compiled into the binary.
fn load_settings() -> HashMap<String, String> {
    let mut settings = HashMap::new();

    for key in SETTING_KEYS {
        if let Ok(value) = std::env::var(key) {
            let value = value.trim();
            if !value.is_empty() {
                settings.insert(key.to_string(), value.to_string());
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for (key, value) in parse_env_file(&dir.join(".env")) {
                settings.entry(key).or_insert(value);
            }
        }
    }

    for (key, value) in read_config_values() {
        if !value.trim().is_empty() {
            settings.entry(key).or_insert(value);
        }
    }

    settings
}

fn resolve_provider(settings: &HashMap<String, String>) -> Result<Provider, String> {
    let choice = settings
        .get("CODELENS_PROVIDER")
        .map(|value| value.trim().to_ascii_lowercase());

    let wants_ollama = matches!(choice.as_deref(), Some("ollama") | Some("local"));
    let wants_openai = matches!(
        choice.as_deref(),
        Some("openai") | Some("openai-compatible") | Some("api")
    );

    if wants_ollama {
        return Ok(Provider::Ollama {
            base_url: settings
                .get("OLLAMA_BASE_URL")
                .cloned()
                .unwrap_or_else(|| "http://localhost:11434".to_string()),
            model: settings
                .get("OLLAMA_MODEL")
                .cloned()
                .unwrap_or_else(|| "llama3.2".to_string()),
        });
    }

    if wants_openai {
        let api_key = settings
            .get("OPENAI_API_KEY")
            .filter(|value| !value.is_empty())
            .cloned()
            .ok_or_else(|| {
                "The API provider is selected but no API key is saved. Open Settings in the AI panel and add your key."
                    .to_string()
            })?;

        return Ok(Provider::OpenAi {
            api_key,
            base_url: settings
                .get("OPENAI_BASE_URL")
                .cloned()
                .unwrap_or_else(|| "https://api.openai.com/v1".to_string()),
            model: settings
                .get("OPENAI_MODEL")
                .cloned()
                .unwrap_or_else(|| "gpt-4o-mini".to_string()),
        });
    }

    if let Some(api_key) = settings
        .get("OPENAI_API_KEY")
        .filter(|value| !value.is_empty())
    {
        return Ok(Provider::OpenAi {
            api_key: api_key.clone(),
            base_url: settings
                .get("OPENAI_BASE_URL")
                .cloned()
                .unwrap_or_else(|| "https://api.openai.com/v1".to_string()),
            model: settings
                .get("OPENAI_MODEL")
                .cloned()
                .unwrap_or_else(|| "gpt-4o-mini".to_string()),
        });
    }

    if settings.contains_key("OLLAMA_MODEL") || settings.contains_key("OLLAMA_BASE_URL") {
        return Ok(Provider::Ollama {
            base_url: settings
                .get("OLLAMA_BASE_URL")
                .cloned()
                .unwrap_or_else(|| "http://localhost:11434".to_string()),
            model: settings
                .get("OLLAMA_MODEL")
                .cloned()
                .unwrap_or_else(|| "llama3.2".to_string()),
        });
    }

    Err(
        "No LLM configured. Open Settings in the AI panel to add an Ollama model or an API key."
            .to_string(),
    )
}

fn explain_blocking(prompt: String) -> Result<DesktopAnswer, String> {
    let provider = resolve_provider(&load_settings())?;
    let agent = ureq::AgentBuilder::new().timeout(LLM_TIMEOUT).build();

    match provider {
        Provider::Ollama { base_url, model } => {
            let url = format!("{}/api/generate", base_url.trim_end_matches('/'));
            let response = agent
                .post(&url)
                .send_json(json!({
                    "model": model.clone(),
                    "prompt": prompt,
                    "stream": false,
                    "options": { "temperature": 0.2 }
                }))
                .map_err(|error| format!("Ollama request failed: {error}"))?;

            let body: Value = response
                .into_json()
                .map_err(|error| format!("Ollama returned invalid JSON: {error}"))?;
            let answer = body
                .get("response")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string();

            if answer.is_empty() {
                return Err("Ollama returned an empty response.".to_string());
            }

            Ok(DesktopAnswer {
                answer,
                provider: "ollama",
                model,
            })
        }
        Provider::OpenAi {
            api_key,
            base_url,
            model,
        } => {
            let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
            let response = agent
                .post(&url)
                .set("authorization", &format!("Bearer {api_key}"))
                .send_json(json!({
                    "model": model.clone(),
                    "temperature": 0.2,
                    "messages": [
                        { "role": "system", "content": SYSTEM_PROMPT },
                        { "role": "user", "content": prompt }
                    ]
                }))
                .map_err(|error| format!("LLM endpoint request failed: {error}"))?;

            let body: Value = response
                .into_json()
                .map_err(|error| format!("LLM endpoint returned invalid JSON: {error}"))?;
            let answer = body["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or("")
                .trim()
                .to_string();

            if answer.is_empty() {
                return Err("LLM endpoint returned an empty response.".to_string());
            }

            Ok(DesktopAnswer {
                answer,
                provider: "openai-compatible",
                model,
            })
        }
    }
}

#[tauri::command]
async fn explain_desktop(prompt: String) -> Result<DesktopAnswer, String> {
    if prompt.trim().is_empty() {
        return Err("Prompt is empty.".to_string());
    }
    if prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err("Prompt is too large for the desktop explainer.".to_string());
    }

    tauri::async_runtime::spawn_blocking(move || explain_blocking(prompt))
        .await
        .map_err(|error| format!("LLM task failed: {error}"))?
}

fn settings_view() -> LlmSettingsView {
    let saved = read_config_values();
    let effective = load_settings();

    let (provider, model, base_url, error) = match resolve_provider(&effective) {
        Ok(Provider::Ollama { base_url, model }) => ("ollama".to_string(), model, base_url, None),
        Ok(Provider::OpenAi {
            base_url, model, ..
        }) => ("openai-compatible".to_string(), model, base_url, None),
        Err(message) => (
            "none".to_string(),
            String::new(),
            String::new(),
            Some(message),
        ),
    };

    let provider_choice = saved
        .get("CODELENS_PROVIDER")
        .map(|value| value.trim().to_ascii_lowercase())
        .filter(|value| value == "ollama" || value == "openai-compatible")
        .unwrap_or_else(|| match provider.as_str() {
            "openai-compatible" => "openai-compatible".to_string(),
            _ => "ollama".to_string(),
        });

    LlmSettingsView {
        provider,
        provider_choice,
        model,
        base_url,
        has_api_key: effective
            .get("OPENAI_API_KEY")
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false),
        config_path: config_path()
            .map(|path| path.display().to_string())
            .unwrap_or_default(),
        env_overrides: env_setting_keys(),
        ollama_base_url: saved.get("OLLAMA_BASE_URL").cloned().unwrap_or_default(),
        ollama_model: saved.get("OLLAMA_MODEL").cloned().unwrap_or_default(),
        openai_base_url: saved.get("OPENAI_BASE_URL").cloned().unwrap_or_default(),
        openai_model: saved.get("OPENAI_MODEL").cloned().unwrap_or_default(),
        error,
    }
}

#[tauri::command]
fn get_llm_settings() -> Result<LlmSettingsView, String> {
    Ok(settings_view())
}

#[tauri::command]
fn save_llm_settings(input: LlmSettingsInput) -> Result<LlmSettingsView, String> {
    let provider = input.provider.trim().to_ascii_lowercase();
    if provider != "ollama" && provider != "openai-compatible" {
        return Err("Choose either the ollama or openai-compatible provider.".to_string());
    }

    let mut values = read_config_values();
    values.insert("CODELENS_PROVIDER".to_string(), provider);
    set_setting(&mut values, "OLLAMA_BASE_URL", input.ollama_base_url);
    set_setting(&mut values, "OLLAMA_MODEL", input.ollama_model);
    set_setting(&mut values, "OPENAI_BASE_URL", input.openai_base_url);
    set_setting(&mut values, "OPENAI_MODEL", input.openai_model);
    if let Some(api_key) = input.api_key {
        set_setting(&mut values, "OPENAI_API_KEY", Some(api_key));
    }

    write_config_values(&values)?;
    Ok(settings_view())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            explain_desktop,
            get_llm_settings,
            save_llm_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running CodeLens AI");
}
