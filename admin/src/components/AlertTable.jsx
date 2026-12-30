function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

const STATUS_BADGES = {
  SENT: 'bg-emerald-50 text-emerald-700',
  PENDING: 'bg-amber-50 text-amber-700',
  PROCESSING: 'bg-blue-50 text-blue-700',
  FAILED: 'bg-red-50 text-red-700'
};

export default function AlertTable({ alerts, showFailureDetails = false, onRetry, retryingId }) {
  if (!alerts.length) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        No alerts found.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            <th className="px-4 py-3">Farmer</th>
            <th className="px-4 py-3">Alert Date</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Weather Window</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Attempts</th>
            {showFailureDetails && (
              <>
                <th className="px-4 py-3">Failure Reason</th>
                <th className="px-4 py-3">Action</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {alerts.map((alert) => {
            const farmer = alert.farmerId;
            const windowStart = alert.forecastWindow && alert.forecastWindow.start;
            const windowEnd = alert.forecastWindow && alert.forecastWindow.end;
            return (
              <tr key={alert._id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3">
                  <div className="font-medium text-slate-900">
                    {(farmer && farmer.name) || 'Unknown'}
                  </div>
                  <div className="font-mono text-xs text-slate-500">
                    {(farmer && farmer.telegramChatId) || '—'}
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  {formatDateTime(alert.createdAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                  {alert.alertType === 'DRY_WINDOW' ? 'Dry Window' : 'Due (No Window)'}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {windowStart && windowEnd
                    ? `${formatDateTime(windowStart)} – ${new Date(windowEnd).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: 'numeric',
                        minute: '2-digit'
                      })}`
                    : '—'}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      STATUS_BADGES[alert.deliveryStatus] || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {alert.deliveryStatus}
                  </span>
                  {alert.isExpired && alert.deliveryStatus !== 'SENT' && (
                    <span className="ml-1 text-xs text-slate-400">(expired)</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  {alert.attempts}
                </td>
                {showFailureDetails && (
                  <>
                    <td className="max-w-xs px-4 py-3 text-xs text-red-700">
                      {alert.failureReason || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {alert.canRetry ? (
                        <button
                          type="button"
                          disabled={retryingId === alert._id}
                          onClick={() => onRetry(alert._id)}
                          className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {retryingId === alert._id ? 'Queuing...' : 'Retry'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {alert.isExpired ? 'Expired' : 'Permanent'}
                        </span>
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
