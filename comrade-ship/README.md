# Comrade Ship

Comrade Ship — встраиваемое Rust-ядро для локальных языковых моделей. Это
библиотека, не отдельное приложение: она не запускает UI, CLI, сервер или
собственный async-runtime.

## Возможности

- Локальный inference по GGUF через `llama.cpp`; веса модели загружаются один
  раз и остаются в памяти между запросами.
- Потоковая выдача текста по мере генерации и остановка через `ControlFlow`.
- Форматирование диалога встроенным в модель chat template.
- Профиль общения и ограничение длины истории.
- Приём выбранных хост-приложением заметок/фактов с источниками. Ядро не
  хранит их и не выдает за проверенные факты.
- Отдельный `InferenceBackend` trait для подключения других локальных runtime.

## Быстрый старт

```rust,no_run
use std::ops::ControlFlow;

use comrade_ship::{
    llama::{LlamaBackendModel, LlamaConfig},
    ComradeShip, Conversation, EngineConfig, GenerationOptions,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let backend = LlamaBackendModel::load(LlamaConfig::new("models/model.gguf"))?;
    let mut engine = ComradeShip::new(backend, EngineConfig::default());
    let mut conversation = Conversation::new();
    conversation.push_user("Привет! Кратко расскажи, что ты умеешь.");

    let answer = engine.respond(
        &mut conversation,
        GenerationOptions::default(),
        |chunk| {
            print!("{chunk}");
            ControlFlow::Continue(())
        },
    )?;
    eprintln!(
        "\n{} токенов за {:?}",
        answer.stats.generated_tokens,
        answer.stats.elapsed
    );
    Ok(())
}
```

Для GUI/async-приложения перенесите вызов `respond` на собственный worker thread:
инференс синхронный и не блокирует runtime/UI, если вызывающая сторона запускает
его в пуле задач.

## Настройки модели

```rust,no_run
use comrade_ship::llama::LlamaConfig;

let mut config = LlamaConfig::new("models/model.gguf");
config.context_size = 8192;
config.threads = Some(8);
config.gpu_layers = 40;
// Укажите только если у GGUF отсутствует подходящий шаблон:
config.chat_template = Some("chatml".to_owned());
```

На Apple Silicon llama.cpp собирается с Metal и по умолчанию выгружает на GPU
все слои модели; если памяти не хватает, уменьшите `gpu_layers` (значение `0`
оставляет inference на CPU). Для CUDA включите feature `cuda`. Число
выгружаемых на GPU слоев задается параметром `gpu_layers`. Сборка без
встроенного llama.cpp доступна через `--no-default-features`, например если
приложение реализует собственный `InferenceBackend`.

Контекст, найденный приложением в своей базе тем/памяти, передается точечно:

```rust,ignore
engine.respond_with_context(&mut conversation, &notes, options, on_token)?;
```

Сами заметки и история остаются под управлением приложения. Начинайте
обсуждение с нового пользовательского сообщения; после успешного вызова
частичный или полный ответ автоматически добавляется в `Conversation`.

## Разработка

```sh
cargo test --no-default-features
cargo check
cargo build --release
```

`src/bin/comrade-ship.rs` is the line-oriented sidecar used by Comrade Agency. It
loads one GGUF model at startup, accepts generation/cancel JSON messages on stdin,
and writes token deltas and completion records to stdout. The app builds and manages
this process; applications embedding the library can continue to use the Rust API
directly.
