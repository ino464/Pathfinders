function turnLabel(role) {
  return role === "assistant" ? "Pathfinders" : "You";
}

// Chat history stays in the graph's client state. This component
// only presents its current conversation state. With no turns
// yet it shows what to do next, which depends on whether an idea
// is selected (#110).
export function ChatPanel({
  turns = [],
  isPending = false,
  error = null,
  hasSelection = true
}) {
  return (
    <section
      aria-label="Chat conversation"
      className="chat-panel">
      <h2>Chat</h2>
      {turns.length === 0 ? (
        <p className="chat-panel__empty">
          {hasSelection
            ? "No messages yet. Ask about the selected ideas to start a conversation."
            : "No messages yet. Select an idea on the canvas, then ask about it here."}
        </p>
      ) : (
        <ol className="chat-panel__turns">
          {turns.map((turn, index) => (
            <li
              key={`${turn.role}-${index}`}
              className={`chat-panel__turn chat-panel__turn--${turn.role}`}>
              <strong>{turnLabel(turn.role)}</strong>
              <p className="chat-panel__text">{turn.content}</p>
            </li>
          ))}
        </ol>
      )}
      {isPending && <p role="status">Thinking…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
