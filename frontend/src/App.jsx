import React, { useState } from 'react';
import Collect from './components/Collect.jsx';
import Admin from './components/Admin.jsx';

export default function App() {
  const [tab, setTab] = useState('collect');

  return (
    <>
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            ∑
          </span>
          <span className="brand-title">MathScript</span>
          <span className="brand-sub">/ DATA LAB</span>
        </div>

        <nav className="nav-tabs" aria-label="Primary navigation">
          <button
            type="button"
            className="nav-tab"
            aria-current={tab === 'collect' ? 'page' : undefined}
            onClick={() => setTab('collect')}
          >
            Contribute
          </button>
          <button
            type="button"
            className="nav-tab"
            aria-current={tab === 'admin' ? 'page' : undefined}
            onClick={() => setTab('admin')}
          >
            Admin
          </button>
        </nav>
      </header>

      <div hidden={tab !== 'collect'}>
        <Collect active={tab === 'collect'} />
      </div>
      <div hidden={tab !== 'admin'}>
        <Admin />
      </div>
    </>
  );
}
