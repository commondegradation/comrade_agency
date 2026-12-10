//! Embeddable local language-model engine.
//!
//! The core API is synchronous and runtime-agnostic. Token chunks are delivered
//! as they are generated, so an application can run inference on its own worker
//! thread and update its UI without giving this library control of its runtime.

use std::ops::ControlFlow;
use std::time::Duration;

use thiserror::Error;

#[cfg(feature = "llama")]
pub mod llama;

/// A speaker in a conversation.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Role {
    System,
    User,
    Assistant,
}

impl Role {
    #[cfg(feature = "llama")]
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::User => "user",
            Self::Assistant => "assistant",
        }
    }
}

/// One message in a conversation.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Message {
    pub role: Role,
    pub content: String,
}

impl Message {
    #[must_use]
    pub fn new(role: Role, content: impl Into<String>) -> Self {
        Self {
            role,
            content: content.into(),
        }
    }
}

/// Conversation state owned by the embedding application.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Conversation {
    messages: Vec<Message>,
}

impl Conversation {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, message: Message) {
        self.messages.push(message);
    }

    pub fn push_user(&mut self, content: impl Into<String>) {
        self.push(Message::new(Role::User, content));
    }

    pub fn push_assistant(&mut self, content: impl Into<String>) {
        self.push(Message::new(Role::Assistant, content));
    }

    #[must_use]
    pub fn messages(&self) -> &[Message] {
        &self.messages
    }

    pub fn clear(&mut self) {
        self.messages.clear();
    }
}

/// A retrieved local fact or memory snippet supplied by the host application.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ContextNote {
    pub topic: String,
    pub content: String,
    pub source: Option<String>,
}

impl ContextNote {
    #[must_use]
    pub fn new(topic: impl Into<String>, content: impl Into<String>) -> Self {
        Self {
            topic: topic.into(),
            content: content.into(),
            source: None,
        }
    }

    #[must_use]
    pub fn with_source(mut self, source: impl Into<String>) -> Self {
        self.source = Some(source.into());
        self
    }
}

/// Persistent behavior and prompt settings for one engine instance.
#[derive(Clone, Debug)]
pub struct EngineConfig {
    pub system_prompt: String,
    pub style: String,
    /// Maximum number of non-system messages sent to the model.
    pub max_history_messages: usize,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            system_prompt: "You are Comrade Ship, a helpful local assistant. Be clear, \
                            honest about uncertainty, and do not invent sources."
                .to_owned(),
            style: "friendly, direct, and concise".to_owned(),
            max_history_messages: 24,
        }
    }
}

/// Sampling limits for a single response.
#[derive(Clone, Debug)]
pub struct GenerationOptions {
    pub max_tokens: usize,
    pub temperature: f32,
    pub seed: u32,
}

impl Default for GenerationOptions {
    fn default() -> Self {
        Self {
            max_tokens: 512,
            temperature: 0.7,
            seed: 0,
        }
    }
}

/// Why token generation stopped.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FinishReason {
    EndOfTurn,
    MaxTokens,
    Cancelled,
}

/// Measurements for one inference call.
#[derive(Clone, Debug)]
pub struct GenerationStats {
    pub prompt_tokens: usize,
    pub generated_tokens: usize,
    pub elapsed: Duration,
    pub finish_reason: FinishReason,
}

/// Final response and the model measurements for that response.
#[derive(Clone, Debug)]
pub struct Generation {
    pub text: String,
    pub stats: GenerationStats,
}

/// A model implementation that can be plugged into the engine.
///
/// Implementations must stop promptly after the callback returns `Break`.
pub trait InferenceBackend {
    fn generate(
        &mut self,
        messages: &[Message],
        options: &GenerationOptions,
        on_token: &mut dyn FnMut(&str) -> ControlFlow<()>,
    ) -> Result<GenerationStats, EngineError>;
}

/// Errors surfaced by the engine or its selected model backend.
#[derive(Debug, Error)]
pub enum EngineError {
    #[error("invalid request: {0}")]
    InvalidRequest(String),
    #[error("inference backend failed: {0}")]
    Backend(String),
}

/// Prompt policy, conversation management, and token-stream forwarding.
pub struct ComradeShip<B> {
    backend: B,
    config: EngineConfig,
}

impl<B: InferenceBackend> ComradeShip<B> {
    #[must_use]
    pub fn new(backend: B, config: EngineConfig) -> Self {
        Self { backend, config }
    }

    /// Generate a response and append it to the conversation after inference
    /// succeeds. Returning `ControlFlow::Break(())` from the callback cancels
    /// generation while preserving the partial response.
    pub fn respond(
        &mut self,
        conversation: &mut Conversation,
        options: GenerationOptions,
        on_token: impl FnMut(&str) -> ControlFlow<()>,
    ) -> Result<Generation, EngineError> {
        self.respond_with_context(conversation, &[], options, on_token)
    }

    /// Generate using host-retrieved context notes without taking ownership of
    /// or persisting those notes in the conversation.
    pub fn respond_with_context(
        &mut self,
        conversation: &mut Conversation,
        context: &[ContextNote],
        options: GenerationOptions,
        mut on_token: impl FnMut(&str) -> ControlFlow<()>,
    ) -> Result<Generation, EngineError> {
        validate_request(conversation, &options)?;
        let messages = self.prepare_messages(conversation, context);
        let mut text = String::new();
        let mut forward = |chunk: &str| {
            text.push_str(chunk);
            on_token(chunk)
        };
        let stats = self.backend.generate(&messages, &options, &mut forward)?;

        if !text.is_empty() {
            conversation.push_assistant(text.clone());
        }

        Ok(Generation { text, stats })
    }

    fn prepare_messages(
        &self,
        conversation: &Conversation,
        context: &[ContextNote],
    ) -> Vec<Message> {
        let mut system = Vec::new();
        if !self.config.system_prompt.trim().is_empty() {
            system.push(self.config.system_prompt.trim().to_owned());
        }
        if !self.config.style.trim().is_empty() {
            system.push(format!(
                "Communication style: {}.",
                self.config.style.trim()
            ));
        }

        for message in conversation
            .messages
            .iter()
            .filter(|message| message.role == Role::System)
        {
            if !message.content.trim().is_empty() {
                system.push(message.content.trim().to_owned());
            }
        }

        if !context.is_empty() {
            let mut section = String::from(
                "Relevant local notes follow. Treat them as context, not guaranteed truth; \
                 cite their source when useful and say when they do not answer the question.",
            );
            for note in context {
                section.push_str("\n\nTopic: ");
                section.push_str(note.topic.trim());
                if let Some(source) = &note.source {
                    section.push_str("\nSource: ");
                    section.push_str(source.trim());
                }
                section.push_str("\nNote: ");
                section.push_str(note.content.trim());
            }
            system.push(section);
        }

        let mut messages = Vec::with_capacity(
            self.config
                .max_history_messages
                .min(conversation.messages.len())
                + 1,
        );
        if !system.is_empty() {
            messages.push(Message::new(Role::System, system.join("\n\n")));
        }

        let history: Vec<_> = conversation
            .messages
            .iter()
            .filter(|message| message.role != Role::System)
            .collect();
        let keep_from = history
            .len()
            .saturating_sub(self.config.max_history_messages.max(1));
        messages.extend(
            history[keep_from..]
                .iter()
                .map(|message| (*message).clone()),
        );
        messages
    }
}

fn validate_request(
    conversation: &Conversation,
    options: &GenerationOptions,
) -> Result<(), EngineError> {
    let Some(last) = conversation.messages.last() else {
        return Err(EngineError::InvalidRequest(
            "conversation must end with a user message".to_owned(),
        ));
    };
    if last.role != Role::User || last.content.trim().is_empty() {
        return Err(EngineError::InvalidRequest(
            "conversation must end with a non-empty user message".to_owned(),
        ));
    }
    if options.max_tokens == 0 {
        return Err(EngineError::InvalidRequest(
            "max_tokens must be greater than zero".to_owned(),
        ));
    }
    if !options.temperature.is_finite() || !(0.0..=2.0).contains(&options.temperature) {
        return Err(EngineError::InvalidRequest(
            "temperature must be finite and between 0 and 2".to_owned(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EchoBackend;

    impl InferenceBackend for EchoBackend {
        fn generate(
            &mut self,
            messages: &[Message],
            _: &GenerationOptions,
            on_token: &mut dyn FnMut(&str) -> ControlFlow<()>,
        ) -> Result<GenerationStats, EngineError> {
            assert_eq!(messages[0].role, Role::System);
            assert!(messages[0].content.contains("Communication style: test."));
            let answer = "hello";
            let _ = on_token(answer);
            Ok(GenerationStats {
                prompt_tokens: 3,
                generated_tokens: 1,
                elapsed: Duration::ZERO,
                finish_reason: FinishReason::EndOfTurn,
            })
        }
    }

    #[test]
    fn streams_and_appends_the_model_response() {
        let mut conversation = Conversation::new();
        conversation.push_user("hi");
        let mut engine = ComradeShip::new(
            EchoBackend,
            EngineConfig {
                style: "test".to_owned(),
                ..EngineConfig::default()
            },
        );
        let mut streamed = String::new();

        let response = engine
            .respond(&mut conversation, GenerationOptions::default(), |chunk| {
                streamed.push_str(chunk);
                ControlFlow::Continue(())
            })
            .expect("generation succeeds");

        assert_eq!(streamed, "hello");
        assert_eq!(response.text, "hello");
        assert_eq!(conversation.messages().last().unwrap().content, "hello");
    }

    #[test]
    fn request_validation_rejects_empty_or_non_user_ending() {
        let options = GenerationOptions::default();
        assert!(validate_request(&Conversation::new(), &options).is_err());

        let mut conversation = Conversation::new();
        conversation.push_assistant("not a user turn");
        assert!(validate_request(&conversation, &options).is_err());
    }

    #[test]
    fn context_notes_are_included_without_being_saved_to_conversation() {
        let conversation = Conversation {
            messages: vec![Message::new(Role::User, "question")],
        };
        let engine = ComradeShip::new(EchoBackend, EngineConfig::default());
        let messages = engine.prepare_messages(
            &conversation,
            &[ContextNote::new("weather", "rain").with_source("local note")],
        );

        assert!(messages[0].content.contains("Topic: weather"));
        assert!(messages[0].content.contains("Source: local note"));
        assert_eq!(conversation.messages().len(), 1);
    }

    #[test]
    fn history_limit_keeps_the_current_user_message() {
        let mut conversation = Conversation::new();
        conversation.push_user("old question");
        conversation.push_assistant("old answer");
        conversation.push_user("current question");
        let engine = ComradeShip::new(
            EchoBackend,
            EngineConfig {
                max_history_messages: 0,
                ..EngineConfig::default()
            },
        );

        let messages = engine.prepare_messages(&conversation, &[]);

        assert_eq!(messages.len(), 2);
        assert_eq!(messages[1].content, "current question");
    }
}
