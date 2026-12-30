import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Loading } from './components/ui';
import { useStore } from './state/store';
import { CaseBoard } from './views/CaseBoard';
import { NotFound } from './views/NotFound';

const Alerts = lazy(() => import('./views/Alerts'));
const CaseFile = lazy(() => import('./views/CaseFile'));
const Search = lazy(() => import('./views/Search'));
const Rules = lazy(() => import('./views/Rules'));
const RuleEditor = lazy(() => import('./views/RuleEditor'));
const Entities = lazy(() => import('./views/Entities'));
const Entity = lazy(() => import('./views/Entity'));

export function App() {
  const { load } = useStore();
  return (
    <Shell>
      {load.status === 'loading' ? (
        <Loading label="Reading fourteen days of logs and running the detection rules..." />
      ) : load.status === 'error' ? (
        <div className="error-box" role="alert">
          <h1>The log engine did not start</h1>
          <p>{load.message}</p>
          <p>
            Reload the page to try again. If it keeps failing, this browser may block web workers or
            IndexedDB.
          </p>
        </div>
      ) : (
        <Suspense fallback={<Loading label="Opening the file..." />}>
          <Routes>
            <Route path="/" element={<CaseBoard />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/alerts/:id" element={<CaseFile />} />
            <Route path="/search" element={<Search />} />
            <Route path="/rules" element={<Rules />} />
            <Route path="/rules/new" element={<RuleEditor />} />
            <Route path="/rules/:id" element={<RuleEditor />} />
            <Route path="/entities" element={<Entities />} />
            <Route path="/entities/:kind/:value" element={<Entity />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      )}
    </Shell>
  );
}
