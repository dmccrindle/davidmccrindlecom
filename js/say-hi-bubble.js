// "Say Hi" bubble, fixed bottom-right (same look as the portfolio's).
// Pages with a fixed bar along the bottom set data-sayhi-offset on <body> (px) to sit above it.
const offset = 28 + (Number(document.body.dataset.sayhiOffset) || 0);

const style = document.createElement('style');
style.textContent = `
  .sayhi-bubble {
    position: fixed; bottom: ${offset}px; right: 28px; z-index: 300;
    display: flex; align-items: center; gap: 10px;
    width: 52px; height: 52px; padding: 0 16px; overflow: hidden; white-space: nowrap;
    border-radius: 0; background: #000; color: #fff; text-decoration: none;
    box-shadow: 0 4px 20px rgba(0,0,0,0.25);
    font-family: 'Inter', sans-serif;
    transition: width 0.5s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s ease, background 0.2s ease;
  }
  .sayhi-bubble.expanded { width: 130px; }
  .sayhi-bubble:hover { background: #222; box-shadow: 0 6px 28px rgba(0,0,0,0.35); }
  .sayhi-icon { flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; }
  .sayhi-label { font-size: 15px; font-weight: 700; opacity: 0; transform: translateX(-6px); transition: opacity 0.3s ease 0.25s, transform 0.3s ease 0.25s; }
  .sayhi-bubble.expanded .sayhi-label { opacity: 1; transform: none; }
  @media (max-width: 600px) { .sayhi-bubble { right: 16px; bottom: ${offset - 12}px; } }
`;
document.head.appendChild(style);

const a = document.createElement('a');
a.className = 'sayhi-bubble';
a.href = '/say-hi/';
a.setAttribute('aria-label', 'Say Hi');
a.innerHTML = `<span class="sayhi-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></span><span class="sayhi-label">Say "Hi"</span>`;
document.body.appendChild(a);
setTimeout(() => a.classList.add('expanded'), 1200);

// Once the footer scrolls into view, ride up with it so the bubble never covers the footer text.
const footer = document.querySelector('footer, .site-footer');
if (footer) {
  let queued = false;
  const place = () => {
    queued = false;
    const base = parseFloat(getComputedStyle(a).bottom) || offset;
    const lift = Math.max(0, innerHeight - footer.getBoundingClientRect().top + 16 - base);
    a.style.transform = lift ? `translateY(${-lift}px)` : '';
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  place();
}
