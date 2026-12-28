export function RichText({ text, onHashtagClick, onMentionClick }) {
  if (!text) return null;
  const parts = String(text).split(/(#[a-zA-Z0-9_]{2,32}|@[a-zA-Z0-9_]{3,32})/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('#') && part.length > 2) {
          const tag = part.slice(1).toLowerCase();
          return (
            <button
              key={i}
              type="button"
              className="inline-token hashtag"
              onClick={(e) => {
                e.stopPropagation();
                onHashtagClick?.(tag);
              }}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('@') && part.length > 3) {
          const username = part.slice(1);
          return (
            <button
              key={i}
              type="button"
              className="inline-token mention"
              onClick={(e) => {
                e.stopPropagation();
                onMentionClick?.(username);
              }}
            >
              {part}
            </button>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
