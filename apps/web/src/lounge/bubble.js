// Speech bubbles: each live chat line also appears above the sender's avatar, on top of their name label,
// so it follows the avatar. One bubble per label; a newer line replaces it. Text only, never HTML.
const SHOW_MS = 6000, PER_CHAR_MS = 60, MAX_MS = 12000;

/** Shows `text` above `label` (a positioned name label element) for a few seconds; longer lines stay a little longer. */
export function showBubble(label,text) {
  if(!label) return;
  label.querySelector(':scope > .chat-bubble')?.remove();
  clearTimeout(label.bubbleTimer);
  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  const body = document.createElement('span'); body.textContent = text;
  bubble.append(body); label.append(bubble);
  label.bubbleTimer = setTimeout(() => bubble.remove(),Math.min(MAX_MS,SHOW_MS + text.length*PER_CHAR_MS));
}
