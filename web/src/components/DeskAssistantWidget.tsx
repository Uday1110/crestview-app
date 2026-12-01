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
            <div>
              <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>Desk Assistant</div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                {activeApplicationId ? `Context: ${activeApplicationId}` : `Screen: ${location.pathname}`}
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

          <div className="locked-note" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0 }}>
            🔒 Assistive use only. A qualified human underwriter makes every policy decision.
          </div>

          <div className="assistant-messages">
            {messages.map((m) => (
              <div
                key={m.id}
                className={m.role === 'user' ? 'assistant-msg-user' : 'assistant-msg-bot'}
              >
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
                {m.meta && (
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {m.meta}
                  </div>
                )}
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
      >
        {open ? 'Hide Assistant' : 'Desk Assistant'}
      </button>
    </div>
  );
}
