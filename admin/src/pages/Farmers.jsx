import { useEffect, useState } from 'react';
import { adminApi } from '../services/api';
import FarmerTable from '../components/FarmerTable';

function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

export default function Farmers() {
  const [farmers, setFarmers] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [language, setLanguage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedFarmer, setSelectedFarmer] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const params = { page: 1, limit: 50 };
    if (search.trim()) params.search = search.trim();
    if (status) params.status = status;
    if (language) params.language = language;

    adminApi
      .getFarmers(params)
      .then((res) => setFarmers(res.data.data))
      .catch(() => setError('Failed to load farmers.'))
      .finally(() => setLoading(false));
  }, [search, status, language]);

  const handleSelectFarmer = async (id) => {
    setDetailLoading(true);
    setDetailError('');
    setSelectedFarmer(null);
    try {
      const res = await adminApi.getFarmer(id);
      setSelectedFarmer(res.data.data);
    } catch {
      setDetailError('Failed to load farmer details.');
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Farmers</h2>
        <p className="text-sm text-slate-500">
          Registered growers, plantation coordinates, spray dates, and language preferences.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search name or Telegram ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm sm:w-64"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="UNSUBSCRIBED">Unsubscribed</option>
        </select>
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Languages</option>
          <option value="en">English</option>
          <option value="kn">Kannada</option>
        </select>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading farmers...</p>
      ) : (
        <FarmerTable farmers={farmers} onSelectFarmer={handleSelectFarmer} />
      )}

      {(detailLoading || detailError || selectedFarmer) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">Farmer Details</h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedFarmer(null);
                  setDetailError('');
                }}
                className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            {detailLoading && <p className="text-sm text-slate-500">Loading details...</p>}
            {detailError && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {detailError}
              </div>
            )}

            {selectedFarmer && (
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Name</dt>
                  <dd className="font-medium text-slate-900">{selectedFarmer.name || 'Incomplete'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Telegram Chat ID</dt>
                  <dd className="font-mono text-xs text-slate-700">{selectedFarmer.telegramChatId}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Subscription</dt>
                  <dd className="text-slate-900">{selectedFarmer.subscriptionStatus}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Registration State</dt>
                  <dd className="text-slate-900">{selectedFarmer.registrationState}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Language</dt>
                  <dd className="text-slate-900">
                    {selectedFarmer.preferredLanguage === 'kn' ? 'Kannada' : 'English'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Coordinates</dt>
                  <dd className="text-slate-900">
                    {typeof selectedFarmer.latitude === 'number' &&
                    typeof selectedFarmer.longitude === 'number'
                      ? `${selectedFarmer.latitude}, ${selectedFarmer.longitude}`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Last Confirmed Spray</dt>
                  <dd className="text-slate-900">
                    {selectedFarmer.notSprayedThisSeason
                      ? 'Not sprayed yet this season'
                      : formatDateTime(selectedFarmer.lastConfirmedSprayDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Last Weather Check</dt>
                  <dd className="text-slate-900">{formatDateTime(selectedFarmer.lastWeatherCheckAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Last No-Window Alert</dt>
                  <dd className="text-slate-900">{formatDateTime(selectedFarmer.lastNoWindowAlertAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Registered At</dt>
                  <dd className="text-slate-900">
                    {formatDateTime(selectedFarmer.registrationDate || selectedFarmer.createdAt)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
