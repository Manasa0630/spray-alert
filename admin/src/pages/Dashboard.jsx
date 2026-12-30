import { useEffect, useState } from 'react';
import { adminApi } from '../services/api';
import StatCard from '../components/StatCard';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    adminApi
      .getOverview()
      .then((res) => setStats(res.data.data))
      .catch(() => setError('Failed to load dashboard overview.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <p className="text-sm text-slate-500">Loading dashboard metrics...</p>;
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Overview</h2>
        <p className="text-sm text-slate-500">
          Registered farmers and alert delivery summary across coastal Karnataka.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total Registered Farmers" value={stats.totalFarmers} />
        <StatCard label="Active Farmers" value={stats.activeFarmers} tone="green" />
        <StatCard label="Unsubscribed Farmers" value={stats.unsubscribedFarmers} />
        <StatCard label="Total Alerts Sent" value={stats.sentAlerts} tone="green" />
        <StatCard label="Pending Alerts" value={stats.pendingAlerts} tone="amber" />
        <StatCard label="Failed Alerts" value={stats.failedAlerts} tone="red" />
      </div>
    </div>
  );
}
