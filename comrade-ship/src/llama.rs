//! Local GGUF inference powered by llama.cpp.

use std::ops::ControlFlow;
use std::path::PathBuf;
use std::pin::pin;
use std::sync::OnceLock;
use std::time::Instant;

use llama_cpp_2::context::params::LlamaContextParams;
use llama_cpp_2::llama_backend::LlamaBackend;
use llama_cpp_2::llama_batch::LlamaBatch;
use llama_cpp_2::model::params::LlamaModelParams;
use llama_cpp_2::model::{LlamaChatMessage, LlamaChatTemplate, LlamaModel};
use llama_cpp_2::sampling::LlamaSampler;
use llama_cpp_2::token::LlamaToken;

use crate::{
    EngineError, FinishReason, GenerationOptions, GenerationStats, InferenceBackend, Message, Role,
};

/// Runtime settings for loading one local GGUF model.
#[derive(Clone, Debug)]
pub struct LlamaConfig {
    pub model_path: PathBuf,
    pub context_size: u32,
    pub threads: Option<usize>,
    /// Number of transformer layers to offload. Use `u32::MAX` for all layers.
    pub gpu_layers: u32,
    /// Override the chat template only when the model's embedded template is
    /// absent or intentionally unsuitable.
    pub chat_template: Option<String>,
}

impl LlamaConfig {
    #[must_use]
    pub fn new(model_path: impl Into<PathBuf>) -> Self {
        Self {
            model_path: model_path.into(),
            context_size: 4096,
            threads: None,
            gpu_layers: default_gpu_layers(),
            chat_template: None,
        }
    }
}

/// A loaded llama.cpp model. Model weights stay resident between responses.
pub struct LlamaBackendModel {
    backend: &'static LlamaBackend,
    model: LlamaModel,
    template: LlamaChatTemplate,
    context_size: u32,
    threads: i32,
}

impl LlamaBackendModel {
    /// Load a GGUF model once and retain it for subsequent generations.
    pub fn load(config: LlamaConfig) -> Result<Self, EngineError> {
        if !config.model_path.is_file() {
            return Err(EngineError::Backend(format!(
                "GGUF model file does not exist: {}",
                config.model_path.display()
            )));
        }
        if config.context_size == 0 || config.context_size > i32::MAX as u32 {
            return Err(EngineError::InvalidRequest(
                "context_size must be between 1 and i32::MAX".to_owned(),
            ));
        }
        if let Some(threads) = config.threads {
            if threads == 0 || threads > i32::MAX as usize {
                return Err(EngineError::InvalidRequest(
                    "threads must be between 1 and i32::MAX".to_owned(),
                ));
            }
        }

        let backend = llama_backend()?;
        let model_params = pin!(LlamaModelParams::default().with_n_gpu_layers(config.gpu_layers));
        let model = LlamaModel::load_from_file(backend, &config.model_path, &model_params)
            .map_err(|error| EngineError::Backend(error.to_string()))?;
        let template = match config.chat_template {
            Some(template) => LlamaChatTemplate::new(&template)
                .map_err(|error| EngineError::Backend(error.to_string()))?,
            None => model
                .chat_template(None)
                .map_err(|error| EngineError::Backend(format!(
                    "model has no usable embedded chat template; set LlamaConfig.chat_template: {error}"
                )))?,
        };
        let threads = config
            .threads
            .map(|value| value as i32)
            .unwrap_or_else(default_thread_count);

        Ok(Self {
            backend,
            model,
            template,
            context_size: config.context_size,
            threads,
        })
    }

    fn render_prompt(&self, messages: &[Message]) -> Result<String, EngineError> {
        let chat = messages
            .iter()
            .map(|message| {
                LlamaChatMessage::new(message.role.as_str().to_owned(), message.content.clone())
                    .map_err(|error| EngineError::Backend(error.to_string()))
            })
            .collect::<Result<Vec<_>, _>>()?;
        self.model
            .apply_chat_template(&self.template, &chat, true)
            .map_err(|error| EngineError::Backend(error.to_string()))
    }

    fn fit_prompt(
        &self,
        messages: &[Message],
        max_tokens: usize,
    ) -> Result<(Vec<LlamaToken>, usize), EngineError> {
        let context_size = self.context_size as usize;
        if max_tokens >= context_size {
            return Err(EngineError::InvalidRequest(format!(
                "max_tokens ({max_tokens}) must be smaller than context_size ({context_size})"
            )));
        }
        let mut prompt_messages = messages.to_vec();
        loop {
            let prompt = self.render_prompt(&prompt_messages)?;
            let tokens = self.model.vocab().tokenize(prompt.as_bytes(), true, true);
            if tokens.len() < context_size {
                if tokens.is_empty() {
                    return Err(EngineError::Backend(
                        "the rendered prompt contains no model tokens".to_owned(),
                    ));
                }
                let available_tokens =
                    available_output_tokens(context_size, tokens.len(), max_tokens);
                return Ok((tokens, available_tokens));
            }

            let last_conversation_message = prompt_messages
                .iter()
                .rposition(|message| message.role != Role::System);
            let oldest_removable =
                prompt_messages
                    .iter()
                    .enumerate()
                    .position(|(index, message)| {
                        message.role != Role::System && Some(index) != last_conversation_message
                    });
            let Some(index) = oldest_removable else {
                return Err(EngineError::InvalidRequest(format!(
                    "system prompt and latest user message exceed the {context_size}-token context"
                )));
            };
            prompt_messages.remove(index);
        }
    }
}

impl InferenceBackend for LlamaBackendModel {
    fn generate(
        &mut self,
        messages: &[Message],
        options: &GenerationOptions,
        on_token: &mut dyn FnMut(&str) -> ControlFlow<()>,
    ) -> Result<GenerationStats, EngineError> {
        let started = Instant::now();
        let (prompt_tokens, max_tokens) = self.fit_prompt(messages, options.max_tokens)?;
        let prompt_token_count = prompt_tokens.len();
        let context_params = LlamaContextParams::default()
            .with_n_ctx(std::num::NonZeroU32::new(self.context_size))
            .with_n_threads(self.threads)
            .with_n_threads_batch(self.threads);
        let mut context = self
            .model
            .new_context(self.backend, context_params)
            .map_err(|error| EngineError::Backend(error.to_string()))?;
        let batch_size = context.n_batch() as usize;
        if batch_size == 0 {
            return Err(EngineError::Backend(
                "llama.cpp configured a zero-sized prompt batch".to_owned(),
            ));
        }
        let mut batch = LlamaBatch::new(batch_size, 1);
        let last_index = i32::try_from(prompt_tokens.len() - 1)
            .map_err(|_| EngineError::InvalidRequest("rendered prompt is too large".to_owned()))?;
        for (chunk_index, chunk) in prompt_tokens.chunks(batch_size).enumerate() {
            batch.clear();
            let chunk_start = chunk_index * batch_size;
            for (offset, token) in chunk.iter().copied().enumerate() {
                let position = i32::try_from(chunk_start + offset).map_err(|_| {
                    EngineError::InvalidRequest("rendered prompt is too large".to_owned())
                })?;
                batch
                    .add(token, position, &[0], position == last_index)
                    .map_err(|error| EngineError::Backend(error.to_string()))?;
            }
            context
                .decode(&mut batch)
                .map_err(|error| EngineError::Backend(error.to_string()))?;
        }

        let mut sampler = LlamaSampler::chain_simple([
            LlamaSampler::temp(options.temperature),
            LlamaSampler::dist(options.seed),
        ]);
        let mut decoder = encoding_rs::UTF_8.new_decoder();
        let mut generated_tokens = 0;
        let mut finish_reason = FinishReason::MaxTokens;
        let mut next_position = last_index + 1;

        while generated_tokens < max_tokens {
            let token = sampler.sample(&context, batch.n_tokens() - 1);
            sampler.accept(token);
            if self.model.vocab().is_eog(token) {
                finish_reason = FinishReason::EndOfTurn;
                break;
            }

            generated_tokens += 1;
            let piece = self.model.vocab().token_to_piece(token, true, None);
            let mut chunk = String::with_capacity(
                decoder
                    .max_utf8_buffer_length(piece.len())
                    .unwrap_or(piece.len()),
            );
            let (_, _, _) = decoder.decode_to_string(&piece, &mut chunk, false);
            if !chunk.is_empty() && on_token(&chunk).is_break() {
                finish_reason = FinishReason::Cancelled;
                break;
            }

            if generated_tokens < max_tokens {
                batch.clear();
                batch
                    .add(token, next_position, &[0], true)
                    .map_err(|error| EngineError::Backend(error.to_string()))?;
                context
                    .decode(&mut batch)
                    .map_err(|error| EngineError::Backend(error.to_string()))?;
                next_position += 1;
            }
        }

        if finish_reason != FinishReason::Cancelled {
            let mut tail = String::new();
            let _ = decoder.decode_to_string(&[], &mut tail, true);
            if !tail.is_empty() && on_token(&tail).is_break() {
                finish_reason = FinishReason::Cancelled;
            }
        }

        Ok(GenerationStats {
            prompt_tokens: prompt_token_count,
            generated_tokens,
            elapsed: started.elapsed(),
            finish_reason,
        })
    }
}

fn available_output_tokens(
    context_size: usize,
    prompt_tokens: usize,
    requested_max_tokens: usize,
) -> usize {
    requested_max_tokens.min(context_size.saturating_sub(prompt_tokens))
}

#[cfg(test)]
mod tests {
    use super::available_output_tokens;

    #[test]
    fn generation_budget_uses_remaining_context_without_exceeding_request() {
        assert_eq!(available_output_tokens(4096, 3000, 4095), 1096);
        assert_eq!(available_output_tokens(4096, 3000, 512), 512);
    }
}

fn llama_backend() -> Result<&'static LlamaBackend, EngineError> {
    static BACKEND: OnceLock<Result<LlamaBackend, String>> = OnceLock::new();
    match BACKEND.get_or_init(|| LlamaBackend::init().map_err(|error| error.to_string())) {
        Ok(backend) => Ok(backend),
        Err(error) => Err(EngineError::Backend(format!(
            "failed to initialize llama.cpp: {error}"
        ))),
    }
}

fn default_thread_count() -> i32 {
    std::thread::available_parallelism()
        .map(|count| count.get().min(i32::MAX as usize) as i32)
        .unwrap_or(1)
}

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
fn default_gpu_layers() -> u32 {
    u32::MAX
}

#[cfg(not(all(target_os = "macos", target_arch = "aarch64")))]
fn default_gpu_layers() -> u32 {
    0
}
