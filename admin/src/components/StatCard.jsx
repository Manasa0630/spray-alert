export default function StatCard({ label, value, tone = 'slate' }) {
  const tones = {
    slate: 'border-slate-200 text-slate-900',
    green: 'border-emerald-200 text-emerald-800',
    amber: 'border-amber-200 text-amber-800',
    red: 'border-red-200 text-red-700'
  };

  return (
    <div className={`rounded-lg border bg-white p-5 shadow-sm ${tones[tone] || tones.slate}`}>
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-semibold">{value ?? 0}</p>
    </div>
  );
}
