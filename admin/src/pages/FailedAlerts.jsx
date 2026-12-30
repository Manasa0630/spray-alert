import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../services/api';
import AlertTable from '../components/AlertTable';

export default function FailedAlerts() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryingId, setRetryingId] = useState(null);

  const loadFailed = useCallback(() => {
    setLoading(true);
    setError('');
    adminApi
      .getFailedAlerts({ page: 1, limit: 50 })
      .then((res) => setAlerts(res.data.data))
      .catch(() => setError('Failed to load failed alerts.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadFailed();
  }, [loadFailed]);

  const handleRetry = async (alertId) => {
    setRetryingId(alertId);
    setNotice('');
    setError('');
    try {
      await adminApi.retryAlert(alertId);
      setNotice('Alert has been queued for retry.');
      loadFailed();
    } catch (err) {
      setError(
        (err.response && err.response.data && err.response.data.message) ||
          'Failed to queue retry.'
      );
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Failed Alerts</h2>
        <p className="text-sm text-slate-500">
          Review delivery failures. Only non-expired, retryable alerts can be queued again.
        </p>
      </div>

      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading failed alerts...</p>
      ) : (
        <AlertTable
          alerts={alerts}
          showFailureDetails
          onRetry={handleRetry}
          retryingId={retryingId}
        />
      )}
    </div>
  );
}
