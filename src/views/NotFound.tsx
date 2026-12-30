import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="page not-found">
      <h1>This page is not in the case files</h1>
      <p className="typed">
        The trail goes cold here. The address may be mistyped, or the page never existed.
      </p>
      <p>
        <Link to="/" className="btn">
          Back to the case board
        </Link>
      </p>
    </div>
  );
}
