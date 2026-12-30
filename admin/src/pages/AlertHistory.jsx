import { useEffect, useState } from 'react';
import { adminApi } from '../services/api';
import AlertTable from '../components/AlertTable';

export default function AlertHistory() {
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const params = { page: 1, limit: 50 };
    if (status) params.status = status;

    adminApi
      .getAlerts(params)
      .then((res) => setAlerts(res.data.data))
      .catch(() => setError('Failed to load alert history.'))
      .finally(() => setLoading(false));
  }, [status]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Alert History</h2>
          <p className="text-sm text-slate-500">
            All scheduled spray alerts and their delivery statuses.
          </p>
        </div>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="SENT">Sent</option>
          <option value="PENDING">Pending</option>
          <option value="PROCESSING">Processing</option>
          <option value="FAILED">Failed</option>
        </select>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading alerts...</p>
      ) : (
        <AlertTable alerts={alerts} />
      )}
    </div>
  );
}
