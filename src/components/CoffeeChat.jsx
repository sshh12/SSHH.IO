import SITE from '../site-data';
import './Index.css';

function CoffeeChat() {
  // Copy is mirrored in coffeeMdBody (scripts/generate-agent-surface.mjs),
  // which feeds the prerendered /coffee-chat HTML and coffee-chat.md — keep in sync.
  return (
    <main className="page">
      <a href="/" className="page-back">&larr; Back</a>
      <h1 className="page-title">Coffee Chat</h1>
      <p className="coffee-subtitle">Let's grab a virtual coffee and chat about AI, cybersecurity, startups, or your career.</p>

      <div className="coffee-cta">
        {/* data-excite: the footer (public/shear.js) reacts while this is hovered or focused */}
        <a
          href={SITE.coffeeChat.scheduleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="cta-button"
          data-excite="schedule"
        >
          Schedule a Coffee Chat
        </a>
      </div>

      <div className="prose">
        <h2>What I'm excited to discuss</h2>
        <ul>
          <li><strong>AI & Agents</strong> - Latest developments, practical applications, industry insights</li>
          <li><strong>Cybersecurity</strong> - AI-powered attacks, AI-native defenses, securing agents</li>
          <li><strong>Career advice</strong> - Navigating tech careers, transitioning into AI/ML</li>
          <li><strong>Demo feedback</strong> - Get thoughts on your AI projects or startup ideas</li>
          <li><strong>Industry perspectives</strong> - AI landscape, market trends, technical challenges</li>
        </ul>

        <h2>Who typically reaches out</h2>
        <p>
          I regularly chat with <strong>students</strong> exploring AI careers, <strong>startup founders</strong> building
          AI products, and <strong>VCs/investors</strong> seeking industry perspectives.
        </p>

        <h2>Where</h2>
        <p>
          Available for virtual chats or in-person coffee in <strong>San Francisco</strong> (Embarcadero/Montgomery area).
        </p>

        <h2>What this isn't for</h2>
        <ul>
          <li><strong>Recruitment</strong> - I'm not looking to join another AI startup right now</li>
          <li><strong>Pure referrals</strong> - You will not get a referral from a coffee chat. Happy to give general advice, and if you're interested in opportunities, apply directly to{' '}
            <a href="https://abnormal.ai/careers" target="_blank" rel="noopener noreferrer">
              Abnormal AI
            </a>
          </li>
          <li><strong>Sales pitches</strong> - This is for genuine conversation, not selling me services</li>
        </ul>
      </div>
    </main>
  );
}

export default CoffeeChat;
