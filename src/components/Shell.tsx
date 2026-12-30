import { Detective } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { isOpen } from '../domain/triage';
import { ANALYSTS } from '../state/seedTriage';
import { useStore } from '../state/store';

function ResetButton() {
  const { resetDemo } = useStore();
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 5000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <>
      <button
        type="button"
        className={`btn small${armed ? ' danger' : ' ghost'}`}
        onClick={async () => {
          if (!armed) return setArmed(true);
          setArmed(false);
          await resetDemo();
          setDone(true);
        }}
      >
        {armed ? 'Click again to reset' : 'Reset demo data'}
      </button>
      <p className="toast" role="status" aria-live="polite">
        {done ? 'Demo data reset: rules, triage and notes are back to the seeded case.' : ''}
      </p>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { alerts, triage, settings, setSetting, meta } = useStore();
  const open = alerts.filter((a) => isOpen(triage[a.id])).length;
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  // Move focus to the page heading after client-side navigation, for screen reader and keyboard users.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    const h1 = mainRef.current?.querySelector('h1');
    if (h1 instanceof HTMLElement) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }, [pathname]);

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <Link to="/" className="brand" aria-label="Log Detective, case board">
          <Detective size={26} weight="duotone" aria-hidden="true" />
          <span className="brand-name">Log Detective</span>
          <span className="brand-org">Cedarline Health</span>
        </Link>
        <nav aria-label="Main" className="nav">
          <NavLink to="/" end>
            Case board
          </NavLink>
          <NavLink to="/alerts">
            Alerts{' '}
            <span className="count" aria-label={`${open} open`}>
              {open}
            </span>
          </NavLink>
          <NavLink to="/search">Search</NavLink>
          <NavLink to="/rules">Rules</NavLink>
          <NavLink to="/entities">Entities</NavLink>
        </nav>
        <div className="top-tools">
          <label className="acting">
            <span>Acting as</span>
            <select value={settings.actingAs} onChange={(e) => setSetting('actingAs', e.target.value)}>
              {ANALYSTS.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <ResetButton />
        </div>
      </header>
      <main id="main" ref={mainRef}>
        {children}
      </main>
      <footer className="foot">
        <p>
          Cedarline Health is fictional.{' '}
          {meta ? `${meta.count.toLocaleString('en-US')} synthetic events` : 'Synthetic events'} from 14 to 27
          December 2026, times in US Eastern. Everything runs in this browser; nothing is sent anywhere.
        </p>
        <p>
          Built by <a href="https://afthab-in.github.io/">Syed Afthab</a>.
        </p>
      </footer>
    </div>
  );
}
