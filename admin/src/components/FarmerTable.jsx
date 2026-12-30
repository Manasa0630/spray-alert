function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export default function FarmerTable({ farmers, onSelectFarmer }) {
  if (!farmers.length) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        No farmers found matching your filters.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Telegram ID</th>
            <th className="px-4 py-3">Location</th>
            <th className="px-4 py-3">Language</th>
            <th className="px-4 py-3">Last Spray</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Registered</th>
            {onSelectFarmer && <th className="px-4 py-3">Details</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {farmers.map((f) => (
            <tr key={f._id} className="hover:bg-slate-50">
              <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                {f.name || 'Incomplete'}
              </td>
              <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                {f.telegramChatId}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                {typeof f.latitude === 'number' && typeof f.longitude === 'number'
                  ? `${f.latitude.toFixed(4)}, ${f.longitude.toFixed(4)}`
                  : '—'}
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                {f.preferredLanguage === 'kn' ? 'Kannada' : 'English'}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                {f.notSprayedThisSeason
                  ? 'Not sprayed yet'
                  : formatDate(f.lastConfirmedSprayDate)}
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    f.subscriptionStatus === 'ACTIVE'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {f.subscriptionStatus}
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                {formatDate(f.registrationDate || f.createdAt)}
              </td>
              {onSelectFarmer && (
                <td className="whitespace-nowrap px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onSelectFarmer(f._id)}
                    className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    View
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
