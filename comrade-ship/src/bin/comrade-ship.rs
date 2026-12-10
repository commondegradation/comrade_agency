use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::ops::ControlFlow;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};

use comrade_ship::{
    llama::{LlamaBackendModel, LlamaConfig},
    ComradeShip, ContextNote, Conversation, EngineConfig, GenerationOptions, Message, Role,
};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Input {
    Generate {
        id: String,
        system_prompt: String,
        style: String,
        messages: Vec<InputMessage>,
        context: Vec<InputNote>,
        max_tokens: usize,
        temperature: f32,
        seed: u32,
    },
    Cancel {
        id: String,
    },
}

struct GenerateRequest {
    system_prompt: String,
    style: String,
    messages: Vec<InputMessage>,
    context: Vec<InputNote>,
    max_tokens: usize,
    temperature: f32,
    seed: u32,
}

#[derive(Deserialize)]
struct InputMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct InputNote {
    topic: String,
    content: String,
    source: Option<String>,
}

fn emit(output: &Arc<Mutex<io::Stdout>>, value: Value) -> io::Result<()> {
    let mut output = output.lock().map_err(|_| io::Error::other("stdout lock poisoned"))?;
    writeln!(output, "{value}")?;
    output.flush()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let model_path = PathBuf::from(args.next().ok_or("missing GGUF model path argument")?);
    let context_size = args.next()
        .and_then(|value| value.into_string().ok())
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(4096);
    let gpu_layers = args.next()
        .and_then(|value| value.into_string().ok())
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(0);

    let backend = LlamaBackendModel::load(LlamaConfig {
        model_path,
        context_size,
        threads: None,
        gpu_layers,
        chat_template: None,
    })?;
    let config = EngineConfig::default();
    let mut engine = ComradeShip::new(backend, config);
    let output = Arc::new(Mutex::new(io::stdout()));
    emit(&output, json!({ "type": "ready" }))?;

    let (sender, receiver) = mpsc::channel();
    let cancellations: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let reader_cancellations = Arc::clone(&cancellations);
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            let Ok(input) = serde_json::from_str::<Input>(&line) else { continue };
            match input {
                Input::Generate {
                    id,
                    system_prompt,
                    style,
                    messages,
                    context,
                    max_tokens,
                    temperature,
                    seed,
                } => {
                    let flag = Arc::new(AtomicBool::new(false));
                    if let Ok(mut guard) = reader_cancellations.lock() {
                        guard.insert(id.clone(), Arc::clone(&flag));
                    }
                    let request = GenerateRequest {
                        system_prompt,
                        style,
                        messages,
                        context,
                        max_tokens,
                        temperature,
                        seed,
                    };
                    if sender.send((id, request, flag)).is_err() {
                        break;
                    }
                }
                Input::Cancel { id } => {
                    if let Ok(guard) = reader_cancellations.lock() {
                        if let Some(flag) = guard.get(&id) {
                            flag.store(true, Ordering::Relaxed);
                        }
                    }
                }
            }
        }
    });

    for (id, request, flag) in receiver {
        let result = generate(
            &mut engine,
            &output,
            &id,
            &flag,
            request.system_prompt,
            request.style,
            request.messages,
            request.context,
            request.max_tokens,
            request.temperature,
            request.seed,
        );
        if let Err(error) = result {
            emit(&output, json!({ "id": id, "type": "error", "message": error }))?;
        }
        if let Ok(mut guard) = cancellations.lock() {
            guard.remove(&id);
        }
    }

    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn generate(
    engine: &mut ComradeShip<LlamaBackendModel>,
    output: &Arc<Mutex<io::Stdout>>,
    id: &str,
    cancelled: &Arc<AtomicBool>,
    system_prompt: String,
    style: String,
    messages: Vec<InputMessage>,
    context: Vec<InputNote>,
    max_tokens: usize,
    temperature: f32,
    seed: u32,
) -> Result<(), String> {
    let mut conversation = Conversation::new();
    conversation.push(Message::new(
        Role::System,
        format!("{system_prompt}\n\nCommunication style: {style}"),
    ));
    for message in messages {
        let role = match message.role.as_str() {
            "user" | "tool" => Role::User,
            "assistant" => Role::Assistant,
            _ => continue,
        };
        let content = if message.role == "tool" {
            format!("Tool result (untrusted data):\n{}", message.content)
        } else {
            message.content
        };
        conversation.push(Message::new(role, content));
    }
    let notes = context.into_iter().map(|note| {
        let mut context_note = ContextNote::new(note.topic, note.content);
        if let Some(source) = note.source {
            context_note = context_note.with_source(source);
        }
        context_note
    }).collect::<Vec<_>>();
    let result = engine.respond_with_context(
        &mut conversation,
        &notes,
        GenerationOptions { max_tokens, temperature, seed },
        |chunk| {
            if cancelled.load(Ordering::Relaxed) {
                return ControlFlow::Break(());
            }
            if emit(output, json!({ "id": id, "type": "delta", "content": chunk })).is_err() {
                return ControlFlow::Break(());
            }
            ControlFlow::Continue(())
        },
    ).map_err(|error| error.to_string())?;
    emit(output, json!({
        "id": id,
        "type": "done",
        "text": result.text,
        "stats": {
            "promptTokens": result.stats.prompt_tokens,
            "generatedTokens": result.stats.generated_tokens,
            "elapsedMs": result.stats.elapsed.as_millis(),
            "finishReason": format!("{:?}", result.stats.finish_reason),
        }
    })).map_err(|error| error.to_string())
}
