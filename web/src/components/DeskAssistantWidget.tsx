import { useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { ApiError, apiFetch, type SafeUser } from '../api/client';
import { useAssistantContext } from '../context/AssistantContext';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

interface AskResponse {
  answer: string;
  mode: 'live' | 'offline';
  model: string;
  fallbackUsed: boolean;
  safetyNote: string;
}

function DeskAssistantIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {/* Underwriting shield with clinical verification sparkle */}
      <path
        d="M12 2.5L4.5 5.6V11.4C4.5 16.2 7.7 20.5 12 21.8C16.3 20.5 19.5 16.2 19.5 11.4V5.6L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.2L13.1 10.1L16 11.2L13.1 12.3L12 15.2L10.9 12.3L8 11.2L10.9 10.1L12 7.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function DeskAssistantWidget({ user }: { user: SafeUser }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'assistant',
      text: `Hi ${user.name.split(' ')[0]}, I'm your Crestview Desk Assistant (${user.role}). Ask me about the current screen, your permissions, or any open application.`,
      meta: 'Assistive guidance only',
    },
  ]);

  const location = useLocation();
  const { activeApplicationId } = useAssistantContext();

  const suggestions = activeApplicationId
    ? [
        `What is blocking ${activeApplicationId} and what should I do next?`,
        `Summarize ${activeApplicationId} triage and lab status`,
        'What can my role do on this screen?',
      ]
    : [
        'What can my role do on this screen?',
        'How do DPIA and Gemini fallback work?',
        'Why do some Waiver Candidates have no PDF?',
      ];

  async function sendQuestion(questionText: string) {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await apiFetch<AskResponse>('/api/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          currentRoute: location.pathname,
          applicationId: activeApplicationId,
          history: nextHistory,
        }),
      });

      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.answer,
        meta: `${res.model}${res.fallbackUsed ? ' · fallback' : ''}`,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach Desk Assistant');
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  return (
    <div className="assistant-root">
      {open && (
        <section className="assistant-panel" aria-label="Desk Assistant">
          <div className="assistant-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span className="assistant-header-badge">
                <DeskAssistantIcon size={16} />
              </span>
              <div>
                <div className="assistant-title">Desk Assistant</div>
                <div className="assistant-context">
                  {activeApplicationId ? `Context: ${activeApplicationId}` : `Screen: ${location.pathname}`}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setMessages([
                    {
                      id: 'welcome-msg',
                      role: 'assistant',
                      text: `Conversation cleared. Ask me about ${activeApplicationId ?? 'this screen'} anytime.`,
                      meta: 'Assistive guidance only',
                    },
                  ])
                }
              >
                Clear
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>

          <div className="locked-note" style={{ borderRadius: 0, borderTop: 0, borderRight: 0 }}>
            Assistive use only. A qualified human underwriter makes every policy decision.
          </div>

          <div className="assistant-messages">
            {messages.map((m) => (
              <div
                key={m.id}
                className={m.role === 'user' ? 'assistant-msg-user' : 'assistant-msg-bot'}
              >
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
                {m.meta && <div className="assistant-msg-meta">{m.meta}</div>}
              </div>
            ))}
            {sending && (
              <div className="assistant-msg-bot" style={{ color: 'var(--text-muted)' }}>
                Thinking...
              </div>
            )}
            {error && (
              <div className="inline-alert inline-alert-error" style={{ marginBottom: 0 }}>
                {error}
              </div>
            )}
          </div>

          <div className="assistant-chips">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                className="assistant-chip"
                disabled={sending}
                onClick={() => void sendQuestion(s)}
              >
                {s}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="assistant-form">
            <input
              type="text"
              className="input"
              aria-label="Ask Desk Assistant"
              placeholder="Ask about a case, rule, or next step..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={sending || !input.trim()}>
              Ask
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="btn btn-primary assistant-fab"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? 'Hide Assistant' : 'Desk Assistant'}
      >
        <span className="assistant-fab-icon">
          <DeskAssistantIcon size={18} />
        </span>
        <span>{open ? 'Hide Assistant' : 'Desk Assistant'}</span>
      </button>
    </div>
  );
}
