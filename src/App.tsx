export function App() {
  return (
    <main
      style={{
        minHeight: '100%',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
        padding: '24px',
      }}
    >
      <section
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          padding: '16px 20px',
          backgroundColor: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '10px',
        }}
      >
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <line x1="8" y1="9" x2="20" y2="8" stroke="var(--border-strong)" strokeWidth="1.5" />
          <line x1="8" y1="9" x2="15" y2="20" stroke="var(--border-strong)" strokeWidth="1.5" />
          <line x1="20" y1="8" x2="15" y2="20" stroke="var(--border-strong)" strokeWidth="1.5" />
          <circle cx="8" cy="9" r="4" fill="var(--accent-purple)" />
          <circle cx="20" cy="8" r="3" fill="var(--text-primary)" />
          <circle cx="15" cy="20" r="3.5" fill="var(--accent-purple-strong)" />
        </svg>
        <div>
          <div style={{ fontSize: '15px', fontWeight: 600, letterSpacing: '-0.01em' }}>
            AG-CF.Graph
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            Obsidian Telemetry Workbench — Initializing
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;
