// Preserve the original records before converting the old multi-chat format.
export function migrateConversation(state) {
  if (state.singleConversationVersion === 1) return state;
  const active = Array.isArray(state.messages) ? state.messages : [];
  const saved = Array.isArray(state.history) ? state.history : [];
  if (saved.length) {
    state.legacyConversations = structuredClone({ chatId: state.chatId, messages: active, history: saved });
    const conversations = [...saved.map((chat, order) => ({ chat, order })), { chat: { id: state.chatId, messages: active }, order: saved.length }];
    // IDs were created from Date.now(). Keep stable order for IDs that are not timestamps.
    if (conversations.every(({chat}) => /^\d{10,}$/.test(String(chat?.id || '')))) {
      conversations.sort((a, b) => Number(a.chat.id) - Number(b.chat.id) || a.order - b.order);
    }
    state.messages = conversations.flatMap(({chat}) => Array.isArray(chat?.messages) ? chat.messages : []);
  } else {
    state.messages = active;
  }
  delete state.history;
  delete state.chatId;
  state.singleConversationVersion = 1;
  return state;
}
