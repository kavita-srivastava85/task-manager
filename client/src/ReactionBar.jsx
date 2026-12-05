import { useEffect, useState } from 'react';
import { api } from './api';
import { IconBrokenHeart, IconHeart } from './icons';

const EMPTY = {
  heart: { count: 0, reacted: false },
  broken_heart: { count: 0, reacted: false },
};

export default function ReactionBar({ postId = null, replyId = null, initial }) {
  const [reactions, setReactions] = useState({ ...EMPTY, ...(initial || {}) });

  useEffect(() => {
    setReactions({ ...EMPTY, ...(initial || {}) });
  }, [
    initial?.heart?.count,
    initial?.heart?.reacted,
    initial?.broken_heart?.count,
    initial?.broken_heart?.reacted,
    postId,
    replyId,
  ]);

  async function toggle(kind) {
    try {
      const data = await api.toggleReaction({
        kind,
        postId,
        replyId,
      });
      setReactions({ ...EMPTY, ...(data.reactions || {}) });
    } catch {
      // ignore
    }
  }

  return (
    <div className="reaction-bar">
      <button
        type="button"
        className={`react-btn heart${reactions.heart?.reacted ? ' on' : ''}`}
        onClick={() => {
          void toggle('heart');
        }}
        aria-label="Like"
        title="Like"
      >
        <IconHeart />
        <span>{reactions.heart?.count || 0}</span>
      </button>
      <button
        type="button"
        className={`react-btn dislike${reactions.broken_heart?.reacted ? ' on' : ''}`}
        onClick={() => {
          void toggle('broken_heart');
        }}
        aria-label="Dislike"
        title="Dislike"
      >
        <IconBrokenHeart />
        <span>{reactions.broken_heart?.count || 0}</span>
      </button>
    </div>
  );
}
