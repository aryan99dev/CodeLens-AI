use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const LLM_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_PROMPT_CHARS: usize = 120_000;
const SYSTEM_PROMPT: &str = "You are CodeLens AI, a codebase explanation assistant. Answer only from the provided context and cite locations as [filePath:line].";

#[derive(Serialize)]
struct DesktopAnswer {
    answer: String,
    provider: &'static str,
    model: String,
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

/// Precedence: real environment variables, then `.env` next to the executable,
/// then `~/.codelens/config.json`. Nothing is compiled into the binary.
fn load_settings() -> HashMap<String, String> {
    let mut settings = HashMap::new();

    for key in [
        "OLLAMA_BASE_URL",
        "OLLAMA_MODEL",
        "OPENAI_API_KEY",
        "OPENAI_BASE_URL",
        "OPENAI_MODEL",
    ] {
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

    if let Some(home) = home_dir() {
        let config_path = home.join(".codelens").join("config.json");
        if let Ok(raw) = fs::read_to_string(config_path) {
            if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&raw) {
                for (key, value) in map {
                    if let Some(value) = value.as_str().filter(|value| !value.is_empty()) {
                        settings.entry(key).or_insert_with(|| value.to_string());
                    }
                }
            }
        }
    }

    settings
}

fn resolve_provider(settings: &HashMap<String, String>) -> Result<Provider, String> {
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
        "No LLM configured. Set OPENAI_API_KEY or OLLAMA_MODEL in the environment, in a .env next to the executable, or in ~/.codelens/config.json."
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![explain_desktop])
        .run(tauri::generate_context!())
        .expect("error while running CodeLens AI");
}
